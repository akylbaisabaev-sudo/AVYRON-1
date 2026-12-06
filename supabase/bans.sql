-- ============================================================================
--  NOVA Messenger — блокировки и права владельца
--  Вставьте весь файл в Supabase → SQL Editor → New query → Run
--  Запускать можно повторно, данные не пострадают.
-- ============================================================================

-- ─────────────────── 1. Устройства, с которых заходят ───────────────────────

create table if not exists public.user_devices (
  user_id     uuid not null references public.profiles(id) on delete cascade,
  device_id   text not null,          -- случайный номер, живёт в памяти браузера
  fingerprint text,                   -- отпечаток железа и браузера
  ip          text,
  user_agent  text,
  first_seen  timestamptz not null default now(),
  last_seen   timestamptz not null default now(),
  primary key (user_id, device_id)
);
create index if not exists user_devices_fp_idx on public.user_devices (fingerprint);
create index if not exists user_devices_ip_idx on public.user_devices (ip);

alter table public.user_devices enable row level security;
-- читать и писать может только админка через функции

-- ─────────────────── 2. Сами блокировки ─────────────────────────────────────

create table if not exists public.bans (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid references public.profiles(id) on delete cascade,
  device_id  text,     -- блокировка устройства (номер или отпечаток)
  ip         text,     -- блокировка адреса в сети
  reason     text,
  until      timestamptz,   -- null = навсегда
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists bans_user_idx   on public.bans (user_id)   where user_id is not null;
create index if not exists bans_device_idx on public.bans (device_id) where device_id is not null;
create index if not exists bans_ip_idx     on public.bans (ip)        where ip is not null;

alter table public.bans enable row level security;

-- Человек должен видеть собственную блокировку, чтобы приложение объяснило причину.
drop policy if exists bans_select_own on public.bans;
create policy bans_select_own on public.bans for select to authenticated using (user_id = auth.uid());

-- ─────────────────── 3. Адрес в сети у текущего запроса ─────────────────────

create or replace function public.client_ip()
returns text language sql stable set search_path = public as $$
  select nullif(
    split_part(
      coalesce((nullif(current_setting('request.headers', true), '')::json) ->> 'x-forwarded-for', ''),
      ',', 1
    ),
    ''
  );
$$;

-- ─────────────────── 4. Проверка: заблокирован ли я ─────────────────────────

create or replace function public.is_blocked()
returns boolean language sql security definer stable set search_path = public as $$
  select exists (
    select 1 from public.bans b
    where (b.until is null or b.until > now())
      and (
        b.user_id = auth.uid()
        or (b.ip is not null and b.ip = public.client_ip())
      )
  );
$$;

create or replace function public.my_ban_status()
returns jsonb language sql security definer stable set search_path = public as $$
  select coalesce(
    (
      select jsonb_build_object(
        'blocked', true,
        'reason',  coalesce(b.reason, 'Нарушение правил'),
        'until',   b.until,
        'forever', b.until is null
      )
      from public.bans b
      where (b.until is null or b.until > now())
        and (b.user_id = auth.uid() or (b.ip is not null and b.ip = public.client_ip()))
      order by (b.until is null) desc, b.until desc nulls first
      limit 1
    ),
    jsonb_build_object('blocked', false)
  );
$$;

-- ─────────────────── 5. Запись устройства при входе ─────────────────────────
-- Здесь же срабатывает защита от «сменю почту и вернусь»:
-- если устройство или адрес в блокировке, новый аккаунт блокируется сразу.

create or replace function public.register_device(_device text, _fingerprint text, _ua text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  _me uuid := auth.uid();
  _ip text := public.client_ip();
  _ban public.bans%rowtype;
  _role text;
begin
  if _me is null then return jsonb_build_object('blocked', false); end if;

  select role into _role from public.profiles where id = _me;

  if _device is not null and _device <> '' then
    insert into public.user_devices (user_id, device_id, fingerprint, ip, user_agent)
    values (_me, _device, nullif(_fingerprint, ''), _ip, left(coalesce(_ua, ''), 400))
    on conflict (user_id, device_id) do update
      set last_seen = now(),
          ip = coalesce(excluded.ip, public.user_devices.ip),
          fingerprint = coalesce(excluded.fingerprint, public.user_devices.fingerprint),
          user_agent = excluded.user_agent;
  end if;

  -- владельца и админов не блокируем никогда
  if _role in ('owner', 'admin') then
    return jsonb_build_object('blocked', false);
  end if;

  -- активная блокировка по этому устройству, отпечатку или адресу
  select * into _ban
  from public.bans b
  where (b.until is null or b.until > now())
    and (
      (b.device_id is not null and b.device_id in (coalesce(_device, ''), coalesce(_fingerprint, '')))
      or (b.ip is not null and _ip is not null and b.ip = _ip)
    )
  order by (b.until is null) desc
  limit 1;

  -- распространяем блокировку на этот аккаунт
  if _ban.id is not null
     and not exists (select 1 from public.bans where user_id = _me and (until is null or until > now()))
  then
    insert into public.bans (user_id, reason, until, created_by)
    values (_me, coalesce(_ban.reason, 'Обход блокировки'), _ban.until, _ban.created_by);
  end if;

  return public.my_ban_status();
end $$;

-- ─────────────────── 6. Запрет действий для заблокированных ─────────────────

drop policy if exists messages_insert on public.messages;
create policy messages_insert on public.messages for insert to authenticated
  with check (sender_id = auth.uid() and public.is_chat_member(chat_id) and not public.is_blocked());

drop policy if exists reactions_write on public.message_reactions;
create policy reactions_write on public.message_reactions for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and public.can_see_message(message_id) and not public.is_blocked());

drop policy if exists stories_write on public.stories;
create policy stories_write on public.stories for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and not public.is_blocked());

