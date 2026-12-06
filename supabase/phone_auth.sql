-- ════════════════════════════════════════════════════════════════════════════
--  NOVA — вход по номеру телефона
--
--  Выполните этот файл в Supabase → SQL Editor один раз (повторный запуск безопасен).
--  ВАЖНО: после него не запускайте заново admin.sql и schema.sql — они вернут
--  старую версию функции регистрации, и номера перестанут работать.
-- ════════════════════════════════════════════════════════════════════════════

-- 1. Признак «человек ещё не указал имя». У всех старых аккаунтов он «готов».
alter table public.profiles add column if not exists setup_done boolean not null default true;

-- 2. Регистрация без почты: у входящих по номеру нет email, имя спросим в приложении.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  base_name    text;
  try_name     text;
  n            int := 0;
  owner_email  text;
  new_role     text := 'user';
  new_verified boolean := false;
  new_until    timestamptz := null;
  new_tier     text := null;
  given_name   text := coalesce(new.raw_user_meta_data->>'display_name', '');
  needs_setup  boolean;
begin
  base_name := lower(coalesce(
    nullif(new.raw_user_meta_data->>'username', ''),
    nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
    ''
  ));
  base_name := regexp_replace(base_name, '[^a-z0-9_]', '', 'g');
  if base_name = '' then
    base_name := 'user' || substr(md5(random()::text || clock_timestamp()::text), 1, 6);
  end if;

  try_name := base_name;
  while exists (select 1 from public.profiles p where lower(p.username) = try_name) loop
    n := n + 1;
    try_name := base_name || n::text;
  end loop;

  select value into owner_email from public.app_config where key = 'owner_email';
  if owner_email is not null and new.email is not null and lower(new.email) = lower(owner_email) then
    new_role     := 'owner';
    new_verified := true;
    new_until    := now() + interval '100 years';
    new_tier     := 'premium';
  end if;

  needs_setup := coalesce(new.email, '') = '' and given_name = '';

  insert into public.profiles (id, username, display_name, role, is_verified, premium_until, premium_tier, setup_done)
  values (
    new.id,
    try_name,
    coalesce(nullif(given_name, ''), try_name),
    new_role, new_verified, new_until, new_tier,
    not needs_setup
  )
  on conflict (id) do nothing;
  return new;
end $$;

-- 3. Панель владельца: у людей с номером вместо почты показываем номер, и по нему же ищем.
drop function if exists public.admin_list_users(text);

create or replace function public.admin_list_users(_q text default '')
returns table (
  id uuid, username text, display_name text, avatar_url text, bio text,
  role text, is_verified boolean, premium_until timestamptz, premium_tier text,
  email text, created_at timestamptz,
  banned boolean, ban_reason text, ban_until timestamptz, device_count int
) language plpgsql security definer set search_path = public as $$
begin
  if not public.is_staff() then raise exception 'Недостаточно прав'; end if;
  return query
    select p.id, p.username, p.display_name, p.avatar_url, p.bio, p.role,
           p.is_verified, p.premium_until, p.premium_tier,
           coalesce(nullif(u.email::text, ''), case when u.phone is not null then '+' || u.phone::text end, '—'),
           p.created_at,
           (b.id is not null) as banned,
           b.reason as ban_reason,
           b.until  as ban_until,
           (select count(*)::int from public.user_devices d where d.user_id = p.id) as device_count
    from public.profiles p
    join auth.users u on u.id = p.id
    left join lateral (
      select bb.* from public.bans bb
      where bb.user_id = p.id and (bb.until is null or bb.until > now())
      order by (bb.until is null) desc limit 1
    ) b on true
    where _q = ''
       or p.username     ilike '%' || _q || '%'
       or p.display_name ilike '%' || _q || '%'
       or u.email        ilike '%' || _q || '%'
       or u.phone        ilike '%' || regexp_replace(_q, '[^0-9]', '', 'g') || '%'
    order by (b.id is not null) desc, (p.role <> 'user') desc, p.created_at desc
    limit 100;
end $$;

-- ───────────────────────────── ГОТОВО ───────────────────────────────────────
