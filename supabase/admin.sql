-- ============================================================================
--  NOVA Messenger — роли, галочки проверки и подписка Premium
--  Вставьте весь файл в Supabase → SQL Editor → New query → Run
--  Запускать можно повторно, данные не пострадают.
-- ============================================================================

-- ─────────────────── 1. Кто владелец приложения ─────────────────────────────
-- Права владельца выдаются по адресу почты. Чтобы сменить владельца, поменяйте
-- адрес в строке ниже и выполните файл заново.

create table if not exists public.app_config (
  key   text primary key,
  value text not null
);
alter table public.app_config enable row level security;  -- читается только функциями

insert into public.app_config (key, value)
values ('owner_email', 'akylbaisabaev@gmail.com')
on conflict (key) do update set value = excluded.value;

-- ─────────────────── 2. Новые поля профиля ──────────────────────────────────

alter table public.profiles add column if not exists role          text        not null default 'user';
alter table public.profiles add column if not exists is_verified   boolean     not null default false;
alter table public.profiles add column if not exists premium_until timestamptz;
alter table public.profiles add column if not exists premium_tier  text;

do $$
begin
  alter table public.profiles add constraint profiles_role_chk check (role in ('user','admin','owner'));
exception when duplicate_object then null;
end $$;

do $$
begin
  alter table public.profiles add constraint profiles_tier_chk check (premium_tier is null or premium_tier in ('premium','pro'));
exception when duplicate_object then null;
end $$;

-- ─────────────────── 3. Защита: обычный человек не может выдать себе галочку ─
-- Поля role, is_verified и premium_* меняются только функциями админки.

create or replace function public.protect_profile_privileges()
returns trigger language plpgsql as $$
begin
  if coalesce(current_setting('nova.admin_action', true), '') = 'on' then
    return new;
  end if;
  new.role          := old.role;
  new.is_verified   := old.is_verified;
  new.premium_until := old.premium_until;
  new.premium_tier  := old.premium_tier;
  return new;
end $$;

drop trigger if exists profiles_protect on public.profiles;
create trigger profiles_protect
  before update on public.profiles
  for each row execute function public.protect_profile_privileges();

-- ─────────────────── 4. Владелец назначается при регистрации ────────────────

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
begin
  base_name := lower(coalesce(nullif(new.raw_user_meta_data->>'username',''), split_part(new.email,'@',1)));
  base_name := regexp_replace(base_name, '[^a-z0-9_]', '', 'g');
  if base_name = '' then base_name := 'user'; end if;

  try_name := base_name;
  while exists (select 1 from public.profiles p where lower(p.username) = try_name) loop
    n := n + 1;
    try_name := base_name || n::text;
  end loop;

  select value into owner_email from public.app_config where key = 'owner_email';
  if owner_email is not null and lower(new.email) = lower(owner_email) then
    new_role     := 'owner';
    new_verified := true;
    new_until    := now() + interval '100 years';
    new_tier     := 'premium';
  end if;

  insert into public.profiles (id, username, display_name, role, is_verified, premium_until, premium_tier)
  values (
    new.id,
    try_name,
    coalesce(nullif(new.raw_user_meta_data->>'display_name',''), try_name),
    new_role, new_verified, new_until, new_tier
  )
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Если владелец уже успел зарегистрироваться — выдаём права сейчас.
select set_config('nova.admin_action', 'on', false);

update public.profiles p
set role = 'owner', is_verified = true,
    premium_until = now() + interval '100 years', premium_tier = 'premium'
from auth.users u
where u.id = p.id
  and lower(u.email) = lower((select value from public.app_config where key = 'owner_email'))
  and p.role <> 'owner';

select set_config('nova.admin_action', 'off', false);

-- ─────────────────── 5. Проверка прав ───────────────────────────────────────

create or replace function public.is_staff()
returns boolean language sql security definer stable set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role in ('admin','owner'));
$$;

create or replace function public.is_owner()
returns boolean language sql security definer stable set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'owner');
$$;

-- ─────────────────── 6. Действия админки ────────────────────────────────────