drop policy if exists chats_insert on public.chats;
create policy chats_insert on public.chats for insert to authenticated
  with check (created_by = auth.uid() and not public.is_blocked());

create or replace function public.start_direct_chat(_other uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  _me   uuid := auth.uid();
  _chat uuid;
begin
  if _me is null then raise exception 'not authenticated'; end if;
  if public.is_blocked() then raise exception 'Ваш доступ ограничен'; end if;
  if _me = _other then return public.get_saved_chat(); end if;

  select c.id into _chat
  from public.chats c
  join public.chat_members a on a.chat_id = c.id and a.user_id = _me
  join public.chat_members b on b.chat_id = c.id and b.user_id = _other
  where c.type = 'direct'
  limit 1;

  if _chat is not null then return _chat; end if;

  insert into public.chats (type, created_by) values ('direct', _me) returning id into _chat;
  insert into public.chat_members (chat_id, user_id, role) values (_chat, _me, 'owner'), (_chat, _other, 'member');
  return _chat;
end $$;

create or replace function public.create_group_chat(_title text, _type text, _members uuid[])
returns uuid language plpgsql security definer set search_path = public as $$
declare
  _me   uuid := auth.uid();
  _chat uuid;
  _u    uuid;
begin
  if _me is null then raise exception 'not authenticated'; end if;
  if public.is_blocked() then raise exception 'Ваш доступ ограничен'; end if;
  if _type not in ('group','channel') then raise exception 'bad chat type'; end if;

  insert into public.chats (type, title, created_by) values (_type, _title, _me) returning id into _chat;
  insert into public.chat_members (chat_id, user_id, role) values (_chat, _me, 'owner');

  foreach _u in array coalesce(_members, '{}'::uuid[]) loop
    if _u <> _me then
      insert into public.chat_members (chat_id, user_id) values (_chat, _u) on conflict do nothing;
    end if;
  end loop;
  return _chat;
end $$;

-- ─────────────────── 7. Действия владельца и админов ────────────────────────

-- Заблокировать. _days = 0 или null → навсегда.
-- _by_device: заодно перекрыть все устройства человека.
-- _by_ip: заодно перекрыть адреса, с которых он заходил.
create or replace function public.admin_ban_user(
  _user uuid,
  _minutes int default null,
  _reason text default null,
  _by_device boolean default false,
  _by_ip boolean default false
)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  _until   timestamptz;
  _role    text;
  _devices int := 0;
  _ips     int := 0;
  _me      uuid := auth.uid();
begin
  if not public.is_staff() then raise exception 'Недостаточно прав'; end if;
  if _user = _me then raise exception 'Нельзя заблокировать себя'; end if;

  select role into _role from public.profiles where id = _user;
  if _role = 'owner' then raise exception 'Владельца заблокировать нельзя'; end if;
  if _role = 'admin' and not public.is_owner() then raise exception 'Администратора может заблокировать только владелец'; end if;

  _until := case when coalesce(_minutes, 0) > 0 then now() + make_interval(mins => _minutes) else null end;

  -- снимаем прежние, чтобы не копились
  delete from public.bans where user_id = _user;

  insert into public.bans (user_id, reason, until, created_by)
  values (_user, nullif(_reason, ''), _until, _me);

  if _by_device then
    insert into public.bans (device_id, reason, until, created_by)
    select distinct d.device_id, nullif(_reason, ''), _until, _me
    from public.user_devices d
    where d.user_id = _user and d.device_id is not null;
    get diagnostics _devices = row_count;

    insert into public.bans (device_id, reason, until, created_by)
    select distinct d.fingerprint, nullif(_reason, ''), _until, _me
    from public.user_devices d
    where d.user_id = _user and d.fingerprint is not null;
  end if;

  if _by_ip then
    insert into public.bans (ip, reason, until, created_by)
    select distinct d.ip, nullif(_reason, ''), _until, _me
    from public.user_devices d
    where d.user_id = _user and d.ip is not null;
    get diagnostics _ips = row_count;
  end if;

  return jsonb_build_object('until', _until, 'devices', _devices, 'ips', _ips);
end $$;

-- Снять блокировку: с аккаунта, его устройств и адресов
create or replace function public.admin_unban_user(_user uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_staff() then raise exception 'Недостаточно прав'; end if;

  delete from public.bans where user_id = _user;

  delete from public.bans b
  where b.device_id is not null
    and b.device_id in (
      select d.device_id from public.user_devices d where d.user_id = _user
      union
      select d.fingerprint from public.user_devices d where d.user_id = _user and d.fingerprint is not null
    );

  delete from public.bans b
  where b.ip is not null
    and b.ip in (select d.ip from public.user_devices d where d.user_id = _user and d.ip is not null);
end $$;

-- Удалить человека вместе со всей перепиской. Только владелец.
create or replace function public.admin_delete_user(_user uuid)
returns void language plpgsql security definer set search_path = public as $$
declare _role text;
begin
  if not public.is_owner() then raise exception 'Удалять аккаунты может только владелец'; end if;
  if _user = auth.uid() then raise exception 'Нельзя удалить себя'; end if;
  select role into _role from public.profiles where id = _user;
  if _role = 'owner' then raise exception 'Владельца удалить нельзя'; end if;

  delete from auth.users where id = _user;   -- всё остальное удалится следом
end $$;

-- Устройства человека — для окна блокировки
create or replace function public.admin_user_devices(_user uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_staff() then raise exception 'Недостаточно прав'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'device_id', d.device_id, 'fingerprint', d.fingerprint, 'ip', d.ip,
      'user_agent', d.user_agent, 'last_seen', d.last_seen
    ) order by d.last_seen desc)
    from public.user_devices d where d.user_id = _user
  ), '[]'::jsonb);
