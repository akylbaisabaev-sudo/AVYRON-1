-- ════════════════════════════════════════════════════════════════════════════
--  NOVA — защита от спама и злоупотреблений
--
--  Выполните этот файл целиком в Supabase → SQL Editor ПОСЛЕ остальных файлов.
--  Запускать можно сколько угодно раз — ничего не сломается.
--
--  Что делает:
--   1. Сообщения: не длиннее 8000 символов, не больше 30 вложений, не чаще
--      150 в минуту и 1200 в час с одного аккаунта.
--   2. Новые чаты: не больше 30 в час и 150 в сутки с одного аккаунта
--      (иначе незнакомцу можно написать «всем подряд»).
--   3. Звонки: не больше 12 в минуту и 120 в час (иначе можно «забить звонками»).
--   4. Истории: не больше 40 в сутки, текст не длиннее 1000 символов.
--   5. Файлы: не больше 60 загрузок в минуту и 1 ГБ на человека. Список файлов
--      в хранилище больше не виден посторонним: раньше любой, даже без входа,
--      мог получить список всех файлов всех чатов и открыть их по ссылкам.
--      Сами ссылки на файлы работают как раньше, картинки в чатах не пропадут.
--
--  ВАЖНО: файл schema.sql задаёт правила хранилища заново. Если когда-нибудь
--  запустите schema.sql ещё раз, запустите после него и этот файл.
-- ════════════════════════════════════════════════════════════════════════════

-- ─────────────────── 1. Сообщения ───────────────────────────────────────────

create index if not exists messages_sender_time_idx on public.messages (sender_id, created_at desc);

create or replace function public.guard_message_abuse()
returns trigger language plpgsql security definer set search_path = public as $$
declare _n int;
begin
  -- служебные записи без человека (системные сообщения) не проверяем
  if new.sender_id is null or auth.uid() is null then return new; end if;

  if char_length(coalesce(new.content, '')) > 8000 then
    raise exception 'Сообщение слишком длинное: не больше 8000 символов' using errcode = 'P0001';
  end if;
  if jsonb_typeof(new.attachments) = 'array' and jsonb_array_length(new.attachments) > 30 then
    raise exception 'Слишком много вложений в одном сообщении' using errcode = 'P0001';
  end if;
  if octet_length(new.attachments::text) > 30000 then
    raise exception 'Слишком большое вложение' using errcode = 'P0001';
  end if;

  if tg_op = 'INSERT' then
    select count(*) into _n from public.messages m
     where m.sender_id = new.sender_id and m.created_at > now() - interval '1 minute';
    if _n >= 150 then
      raise exception 'Вы отправляете сообщения слишком часто. Подождите минуту' using errcode = 'P0001';
    end if;
    select count(*) into _n from public.messages m
     where m.sender_id = new.sender_id and m.created_at > now() - interval '1 hour';
    if _n >= 1200 then
      raise exception 'Достигнут лимит сообщений за час. Попробуйте позже' using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists messages_abuse_guard on public.messages;
create trigger messages_abuse_guard
  before insert or update of content, attachments on public.messages
  for each row execute function public.guard_message_abuse();

-- ─────────────────── 2. Новые чаты ──────────────────────────────────────────

create index if not exists chats_creator_time_idx on public.chats (created_by, created_at desc);

create or replace function public.guard_chat_abuse()
returns trigger language plpgsql security definer set search_path = public as $$
declare _n int;
begin
  if new.created_by is null or auth.uid() is null or new.type = 'saved' then return new; end if;

  select count(*) into _n from public.chats c
   where c.created_by = new.created_by and c.type <> 'saved' and c.created_at > now() - interval '1 hour';
  if _n >= 30 then
    raise exception 'Слишком много новых чатов за час. Попробуйте позже' using errcode = 'P0001';
  end if;
  select count(*) into _n from public.chats c
   where c.created_by = new.created_by and c.type <> 'saved' and c.created_at > now() - interval '1 day';
  if _n >= 150 then
    raise exception 'Слишком много новых чатов за сутки. Попробуйте завтра' using errcode = 'P0001';
  end if;
  return new;
end $$;

drop trigger if exists chats_abuse_guard on public.chats;
create trigger chats_abuse_guard
  before insert on public.chats
  for each row execute function public.guard_chat_abuse();

-- ─────────────────── 3. Звонки ──────────────────────────────────────────────

