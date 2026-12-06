-- ════════════════════════════════════════════════════════════════════════════
--  NOVA — исправления безопасности и прав (запускать ПОСЛЕДНИМ)
--
--  Supabase → SQL Editor → вставить весь файл → Run. Повторный запуск безопасен.
--  Файлы schema.sql и admin.sql после него заново не запускайте: они вернут старые правила.
--
--  Что чинит:
--   1. Любой человек мог сам записать себя в чужой чат и стать в нём владельцем.
--   2. Любой подписчик канала мог писать в канал и менять его название.
--   3. «Без звука» не отключал уведомления на закрытом приложении.
--   4. Звонить и слать «входящий звонок» можно было кому угодно, даже при выключенном приёме.
--   5. Список тех, кто смотрел истории, был виден всем.
--   6. В адрес push-уведомления можно было подставить любой сайт.
--   7. Администратор мог снять галочку и подписку с владельца.
--   8. Владелец: тариф «Premium» (после смены порядка тарифов).
-- ════════════════════════════════════════════════════════════════════════════

-- ─────────────────── 1. Состав чатов и роли ─────────────────────────────────
-- Вступление — только через функции приложения (create_group_chat, join_public_channel и т.п.).
drop policy if exists members_insert on public.chat_members;
drop function if exists public.join_chat(uuid);   -- пускала в любой чат по его id

-- Свою строку участника можно менять (закреп, «без звука», прочитано), но не роль и не чат.
create or replace function public.guard_chat_members()
returns trigger language plpgsql as $$
begin
  if current_user in ('authenticated', 'anon') then
    if new.chat_id is distinct from old.chat_id
       or new.user_id is distinct from old.user_id
       or new.role is distinct from old.role then
      raise exception 'Роль и состав чата напрямую менять нельзя';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists chat_members_guard on public.chat_members;
create trigger chat_members_guard
  before update on public.chat_members
  for each row execute function public.guard_chat_members();

-- ─────────────────── 2. Правка чатов и публикации в каналах ─────────────────
-- Название и аватар группы или канала меняют только владелец и администраторы.
drop policy if exists chats_update on public.chats;
create policy chats_update on public.chats for update to authenticated
  using (
    chats.type in ('group', 'channel')
    and exists (select 1 from public.chat_members m
                where m.chat_id = chats.id and m.user_id = auth.uid() and m.role in ('owner', 'admin'))
  )
  with check (
    chats.type in ('group', 'channel')
    and exists (select 1 from public.chat_members m
                where m.chat_id = chats.id and m.user_id = auth.uid() and m.role in ('owner', 'admin'))
  );

-- Тип чата, автора и «публичность» канала с клиента менять нельзя (публичность — через set_channel_public).
create or replace function public.guard_chats()
returns trigger language plpgsql as $$
begin
  if current_user in ('authenticated', 'anon') then
    if new.type is distinct from old.type
       or new.created_by is distinct from old.created_by
       or to_jsonb(new) -> 'is_public' is distinct from to_jsonb(old) -> 'is_public' then
      raise exception 'Это свойство чата меняется только через функции приложения';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists chats_guard on public.chats;
create trigger chats_guard
  before update on public.chats
  for each row execute function public.guard_chats();

-- В канал пишут только владелец и администраторы (остальные — читатели).
drop policy if exists messages_insert on public.messages;
create policy messages_insert on public.messages for insert to authenticated
  with check (
    sender_id = auth.uid()
    and public.is_chat_member(chat_id)
    and not public.is_blocked()
    and (
      (select c.type from public.chats c where c.id = messages.chat_id) <> 'channel'
      or exists (select 1 from public.chat_members m
                 where m.chat_id = messages.chat_id and m.user_id = auth.uid() and m.role in ('owner', 'admin'))
    )
  );

-- Своё сообщение можно изменить, но нельзя «переселить» в чужой чат.
drop policy if exists messages_update on public.messages;
create policy messages_update on public.messages for update to authenticated
  using (sender_id = auth.uid())
  with check (sender_id = auth.uid() and public.is_chat_member(chat_id));

