-- ============================================================================
--  NOVA Messenger — требования Google Play и App Store
--    1. блокировка людей друг другом
--    2. жалобы на сообщения, людей и чаты + очередь для админов
--    3. удаление своего аккаунта из приложения
--
--  Вставьте весь файл в Supabase → SQL Editor → New query → Run.
--  Запускать ПОСЛЕ security_fixes.sql. Повторный запуск безопасен.
--  Если когда-нибудь запустите security_fixes.sql заново, запустите после него и этот файл:
--  он переопределяет push_recipients и log_call, добавляя проверку блокировок.
-- ============================================================================

-- ─────────────────── 1. Блокировка людей ────────────────────────────────────

create table if not exists public.user_blocks (
  blocker_id uuid not null references public.profiles(id) on delete cascade,
  blocked_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  constraint user_blocks_not_self check (blocker_id <> blocked_id)
);
create index if not exists user_blocks_blocked_idx on public.user_blocks (blocked_id);

alter table public.user_blocks enable row level security;

-- Свой список блокировок видно только самому человеку.
-- Писать в таблицу напрямую нельзя: записи создают и удаляют функции ниже.
drop policy if exists user_blocks_select on public.user_blocks;
create policy user_blocks_select on public.user_blocks for select to authenticated
  using (blocker_id = auth.uid());

-- Заблокировал ли кто-то из двоих другого
create or replace function public.is_blocked_pair(_a uuid, _b uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select exists (
    select 1 from public.user_blocks
    where (blocker_id = _a and blocked_id = _b) or (blocker_id = _b and blocked_id = _a)
  );
$$;

create or replace function public.block_user(_user uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if _user is null or _user = auth.uid() then raise exception 'Нельзя заблокировать себя'; end if;
  if not exists (select 1 from public.profiles where id = _user) then raise exception 'Человек не найден'; end if;
  insert into public.user_blocks (blocker_id, blocked_id) values (auth.uid(), _user)
  on conflict do nothing;
end $$;

create or replace function public.unblock_user(_user uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  delete from public.user_blocks where blocker_id = auth.uid() and blocked_id = _user;
end $$;

-- Кого заблокировал я (для списка в настройках и для скрытия сообщений в группах)
create or replace function public.get_my_blocks()
returns jsonb language sql security definer stable set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', p.id,
    'username', p.username,
    'display_name', p.display_name,
    'avatar_url', p.avatar_url,
    'blocked_at', b.created_at
  ) order by b.created_at desc), '[]'::jsonb)
  from public.user_blocks b
  join public.profiles p on p.id = b.blocked_id
  where b.blocker_id = auth.uid();
$$;

-- В личном чате писать нельзя, если кто-то из двоих заблокировал другого.
-- Код 42501 приложение понимает как «здесь писать нельзя» и убирает неотправленное сообщение.
create or replace function public.enforce_user_blocks()
returns trigger language plpgsql security definer set search_path = public as $$
declare _other uuid;
begin
  if new.sender_id is null then return new; end if;
  if coalesce((select c.type from public.chats c where c.id = new.chat_id), '') <> 'direct' then return new; end if;

  select m.user_id into _other
  from public.chat_members m
  where m.chat_id = new.chat_id and m.user_id <> new.sender_id
  limit 1;
  if _other is null then return new; end if;

  if public.is_blocked_pair(new.sender_id, _other) then
    raise exception 'Вы не можете писать этому пользователю' using errcode = '42501';
  end if;
  return new;
end $$;

drop trigger if exists messages_user_blocks on public.messages;
create trigger messages_user_blocks
  before insert on public.messages
  for each row execute function public.enforce_user_blocks();

-- Звонок: та же функция, что в security_fixes.sql, плюс проверка блокировки
create or replace function public.log_call(_callee uuid, _kind text)
returns uuid language plpgsql security definer set search_path = public as $$
declare _id uuid;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if _callee is null or _callee = auth.uid() then raise exception 'Звонок невозможен: неверный собеседник'; end if;
  if public.is_blocked() then raise exception 'Звонок невозможен: ваш доступ ограничен'; end if;
  if public.is_blocked_pair(auth.uid(), _callee) then raise exception 'Звонок невозможен: собеседник недоступен'; end if;
  if not exists (select 1 from public.profiles p where p.id = _callee and coalesce(p.allow_calls, true)) then
    raise exception 'Звонок невозможен: собеседник отключил приём звонков';
  end if;

  insert into public.calls (caller_id, callee_id, kind)
  values (auth.uid(), _callee, case when _kind = 'video' then 'video' else 'audio' end)
  returning id into _id;
  return _id;
end $$;