-- Галочка проверенного аккаунта
create or replace function public.admin_set_verified(_user uuid, _value boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_staff() then raise exception 'Недостаточно прав'; end if;
  perform set_config('nova.admin_action', 'on', true);
  update public.profiles set is_verified = _value where id = _user;
end $$;

-- Подписка. _days = 0 снимает подписку. _tier: 'premium' или 'pro'.
create or replace function public.admin_set_premium(_user uuid, _days int, _tier text default 'premium')
returns timestamptz language plpgsql security definer set search_path = public as $$
declare _result timestamptz;
begin
  if not public.is_staff() then raise exception 'Недостаточно прав'; end if;
  if _tier not in ('premium','pro') then raise exception 'Неизвестный тариф'; end if;
  perform set_config('nova.admin_action', 'on', true);

  if _days <= 0 then
    update public.profiles set premium_until = null, premium_tier = null where id = _user;
    return null;
  end if;

  update public.profiles
  set premium_until = greatest(coalesce(premium_until, now()), now()) + make_interval(days => _days),
      premium_tier  = _tier
  where id = _user
  returning premium_until into _result;

  return _result;
end $$;

-- Назначение администратора. Доступно только владельцу.
create or replace function public.admin_set_role(_user uuid, _role text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_owner() then raise exception 'Менять роли может только владелец'; end if;
  if _role not in ('user','admin') then raise exception 'Недопустимая роль'; end if;
  if _user = auth.uid() then raise exception 'Нельзя менять собственную роль'; end if;
  if exists (select 1 from public.profiles where id = _user and role = 'owner') then
    raise exception 'Нельзя снять права с владельца';
  end if;
  perform set_config('nova.admin_action', 'on', true);
  update public.profiles set role = _role where id = _user;
end $$;

-- Список людей для админки
create or replace function public.admin_list_users(_q text default '')
returns table (
  id uuid, username text, display_name text, avatar_url text, bio text,
  role text, is_verified boolean, premium_until timestamptz, premium_tier text,
  email text, created_at timestamptz
) language plpgsql security definer set search_path = public as $$
begin
  if not public.is_staff() then raise exception 'Недостаточно прав'; end if;
  return query
    select p.id, p.username, p.display_name, p.avatar_url, p.bio, p.role,
           p.is_verified, p.premium_until, p.premium_tier, u.email::text, p.created_at
    from public.profiles p
    join auth.users u on u.id = p.id
    where _q = ''
       or p.username     ilike '%' || _q || '%'
       or p.display_name ilike '%' || _q || '%'
       or u.email        ilike '%' || _q || '%'
    order by (p.role <> 'user') desc, p.is_verified desc, p.created_at desc
    limit 100;
end $$;

-- Короткая статистика для владельца
create or replace function public.admin_stats()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_staff() then raise exception 'Недостаточно прав'; end if;
  return jsonb_build_object(
    'users',     (select count(*) from public.profiles),
    'verified',  (select count(*) from public.profiles where is_verified),
    'premium',   (select count(*) from public.profiles where premium_until > now()),
    'admins',    (select count(*) from public.profiles where role in ('admin','owner')),
    'chats',     (select count(*) from public.chats),
    'messages',  (select count(*) from public.messages where deleted_at is null),
    'today',     (select count(*) from public.messages where created_at > now() - interval '24 hours')
  );
end $$;

-- ─────────────────── 7. Галочка видна в списке чатов ────────────────────────
-- (пересоздаём get_my_chats: to_jsonb уже отдаёт новые поля профиля)

create or replace function public.get_my_chats()
returns jsonb language sql security definer stable set search_path = public as $$
  with my as (
    select c.*, m.is_pinned, m.is_muted, m.last_read_at
    from public.chats c
    join public.chat_members m on m.chat_id = c.id and m.user_id = auth.uid()
  ),
  last_msg as (
    select distinct on (msg.chat_id)
      msg.chat_id, msg.id, msg.content, msg.attachments, msg.created_at, msg.sender_id,
      p.display_name as sender_name
    from public.messages msg
    left join public.profiles p on p.id = msg.sender_id
    where msg.chat_id in (select id from my) and msg.deleted_at is null
    order by msg.chat_id, msg.created_at desc
  )
  select coalesce(jsonb_agg(row order by is_pinned desc, sort_time desc), '[]'::jsonb) from (
    select
      my.id, my.type, my.title, my.avatar_url, my.is_pinned, my.is_muted,
      my.created_at, my.updated_at,
      coalesce(lm.created_at, my.created_at) as sort_time,
      (
        select count(*) from public.messages um
        where um.chat_id = my.id and um.created_at > my.last_read_at
          and um.sender_id <> auth.uid() and um.deleted_at is null
      ) as unread_count,
      (
        select to_jsonb(p) from public.profiles p
        join public.chat_members cm on cm.user_id = p.id
        where cm.chat_id = my.id and p.id <> auth.uid() limit 1
      ) as other_user,
      (
        select coalesce(jsonb_agg(to_jsonb(p2)), '[]'::jsonb) from public.profiles p2
        join public.chat_members cm2 on cm2.user_id = p2.id
        where cm2.chat_id = my.id and p2.id <> auth.uid()
      ) as members,
      (
        select min(cm3.last_read_at) from public.chat_members cm3
        where cm3.chat_id = my.id and cm3.user_id <> auth.uid()
      ) as others_read_at,
      case when lm.id is null then null else jsonb_build_object(
        'id', lm.id, 'content', lm.content, 'attachments', lm.attachments,
        'created_at', lm.created_at, 'sender_id', lm.sender_id, 'sender_name', lm.sender_name
      ) end as last_message,
      (select count(*) from public.chat_members cm4 where cm4.chat_id = my.id) as member_count
    from my
    left join last_msg lm on lm.chat_id = my.id
  ) as row;
$$;

-- ───────────────────────────── ГОТОВО ───────────────────────────────────────
-- Зарегистрируйтесь в приложении с почтой из app_config — и в «Настройках»
-- появится раздел «Панель владельца».