-- ─────────────────── 3. Моя роль в чате (для интерфейса) ────────────────────
-- Та же get_my_chats, что в calls.sql, плюс поле my_role.
create or replace function public.get_my_chats()
returns jsonb language sql security definer stable set search_path = public as $$
  with my as (
    select c.*, m.is_pinned, m.is_muted, m.last_read_at, m.role as my_role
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
      my.created_at, my.updated_at, my.my_role,
      coalesce(lm.created_at, my.created_at) as sort_time,
      (
        select count(*) from public.messages um
        where um.chat_id = my.id and um.created_at > my.last_read_at
          and um.sender_id <> auth.uid() and um.deleted_at is null
      ) as unread_count,
      (
        select case when p.show_last_seen then to_jsonb(p) else to_jsonb(p) - 'last_seen' end
        from public.profiles p
        join public.chat_members cm on cm.user_id = p.id
        where cm.chat_id = my.id and p.id <> auth.uid() limit 1
      ) as other_user,
      (
        select coalesce(jsonb_agg(case when p2.show_last_seen then to_jsonb(p2) else to_jsonb(p2) - 'last_seen' end), '[]'::jsonb)
        from public.profiles p2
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

-- ─────────────────── 4. «Без звука» работает и для push ─────────────────────
-- Кто заглушил чат (меню «Без звука» или настройки уведомлений чата) — уведомление не получает.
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
      );
end $$;

-- ─────────────────── 5. Звонки ──────────────────────────────────────────────
-- Записи о звонках создаёт только функция log_call: она проверяет, что звонить можно.
drop policy if exists calls_insert on public.calls;

create or replace function public.log_call(_callee uuid, _kind text)
returns uuid language plpgsql security definer set search_path = public as $$
declare _id uuid;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if _callee is null or _callee = auth.uid() then raise exception 'Звонок невозможен: неверный собеседник'; end if;
  if public.is_blocked() then raise exception 'Звонок невозможен: ваш доступ ограничен'; end if;
  if not exists (select 1 from public.profiles p where p.id = _callee and coalesce(p.allow_calls, true)) then
    raise exception 'Звонок невозможен: собеседник отключил приём звонков';
  end if;

  insert into public.calls (caller_id, callee_id, kind)
  values (auth.uid(), _callee, case when _kind = 'video' then 'video' else 'audio' end)
  returning id into _id;
  return _id;
end $$;

-- ─────────────────── 6. Кто смотрел истории ─────────────────────────────────
-- Видно свои просмотры и просмотры своих историй.
drop policy if exists story_views_select on public.story_views;
create policy story_views_select on public.story_views for select to authenticated
  using (
    user_id = auth.uid()
    or exists (select 1 from public.stories s where s.id = story_views.story_id and s.user_id = auth.uid())
  );

-- ─────────────────── 7. Адрес push-уведомлений ──────────────────────────────
-- Принимаем только адреса настоящих служб доставки браузеров: Chrome/Edge/Opera/Samsung (Google),
-- Firefox (Mozilla), Safari (Apple), Windows.
create or replace function public.save_push_subscription(
  _endpoint text,
  _p256dh   text,
  _auth     text,
  _ua       text default null
)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if _endpoint is null or _endpoint = '' then raise exception 'empty endpoint'; end if;
  if _endpoint !~* '^https://([a-z0-9-]+\.)*(googleapis\.com|push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com)(:443)?/' then
    raise exception 'Недопустимый адрес службы уведомлений';
  end if;

  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth_key, user_agent)
  values (auth.uid(), _endpoint, _p256dh, _auth, _ua)
  on conflict (endpoint) do update
    set user_id    = excluded.user_id,
        p256dh     = excluded.p256dh,
        auth_key   = excluded.auth_key,
        user_agent = excluded.user_agent,
        last_used  = now();
end $$;

-- ─────────────────── 8. Владельца не трогает администратор ──────────────────
create or replace function public.admin_set_verified(_user uuid, _value boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_staff() then raise exception 'Недостаточно прав'; end if;
  if exists (select 1 from public.profiles where id = _user and role = 'owner') and not public.is_owner() then
    raise exception 'Данные владельца меняет только владелец';
  end if;
  perform set_config('nova.admin_action', 'on', true);
  update public.profiles set is_verified = _value where id = _user;
end $$;

create or replace function public.admin_set_premium(_user uuid, _days int, _tier text default 'premium')
returns timestamptz language plpgsql security definer set search_path = public as $$
declare _result timestamptz;
begin
  if not public.is_staff() then raise exception 'Недостаточно прав'; end if;
  if _tier not in ('premium','pro') then raise exception 'Неизвестный тариф'; end if;
  if exists (select 1 from public.profiles where id = _user and role = 'owner') and not public.is_owner() then
    raise exception 'Данные владельца меняет только владелец';
  end if;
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

-- ─────────────────── 9. Владелец — тариф Premium ────────────────────────────
-- Раньше владельцу выдавался «pro», а теперь это средний тариф: возвращаем высший.
select set_config('nova.admin_action', 'on', false);
update public.profiles set premium_tier = 'premium'
where role = 'owner' and premium_until > now() and premium_tier is distinct from 'premium';
select set_config('nova.admin_action', 'off', false);

-- ───────────────────────────── ГОТОВО ───────────────────────────────────────
