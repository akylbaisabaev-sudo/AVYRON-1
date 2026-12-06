-- ════════════════════════════════════════════════════════════════════════════
--  AVYRON Premium — приватность и оформление
--
--  Выполните этот файл в Supabase → SQL Editor один раз (повторный запуск безопасен).
--  Что делает:
--   1. «Писать мне могут только контакты» — сервер сам не пропускает чужие сообщения.
--   2. Эмодзи-статус у имени (на день / неделю / месяц / без срока).
--   3. Несколько реакций на сообщение: 1 у обычных, до 3 у Premium.
--   4. Папки с чатами: до 5 у обычных, до 30 у Premium.
--   5. «О себе»: до 70 символов у обычных, до 300 у Premium.
--   6. Теги у сохранённых сообщений в «Избранном» (только Premium).
--   7. Видео на аватарке (только Premium).
--   8. Публичные каналы: поиск по названию — для всех, поиск по сообщениям в них — только Premium.
--   Включить 1 и 2 может только человек с активной подпиской Premium.
-- ════════════════════════════════════════════════════════════════════════════

-- ── Новые поля профиля ──────────────────────────────────────────────────────
alter table public.profiles add column if not exists restrict_incoming  boolean not null default false;
alter table public.profiles add column if not exists emoji_status       text;
alter table public.profiles add column if not exists emoji_status_until timestamptz;
alter table public.profiles add column if not exists avatar_video_url   text;

do $$ begin
  alter table public.profiles add constraint profiles_emoji_status_len
    check (emoji_status is null or char_length(emoji_status) between 1 and 16);
exception when duplicate_object then null; end $$;

-- ── Включать эти функции можно только с активным Premium ────────────────────
-- Проверяем СТАРОЕ значение premium_until: подставить себе подписку в том же запросе нельзя.
create or replace function public.guard_premium_profile_fields()
returns trigger language plpgsql as $$
declare _premium boolean := coalesce(old.premium_until > now(), false);
begin
  if new.restrict_incoming and not old.restrict_incoming and not _premium then
    raise exception 'Эта функция доступна только с AVYRON Premium';
  end if;
  if new.emoji_status is not null and new.emoji_status is distinct from old.emoji_status and not _premium then
    raise exception 'Эмодзи-статус доступен только с AVYRON Premium';
  end if;
  if new.avatar_video_url is not null and new.avatar_video_url is distinct from old.avatar_video_url and not _premium then
    raise exception 'Видео на аватарке доступно только с AVYRON Premium';
  end if;
  -- «О себе»: до 70 символов, с Premium — до 300 (уже сохранённый длинный текст не трогаем)
  if new.bio is distinct from old.bio and char_length(coalesce(new.bio, '')) > 70 and not _premium then
    raise exception 'Длинное «О себе» (больше 70 символов) доступно только с AVYRON Premium';
  end if;
  if char_length(coalesce(new.bio, '')) > 300 then
    raise exception 'В «О себе» можно написать не больше 300 символов';
  end if;
  return new;
end $$;

drop trigger if exists profiles_guard_premium on public.profiles;
create trigger profiles_guard_premium
  before update on public.profiles
  for each row execute function public.guard_premium_profile_fields();

-- ── «Писать мне могут только контакты» ──────────────────────────────────────
-- Личный чат: сообщение пройдёт, если получатель не включил ограничение (или Premium
-- закончился), либо отправитель есть в его контактах, либо получатель сам ему уже писал.
create or replace function public.enforce_incoming_restriction()
returns trigger language plpgsql security definer set search_path = public as $$
declare _to uuid;
begin
  if new.sender_id is null then return new; end if;
  if coalesce((select c.type from public.chats c where c.id = new.chat_id), '') <> 'direct' then return new; end if;

  select m.user_id into _to
  from public.chat_members m
  where m.chat_id = new.chat_id and m.user_id <> new.sender_id
  limit 1;
  if _to is null then return new; end if;

  if not exists (
    select 1 from public.profiles p
    where p.id = _to and p.restrict_incoming and p.premium_until > now()
  ) then return new; end if;

  if exists (select 1 from public.contacts k where k.owner_id = _to and k.contact_id = new.sender_id) then return new; end if;
  if exists (select 1 from public.messages x where x.chat_id = new.chat_id and x.sender_id = _to) then return new; end if;

  raise exception 'Пользователь принимает сообщения только от контактов' using errcode = 'P0001';