-- Уведомления: та же функция, что в security_fixes.sql, плюс «не будить тех, кто заблокировал отправителя»
create or replace function public.push_recipients(_chat uuid)
returns setof uuid language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if not public.is_chat_member(_chat) then raise exception 'Нет доступа к чату'; end if;

  return query
    select m.user_id
    from public.chat_members m
    where m.chat_id = _chat
      and m.user_id <> auth.uid()
      and not coalesce(m.is_muted, false)
      and not exists (
        select 1 from public.chat_notify_prefs n
        where n.user_id = m.user_id and n.chat_id = _chat and n.muted
      )
      and not exists (
        select 1 from public.user_blocks b
        where b.blocker_id = m.user_id and b.blocked_id = auth.uid()
      );
end $$;

-- ─────────────────── 2. Жалобы ──────────────────────────────────────────────

create table if not exists public.reports (
  id              uuid primary key default gen_random_uuid(),
  reporter_id     uuid references public.profiles(id) on delete set null,
  target_user_id  uuid references public.profiles(id) on delete set null,
  chat_id         uuid references public.chats(id) on delete set null,
  message_id      uuid references public.messages(id) on delete set null,
  kind            text not null check (kind in ('message', 'user', 'chat')),
  reason          text not null check (reason in ('spam', 'abuse', 'violence', 'sexual', 'child_safety', 'scam', 'other')),
  details         text check (details is null or char_length(details) <= 500),
  -- копия того, на что пожаловались: человек мог успеть удалить сообщение
  snapshot        jsonb not null default '{}'::jsonb,
  status          text not null default 'open' check (status in ('open', 'actioned', 'dismissed')),
  resolution_note text check (resolution_note is null or char_length(resolution_note) <= 500),
  created_at      timestamptz not null default now(),
  resolved_at     timestamptz,
  resolved_by     uuid references public.profiles(id) on delete set null
);
create index if not exists reports_status_idx on public.reports (status, created_at);
create index if not exists reports_target_idx on public.reports (target_user_id) where target_user_id is not null;
create index if not exists reports_reporter_day_idx on public.reports (reporter_id, created_at);
-- одно сообщение от одного человека — одна жалоба
create unique index if not exists reports_one_per_message
  on public.reports (reporter_id, message_id) where message_id is not null;

alter table public.reports enable row level security;
-- Политик нет специально: читают и пишут только функции.

create or replace function public.report_content(
  _kind    text,
  _reason  text,
  _message uuid default null,
  _user    uuid default null,
  _chat    uuid default null,
  _details text default null,
  _block   boolean default false
)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  _me       uuid := auth.uid();
  _id       uuid;
  _target   uuid;
  _chat_id  uuid;
  _snapshot jsonb;
  _msg      public.messages%rowtype;
  _chat_row public.chats%rowtype;
  _p        public.profiles%rowtype;
begin
  if _me is null then raise exception 'not authenticated'; end if;
  if _kind not in ('message', 'user', 'chat') then raise exception 'Неверный тип жалобы'; end if;
  if _reason not in ('spam', 'abuse', 'violence', 'sexual', 'child_safety', 'scam', 'other') then
    raise exception 'Выберите причину жалобы';
  end if;
  if (select count(*) from public.reports r where r.reporter_id = _me and r.created_at > now() - interval '24 hours') >= 30 then
    raise exception 'Слишком много жалоб за сутки. Попробуйте завтра';
  end if;

  if _kind = 'message' then
    if _message is null or not public.can_see_message(_message) then raise exception 'Сообщение недоступно'; end if;
    select * into _msg from public.messages where id = _message;
    if _msg.sender_id is not null and _msg.sender_id = _me then raise exception 'Нельзя пожаловаться на своё сообщение'; end if;
    select * into _chat_row from public.chats where id = _msg.chat_id;
    select * into _p from public.profiles where id = _msg.sender_id;
    _target := _msg.sender_id;
    _chat_id := _msg.chat_id;
    _snapshot := jsonb_build_object(
      'content',       left(coalesce(_msg.content, ''), 2000),
      'attachments',   coalesce(_msg.attachments, '[]'::jsonb),
      'message_at',    _msg.created_at,
      'sender_name',   _p.display_name,
      'sender_username', _p.username,
      'chat_title',    _chat_row.title,
      'chat_type',     _chat_row.type
    );
    -- повторная жалоба на то же сообщение не создаёт дубль
    select r.id into _id from public.reports r where r.reporter_id = _me and r.message_id = _message;
    if _id is not null then
      if _block and _target is not null and _target <> _me then
        insert into public.user_blocks (blocker_id, blocked_id) values (_me, _target) on conflict do nothing;
      end if;
      return _id;
    end if;

  elsif _kind = 'user' then
    if _user is null or _user = _me then raise exception 'Нельзя пожаловаться на себя'; end if;
    select * into _p from public.profiles where id = _user;
    if _p.id is null then raise exception 'Человек не найден'; end if;
    _target := _user;
    _snapshot := jsonb_build_object(
      'sender_name', _p.display_name,
      'sender_username', _p.username,
      'bio', left(coalesce(_p.bio, ''), 500),
      'avatar_url', _p.avatar_url
    );

  else
    if _chat is null or not public.is_chat_member(_chat) then raise exception 'Чат недоступен'; end if;
    select * into _chat_row from public.chats where id = _chat;
    _chat_id := _chat;
    _snapshot := jsonb_build_object('chat_title', _chat_row.title, 'chat_type', _chat_row.type);
  end if;

  insert into public.reports (reporter_id, target_user_id, chat_id, message_id, kind, reason, details, snapshot)
  values (_me, _target, _chat_id, case when _kind = 'message' then _message end, _kind, _reason,
          nullif(left(trim(coalesce(_details, '')), 500), ''), _snapshot)
  returning id into _id;

  if _block and _target is not null and _target <> _me then
    insert into public.user_blocks (blocker_id, blocked_id) values (_me, _target) on conflict do nothing;
  end if;

  return _id;