create or replace function public.guard_call_abuse()
returns trigger language plpgsql security definer set search_path = public as $$
declare _n int;
begin
  if auth.uid() is null then return new; end if;

  select count(*) into _n from public.calls c
   where c.caller_id = new.caller_id and c.created_at > now() - interval '1 minute';
  if _n >= 12 then
    raise exception 'Слишком много звонков подряд. Подождите минуту' using errcode = 'P0001';
  end if;
  select count(*) into _n from public.calls c
   where c.caller_id = new.caller_id and c.created_at > now() - interval '1 hour';
  if _n >= 120 then
    raise exception 'Слишком много звонков за час. Попробуйте позже' using errcode = 'P0001';
  end if;
  return new;
end $$;

drop trigger if exists calls_abuse_guard on public.calls;
create trigger calls_abuse_guard
  before insert on public.calls
  for each row execute function public.guard_call_abuse();

-- ─────────────────── 4. Истории ─────────────────────────────────────────────

create index if not exists stories_user_time_idx on public.stories (user_id, created_at desc);

create or replace function public.guard_story_abuse()
returns trigger language plpgsql security definer set search_path = public as $$
declare _n int;
begin
  if auth.uid() is null then return new; end if;

  if char_length(coalesce(new.text, '')) > 1000 then
    raise exception 'Текст истории слишком длинный: не больше 1000 символов' using errcode = 'P0001';
  end if;
  select count(*) into _n from public.stories s
   where s.user_id = new.user_id and s.created_at > now() - interval '1 day';
  if _n >= 40 then
    raise exception 'Слишком много историй за сутки. Попробуйте завтра' using errcode = 'P0001';
  end if;
  return new;
end $$;

drop trigger if exists stories_abuse_guard on public.stories;
create trigger stories_abuse_guard
  before insert on public.stories
  for each row execute function public.guard_story_abuse();

-- ─────────────────── 5. Файлы ───────────────────────────────────────────────

-- Сколько всего файлов может хранить один человек. Бесплатный тариф Supabase даёт 1 ГБ на ВЕСЬ проект,
-- поэтому после перехода на платный тариф это число можно поднять — оно здесь одно.
create or replace function public.storage_quota_bytes()
returns bigint language sql immutable as $$ select 1073741824::bigint $$;   -- 1 ГБ

create or replace function public.storage_upload_allowed(_bucket text)
returns boolean language plpgsql security definer set search_path = public, storage as $$
declare
  _uid    uuid := auth.uid();
  _prefix text;
  _recent int;
  _used   bigint;
begin
  if _uid is null then return false; end if;
  _prefix := _uid::text || '/';

  select count(*) into _recent from storage.objects o
   where o.bucket_id = _bucket and starts_with(o.name, _prefix) and o.created_at > now() - interval '1 minute';
  if _recent >= 60 then return false; end if;

  select coalesce(sum(coalesce((o.metadata ->> 'size')::bigint, 0)), 0) into _used
    from storage.objects o
   where o.bucket_id in ('avatars', 'chat-media') and starts_with(o.name, _prefix);
  return _used < public.storage_quota_bytes();
end $$;

revoke all on function public.storage_upload_allowed(text) from public, anon;
grant execute on function public.storage_upload_allowed(text) to authenticated;

drop policy if exists "nova upload files" on storage.objects;
create policy "nova upload files" on storage.objects for insert to authenticated
  with check (
    bucket_id in ('avatars', 'chat-media')
    and (storage.foldername(name))[1] = auth.uid()::text
    and public.storage_upload_allowed(bucket_id)
  );

-- Раньше правило «читать» разрешало ВСЕМ (даже без входа) видеть список файлов в хранилище.
-- Теперь список видит только владелец своей папки. Открыть файл по ссылке по-прежнему может любой:
-- бакеты публичные, а такие ссылки правилами не ограничиваются.
drop policy if exists "nova read files" on storage.objects;
create policy "nova read files" on storage.objects for select to authenticated
  using (bucket_id in ('avatars', 'chat-media') and (storage.foldername(name))[1] = auth.uid()::text);

-- Служебные функции вызывает сама база, снаружи они не нужны
revoke all on function public.guard_message_abuse(), public.guard_chat_abuse(),
                       public.guard_call_abuse(),    public.guard_story_abuse() from public, anon, authenticated;

-- ───────────────────────────── ГОТОВО ───────────────────────────────────────
-- Проверка: должно вернуть 4 триггера и 2 правила хранилища
--   select (select count(*) from pg_trigger where tgname in
--            ('messages_abuse_guard','chats_abuse_guard','calls_abuse_guard','stories_abuse_guard')) as triggers,
--          (select count(*) from pg_policies where schemaname = 'storage'
--            and policyname in ('nova upload files','nova read files')) as policies;