end $$;

drop trigger if exists messages_restrict_incoming on public.messages;
create trigger messages_restrict_incoming
  before insert on public.messages
  for each row execute function public.enforce_incoming_restriction();

-- ── Несколько реакций на сообщение ──────────────────────────────────────────
-- Раньше первичный ключ был (сообщение, человек): одна реакция. Теперь ещё и эмодзи.
alter table public.message_reactions drop constraint if exists message_reactions_pkey;
alter table public.message_reactions add primary key (message_id, user_id, emoji);

create or replace function public.reaction_limit(_user uuid)
returns int language sql stable security definer set search_path = public as $$
  select case when exists (select 1 from public.profiles p where p.id = _user and p.premium_until > now()) then 3 else 1 end;
$$;

create or replace function public.toggle_reaction(_message uuid, _emoji text)
returns void language plpgsql security definer set search_path = public as $$
declare _me uuid := auth.uid(); _limit int; _count int;
begin
  if _me is null or not public.can_see_message(_message) then return; end if;

  -- та же реакция ещё раз — снимаем её
  if exists (select 1 from public.message_reactions where message_id = _message and user_id = _me and emoji = _emoji) then
    delete from public.message_reactions where message_id = _message and user_id = _me and emoji = _emoji;
    return;
  end if;

  -- мест нет — убираем самые старые свои реакции
  _limit := public.reaction_limit(_me);
  select count(*) into _count from public.message_reactions where message_id = _message and user_id = _me;
  if _count >= _limit then
    delete from public.message_reactions r
    where (r.message_id, r.user_id, r.emoji) in (
      select message_id, user_id, emoji from public.message_reactions
      where message_id = _message and user_id = _me
      order by created_at asc
      limit (_count - _limit + 1)
    );
  end if;

  insert into public.message_reactions (message_id, user_id, emoji) values (_message, _me, _emoji);
end $$;

-- Лимит держится и при обходе функции (прямая вставка в таблицу)
create or replace function public.enforce_reaction_limit()
returns trigger language plpgsql security definer set search_path = public as $$
declare _limit int := public.reaction_limit(new.user_id); _count int;
begin
  select count(*) into _count from public.message_reactions where message_id = new.message_id and user_id = new.user_id;
  if _count >= _limit then
    raise exception 'Больше % реакц. на одно сообщение поставить нельзя', _limit;
  end if;
  return new;
end $$;

drop trigger if exists reactions_limit on public.message_reactions;
create trigger reactions_limit
  before insert on public.message_reactions
  for each row execute function public.enforce_reaction_limit();

-- ── Лимит папок с чатами: 5 обычным, 30 с Premium ───────────────────────────
-- (уже созданные папки не удаляются, даже если их больше лимита — просто новые не создать)
create or replace function public.folder_limit(_user uuid)
returns int language sql stable security definer set search_path = public as $$
  select case when exists (select 1 from public.profiles p where p.id = _user and p.premium_until > now()) then 30 else 5 end;
$$;