end $$;

-- Очередь жалоб для владельца и админов. Открытые — от старых к новым: на них нужно ответить быстро.
create or replace function public.admin_list_reports(_status text default 'open', _limit int default 100)
returns jsonb language plpgsql security definer stable set search_path = public as $$
begin
  if not public.is_staff() then raise exception 'Недостаточно прав'; end if;
  return coalesce((
    select jsonb_agg(x.j order by x.sort_key)
    from (
      select
        jsonb_build_object(
          'id', r.id,
          'kind', r.kind,
          'reason', r.reason,
          'details', r.details,
          'status', r.status,
          'resolution_note', r.resolution_note,
          'created_at', r.created_at,
          'resolved_at', r.resolved_at,
          'snapshot', r.snapshot,
          'message_id', r.message_id,
          'chat_id', r.chat_id,
          'message_alive', coalesce((select m.deleted_at is null from public.messages m where m.id = r.message_id), false),
          'reporter', (select jsonb_build_object('id', p.id, 'username', p.username, 'display_name', p.display_name)
                       from public.profiles p where p.id = r.reporter_id),
          'target', (select jsonb_build_object('id', p.id, 'username', p.username, 'display_name', p.display_name,
                                               'avatar_url', p.avatar_url, 'role', p.role)
                     from public.profiles p where p.id = r.target_user_id),
          'target_banned', exists (select 1 from public.bans b
                                   where b.user_id = r.target_user_id and (b.until is null or b.until > now()))
        ) as j,
        case when r.status = 'open' then extract(epoch from r.created_at)
             else -extract(epoch from r.created_at) end as sort_key
      from public.reports r
      where (_status = 'all' or r.status = _status)
      order by case when r.status = 'open' then extract(epoch from r.created_at)
                    else -extract(epoch from r.created_at) end
      limit greatest(1, least(coalesce(_limit, 100), 200))
    ) x
  ), '[]'::jsonb);
end $$;