end $$;

-- ─────────────────── 8. Список людей вместе со статусом блокировки ──────────

-- В списке появились новые колонки, поэтому старую версию сначала убираем:
-- Postgres не меняет набор колонок у существующей функции.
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
           p.is_verified, p.premium_until, p.premium_tier, u.email::text, p.created_at,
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
    order by (b.id is not null) desc, (p.role <> 'user') desc, p.created_at desc
    limit 100;
end $$;

-- Статистика с числом блокировок
create or replace function public.admin_stats()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_staff() then raise exception 'Недостаточно прав'; end if;
  return jsonb_build_object(
    'users',    (select count(*) from public.profiles),
    'verified', (select count(*) from public.profiles where is_verified),
    'premium',  (select count(*) from public.profiles where premium_until > now()),
    'admins',   (select count(*) from public.profiles where role in ('admin','owner')),
    'banned',   (select count(distinct user_id) from public.bans where user_id is not null and (until is null or until > now())),
    'chats',    (select count(*) from public.chats),
    'messages', (select count(*) from public.messages where deleted_at is null),
    'today',    (select count(*) from public.messages where created_at > now() - interval '24 hours')
  );
end $$;

-- Удалить чужое сообщение (для владельца и админов)
create or replace function public.admin_delete_message(_message uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_staff() then raise exception 'Недостаточно прав'; end if;
  update public.messages set deleted_at = now() where id = _message;
end $$;

-- ───────────────────────────── ГОТОВО ───────────────────────────────────────