create or replace function public.create_chat_folder(
  _name text,
  _icon text default 'folder',
  _color text default '#3B82F6'
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  _next_pos int;
  _new_id uuid;
  _count int;
  _limit int := public.folder_limit(auth.uid());
begin
  select count(*), coalesce(max("position"), -1) + 1 into _count, _next_pos
  from chat_folders where user_id = auth.uid();

  if _count >= _limit then
    raise exception 'Больше % папок создать нельзя', _limit using errcode = 'P0001';
  end if;

  insert into chat_folders (user_id, name, icon, color, "position")
  values (auth.uid(), _name, _icon, _color, _next_pos)
  returning id into _new_id;

  return _new_id;
end;
$$;

-- ── Теги в «Избранном» ───────────────────────────────────────────────────────
alter table public.messages add column if not exists tags text[] not null default '{}';

-- Менять теги может только владелец Premium (в том числе обходным запросом к таблице)
create or replace function public.guard_message_tags()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.tags is distinct from old.tags then
    if not exists (select 1 from public.profiles p where p.id = auth.uid() and p.premium_until > now()) then
      raise exception 'Теги доступны только с AVYRON Premium';
    end if;
    if coalesce(array_length(new.tags, 1), 0) > 5 then
      raise exception 'Не больше 5 тегов на сообщение';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists messages_guard_tags on public.messages;
create trigger messages_guard_tags
  before update on public.messages
  for each row execute function public.guard_message_tags();

-- Поставить теги своему сообщению в «Избранном» (приводим к нижнему регистру, убираем повторы)
create or replace function public.set_message_tags(_message uuid, _tags text[])
returns void language plpgsql security definer set search_path = public as $$
declare _clean text[];
begin
  if not exists (
    select 1 from public.messages m join public.chats c on c.id = m.chat_id
    where m.id = _message and m.sender_id = auth.uid() and c.type = 'saved'
  ) then
    raise exception 'Теги можно ставить только на свои сообщения в «Избранном»';
  end if;
  select coalesce(array_agg(t order by t), '{}') into _clean
  from (select distinct lower(btrim(x)) as t from unnest(coalesce(_tags, '{}')) x) s
  where char_length(t) between 1 and 24;
  update public.messages set tags = _clean where id = _message;
end $$;

-- ── Публичные каналы и глобальный поиск ─────────────────────────────────────
-- Владелец канала (любой пользователь) может сделать его публичным. Найти канал по названию
-- и вступить в него может кто угодно, а искать по сообщениям внутри каналов — только Premium
-- (проверка на сервере).
alter table public.chats add column if not exists is_public boolean not null default false;

create or replace function public.channel_settings(_chat uuid)
returns table (is_public boolean, is_owner boolean)
language sql stable security definer set search_path = public as $$
  select c.is_public,
         exists (select 1 from public.chat_members m where m.chat_id = c.id and m.user_id = auth.uid() and m.role = 'owner')
  from public.chats c where c.id = _chat and c.type = 'channel';
$$;

create or replace function public.set_channel_public(_chat uuid, _public boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (
    select 1 from public.chat_members m join public.chats c on c.id = m.chat_id
    where m.chat_id = _chat and m.user_id = auth.uid() and m.role = 'owner' and c.type = 'channel'
  ) then
    raise exception 'Публичным можно сделать только свой канал';
  end if;
  update public.chats set is_public = _public where id = _chat;
end $$;

create or replace function public.search_public_channels(_q text, _limit int default 20)
returns table (id uuid, title text, avatar_url text, member_count bigint, is_member boolean)
language plpgsql stable security definer set search_path = public as $$
declare _t text := lower(btrim(coalesce(_q, '')));
begin
  if char_length(_t) < 2 then return; end if;
  return query
    select c.id, c.title, c.avatar_url,
           (select count(*) from public.chat_members m where m.chat_id = c.id),
           exists (select 1 from public.chat_members m2 where m2.chat_id = c.id and m2.user_id = auth.uid())
    from public.chats c
    where c.type = 'channel' and c.is_public and position(_t in lower(coalesce(c.title, ''))) > 0
    order by 4 desc, c.title
    limit least(coalesce(_limit, 20), 50);
end $$;

create or replace function public.search_public_posts(_q text, _limit int default 30)
returns table (id uuid, chat_id uuid, chat_title text, chat_avatar text, content text, created_at timestamptz, is_member boolean)
language plpgsql stable security definer set search_path = public as $$
declare _t text := lower(btrim(coalesce(_q, '')));
begin
  if not exists (select 1 from public.profiles p where p.id = auth.uid() and p.premium_until > now()) then
    raise exception 'Глобальный поиск доступен только с AVYRON Premium';
  end if;
  if char_length(_t) < 2 then return; end if;
  return query
    select m.id, m.chat_id, c.title, c.avatar_url, m.content, m.created_at,
           exists (select 1 from public.chat_members cm where cm.chat_id = c.id and cm.user_id = auth.uid())
    from public.messages m join public.chats c on c.id = m.chat_id
    where c.type = 'channel' and c.is_public and m.deleted_at is null
      and position(_t in lower(coalesce(m.content, ''))) > 0
    order by m.created_at desc
    limit least(coalesce(_limit, 30), 60);
end $$;

-- Вступить в публичный канал, найденный через поиск
create or replace function public.join_public_channel(_chat uuid)
returns uuid language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if not exists (select 1 from public.chats c where c.id = _chat and c.type = 'channel' and c.is_public) then
    raise exception 'Канал не найден или не является публичным';
  end if;
  insert into public.chat_members (chat_id, user_id) values (_chat, auth.uid()) on conflict do nothing;
  return _chat;
end $$;

-- ───────────────────────────── ГОТОВО ───────────────────────────────────────