create or replace function public.admin_resolve_report(_id uuid, _status text, _note text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_staff() then raise exception 'Недостаточно прав'; end if;
  if _status not in ('open', 'actioned', 'dismissed') then raise exception 'Неверный статус'; end if;
  update public.reports
     set status = _status,
         resolution_note = nullif(left(trim(coalesce(_note, '')), 500), ''),
         resolved_by = case when _status = 'open' then null else auth.uid() end,
         resolved_at = case when _status = 'open' then null else now() end
   where id = _id;
end $$;

create or replace function public.admin_open_reports_count()
returns int language plpgsql security definer stable set search_path = public as $$
begin
  if not public.is_staff() then return 0; end if;
  return (select count(*)::int from public.reports where status = 'open');
end $$;

-- ─────────────────── 3. Удаление своего аккаунта ────────────────────────────
-- _check_only = true: только проверить, что удалить можно (приложение сначала чистит файлы,
-- а они удаляются через Storage API, пока человек ещё вошёл в аккаунт).
--
-- Что происходит:
--   • личные чаты и «Избранное» удаляются целиком, у обоих собеседников;
--   • свои сообщения в группах и каналах удаляются;
--   • группы, где вы владелец, переходят к администратору или старейшему участнику, каналы — только
--     к администратору; если преемника нет или в чате больше никого — чат удаляется;
--   • профиль, контакты, блокировки, истории, звонки, устройства и подписки на уведомления удаляются;
--   • жалобы на вас очищаются от текста, жалобы от вас остаются без имени.
create or replace function public.delete_my_account(_check_only boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare
  _me    uuid := auth.uid();
  _role  text;
  _phone text;
  _chat  record;
  _heir  uuid;
begin
  if _me is null then raise exception 'not authenticated'; end if;

  select role into _role from public.profiles where id = _me;
  if _role is null then raise exception 'Профиль не найден'; end if;
  if _role = 'owner' then raise exception 'Аккаунт владельца нельзя удалить из приложения'; end if;
  -- Иначе блокировку можно было бы обойти удалением аккаунта (запись о блокировке уходит вместе с ним).
  if exists (select 1 from public.bans b where b.user_id = _me and (b.until is null or b.until > now())) then
    raise exception 'Доступ к аккаунту ограничен, удалить его из приложения нельзя. Напишите в поддержку';
  end if;

  if _check_only then return; end if;

  -- группы и каналы, где я владелец: передаём права.
  -- Группа переходит к администратору или старейшему участнику. Канал — только администратору:
  -- случайный подписчик владельцем канала становиться не должен, поэтому канал без админов удаляется.
  for _chat in
    select m.chat_id, c.type
    from public.chat_members m
    join public.chats c on c.id = m.chat_id
    where m.user_id = _me and m.role = 'owner' and c.type in ('group', 'channel')
  loop
    select m.user_id into _heir
    from public.chat_members m
    where m.chat_id = _chat.chat_id
      and m.user_id <> _me
      and (_chat.type = 'group' or m.role = 'admin')
    order by (m.role = 'admin') desc, m.joined_at asc
    limit 1;

    if _heir is not null then
      update public.chat_members set role = 'owner' where chat_id = _chat.chat_id and user_id = _heir;
    elsif _chat.type = 'channel' then
      delete from public.chats where id = _chat.chat_id;
    end if;
  end loop;

  -- группы и каналы, где кроме меня никого нет
  delete from public.chats c
  where c.type in ('group', 'channel')
    and exists (select 1 from public.chat_members m where m.chat_id = c.id and m.user_id = _me)
    and not exists (select 1 from public.chat_members m where m.chat_id = c.id and m.user_id <> _me);

  -- личные чаты и «Избранное»
  delete from public.chats c
  where c.type in ('direct', 'saved')
    and exists (select 1 from public.chat_members m where m.chat_id = c.id and m.user_id = _me);

  -- мои сообщения в оставшихся группах и каналах
  delete from public.messages where sender_id = _me;

  -- привязка номера к Telegram-боту (таблицы создаёт telegram_bot.sql)
  select u.phone into _phone from auth.users u where u.id = _me;
  if _phone is not null then
    if to_regclass('public.telegram_links') is not null then
      delete from public.telegram_links where phone = regexp_replace(_phone, '\D', '', 'g');
    end if;
    if to_regclass('public.telegram_pending') is not null then
      delete from public.telegram_pending where phone = regexp_replace(_phone, '\D', '', 'g');
    end if;
  end if;

  -- жалобы на меня: текст и имя не храним
  update public.reports
     set snapshot = '{}'::jsonb, details = null, resolution_note = null
   where target_user_id = _me;

  -- сам аккаунт; профиль, контакты, истории, звонки и устройства уходят следом (on delete cascade)
  delete from auth.users where id = _me;
end $$;

-- Никто, кроме вошедших, эти функции вызывать не должен
-- Кто кого заблокировал, наружу не отдаём: функцию вызывают только другие функции базы.
revoke all on function public.is_blocked_pair(uuid, uuid) from public, anon, authenticated;
revoke all on function public.delete_my_account(boolean) from public, anon;
grant execute on function public.delete_my_account(boolean) to authenticated;
revoke all on function public.block_user(uuid), public.unblock_user(uuid), public.get_my_blocks() from public, anon;
grant execute on function public.block_user(uuid), public.unblock_user(uuid), public.get_my_blocks() to authenticated;
revoke all on function public.report_content(text, text, uuid, uuid, uuid, text, boolean) from public, anon;
grant execute on function public.report_content(text, text, uuid, uuid, uuid, text, boolean) to authenticated;
revoke all on function public.admin_list_reports(text, int), public.admin_resolve_report(uuid, text, text), public.admin_open_reports_count() from public, anon;
grant execute on function public.admin_list_reports(text, int), public.admin_resolve_report(uuid, text, text), public.admin_open_reports_count() to authenticated;

-- ───────────────────────────── ГОТОВО ───────────────────────────────────────
-- Проверка: должно вернуть 3 таблицы/функции — user_blocks, reports, delete_my_account
--   select (select count(*) from pg_class where relname in ('user_blocks','reports')) as tables,
--          (select count(*) from pg_proc where proname in ('delete_my_account','report_content','block_user')) as funcs;
