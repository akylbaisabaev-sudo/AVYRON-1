-- ============================================================================
--  NOVA Messenger — полная схема базы данных
--  Вставьте весь файл в Supabase → SQL Editor → New query → Run
--  Скрипт можно запускать повторно: он не ломает уже созданные данные.
-- ============================================================================

create extension if not exists pgcrypto;

-- ────────────────────────────── ТАБЛИЦЫ ─────────────────────────────────────

create table if not exists public.profiles (
  id           uuid primary key references auth.users(id) on delete cascade,
  username     text not null,
  display_name text not null,
  avatar_url   text,
  bio          text,
  phone        text,
  last_seen    timestamptz not null default now(),
  created_at   timestamptz not null default now()
);
create unique index if not exists profiles_username_key on public.profiles (lower(username));

create table if not exists public.chats (
  id         uuid primary key default gen_random_uuid(),
  type       text not null default 'direct' check (type in ('direct','group','channel','saved')),
  title      text,
  avatar_url text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.chat_members (
  chat_id      uuid not null references public.chats(id) on delete cascade,
  user_id      uuid not null references public.profiles(id) on delete cascade,
  role         text not null default 'member' check (role in ('member','admin','owner')),
  is_pinned    boolean not null default false,
  is_muted     boolean not null default false,
  last_read_at timestamptz not null default to_timestamp(0),
  joined_at    timestamptz not null default now(),
  primary key (chat_id, user_id)
);
create index if not exists chat_members_user_idx on public.chat_members (user_id);

create table if not exists public.messages (
  id          uuid primary key default gen_random_uuid(),
  chat_id     uuid not null references public.chats(id) on delete cascade,
  sender_id   uuid references public.profiles(id) on delete set null,
  content     text not null default '',
  attachments jsonb not null default '[]'::jsonb,
  reply_to_id uuid references public.messages(id) on delete set null,
  created_at  timestamptz not null default now(),
  edited_at   timestamptz,
  deleted_at  timestamptz
);
create index if not exists messages_chat_idx on public.messages (chat_id, created_at);

create table if not exists public.message_reactions (
  message_id uuid not null references public.messages(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  emoji      text not null,
  created_at timestamptz not null default now(),
  primary key (message_id, user_id)
);

create table if not exists public.stories (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles(id) on delete cascade,
  text       text not null default '',
  emoji      text not null default '✨',
  gradient   text[] not null default array['#22D3EE','#3B82F6'],
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '24 hours'
);

create table if not exists public.story_views (
  story_id uuid not null references public.stories(id) on delete cascade,
  user_id  uuid not null references public.profiles(id) on delete cascade,
  primary key (story_id, user_id)
);

-- ──────────────── ПРОФИЛЬ СОЗДАЁТСЯ АВТОМАТИЧЕСКИ ПРИ РЕГИСТРАЦИИ ───────────

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  base_name text;
  try_name  text;
  n         int := 0;
begin
  base_name := lower(coalesce(nullif(new.raw_user_meta_data->>'username',''), split_part(new.email,'@',1)));
  base_name := regexp_replace(base_name, '[^a-z0-9_]', '', 'g');
  if base_name = '' then base_name := 'user'; end if;

  try_name := base_name;
  while exists (select 1 from public.profiles p where lower(p.username) = try_name) loop
    n := n + 1;
    try_name := base_name || n::text;
  end loop;

  insert into public.profiles (id, username, display_name)
  values (
    new.id,
    try_name,
    coalesce(nullif(new.raw_user_meta_data->>'display_name',''), try_name)
  )
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ─────────── ВСПОМОГАТЕЛЬНЫЕ ФУНКЦИИ (обходят RLS, чтобы не было рекурсии) ──

create or replace function public.is_chat_member(_chat uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select exists (
    select 1 from public.chat_members m
    where m.chat_id = _chat and m.user_id = auth.uid()
  );
$$;

create or replace function public.can_see_message(_message uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select exists (
    select 1
    from public.messages m
    join public.chat_members cm on cm.chat_id = m.chat_id
    where m.id = _message and cm.user_id = auth.uid()
  );
$$;

-- ───────────────────────────── RLS ПОЛИТИКИ ─────────────────────────────────

alter table public.profiles          enable row level security;
alter table public.chats             enable row level security;
alter table public.chat_members      enable row level security;
alter table public.messages          enable row level security;
alter table public.message_reactions enable row level security;
alter table public.stories           enable row level security;
alter table public.story_views       enable row level security;

drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated using (true);
drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());
drop policy if exists profiles_insert on public.profiles;
create policy profiles_insert on public.profiles for insert to authenticated with check (id = auth.uid());

drop policy if exists chats_select on public.chats;
create policy chats_select on public.chats for select to authenticated using (public.is_chat_member(id));
drop policy if exists chats_insert on public.chats;
create policy chats_insert on public.chats for insert to authenticated with check (created_by = auth.uid());
drop policy if exists chats_update on public.chats;
create policy chats_update on public.chats for update to authenticated using (public.is_chat_member(id));

drop policy if exists members_select on public.chat_members;
create policy members_select on public.chat_members for select to authenticated using (public.is_chat_member(chat_id));
drop policy if exists members_insert on public.chat_members;
create policy members_insert on public.chat_members for insert to authenticated with check (user_id = auth.uid() or public.is_chat_member(chat_id));
drop policy if exists members_update on public.chat_members;
create policy members_update on public.chat_members for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists members_delete on public.chat_members;
create policy members_delete on public.chat_members for delete to authenticated using (user_id = auth.uid());

drop policy if exists messages_select on public.messages;
create policy messages_select on public.messages for select to authenticated using (public.is_chat_member(chat_id));
drop policy if exists messages_insert on public.messages;
create policy messages_insert on public.messages for insert to authenticated with check (sender_id = auth.uid() and public.is_chat_member(chat_id));
drop policy if exists messages_update on public.messages;
create policy messages_update on public.messages for update to authenticated using (sender_id = auth.uid());
drop policy if exists messages_delete on public.messages;
create policy messages_delete on public.messages for delete to authenticated using (sender_id = auth.uid());

drop policy if exists reactions_select on public.message_reactions;
create policy reactions_select on public.message_reactions for select to authenticated using (public.can_see_message(message_id));
drop policy if exists reactions_write on public.message_reactions;
create policy reactions_write on public.message_reactions for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid() and public.can_see_message(message_id));

drop policy if exists stories_select on public.stories;
create policy stories_select on public.stories for select to authenticated using (expires_at > now());
drop policy if exists stories_write on public.stories;
create policy stories_write on public.stories for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists story_views_select on public.story_views;
create policy story_views_select on public.story_views for select to authenticated using (true);
drop policy if exists story_views_write on public.story_views;
create policy story_views_write on public.story_views for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ────────────────────────────── ФУНКЦИИ API ─────────────────────────────────

-- Поиск людей по @username или имени
create or replace function public.search_users(_q text)
returns setof public.profiles language sql security definer stable set search_path = public as $$
  select * from public.profiles
  where id <> auth.uid()
    and (_q = '' or username ilike '%' || _q || '%' or display_name ilike '%' || _q || '%')
  order by display_name
  limit 50;
$$;

-- Личный чат с человеком: находит существующий или создаёт новый
create or replace function public.start_direct_chat(_other uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  _me   uuid := auth.uid();
  _chat uuid;
begin
  if _me is null then raise exception 'not authenticated'; end if;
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

-- «Избранное» — личные заметки
create or replace function public.get_saved_chat()
returns uuid language plpgsql security definer set search_path = public as $$
declare
  _me   uuid := auth.uid();
  _chat uuid;
begin
  select c.id into _chat
  from public.chats c
  join public.chat_members m on m.chat_id = c.id and m.user_id = _me
  where c.type = 'saved' limit 1;

  if _chat is not null then return _chat; end if;

  insert into public.chats (type, title, created_by) values ('saved', 'Избранное', _me) returning id into _chat;
  insert into public.chat_members (chat_id, user_id, role) values (_chat, _me, 'owner');
  return _chat;
end $$;

-- Группа или канал
create or replace function public.create_group_chat(_title text, _type text, _members uuid[])
returns uuid language plpgsql security definer set search_path = public as $$
declare
  _me   uuid := auth.uid();
  _chat uuid;
  _u    uuid;
begin
  if _me is null then raise exception 'not authenticated'; end if;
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

-- Присоединиться к чату по ссылке/id
create or replace function public.join_chat(_chat uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare _me uuid := auth.uid();
begin
  if _me is null then raise exception 'not authenticated'; end if;
  insert into public.chat_members (chat_id, user_id) values (_chat, _me) on conflict do nothing;
  return _chat;
end $$;

-- Отметить чат прочитанным
create or replace function public.mark_chat_read(_chat uuid)
returns void language sql security definer set search_path = public as $$
  update public.chat_members set last_read_at = now()
  where chat_id = _chat and user_id = auth.uid();
$$;

-- Поставить/снять реакцию (одна реакция на сообщение от человека)
create or replace function public.toggle_reaction(_message uuid, _emoji text)
returns void language plpgsql security definer set search_path = public as $$
declare _me uuid := auth.uid(); _current text;
begin
  select emoji into _current from public.message_reactions where message_id = _message and user_id = _me;
  if _current = _emoji then
    delete from public.message_reactions where message_id = _message and user_id = _me;
  else
    insert into public.message_reactions (message_id, user_id, emoji) values (_message, _me, _emoji)
    on conflict (message_id, user_id) do update set emoji = excluded.emoji, created_at = now();
  end if;
end $$;

-- Список чатов со всем необходимым за один запрос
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

-- ──────────────────────── REALTIME (живые сообщения) ────────────────────────

alter table public.messages          replica identity full;
alter table public.message_reactions replica identity full;
alter table public.chat_members      replica identity full;
alter table public.profiles          replica identity full;

do $$
begin
  begin alter publication supabase_realtime add table public.messages;          exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.message_reactions; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.chat_members;      exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.profiles;          exception when duplicate_object then null; end;
end $$;

-- ───────────────────────── ХРАНИЛИЩЕ ФАЙЛОВ ─────────────────────────────────

insert into storage.buckets (id, name, public) values ('avatars','avatars',true)         on conflict (id) do nothing;
insert into storage.buckets (id, name, public) values ('chat-media','chat-media',true)   on conflict (id) do nothing;

drop policy if exists "nova read files"   on storage.objects;
create policy "nova read files" on storage.objects for select to public
  using (bucket_id in ('avatars','chat-media'));

drop policy if exists "nova upload files" on storage.objects;
create policy "nova upload files" on storage.objects for insert to authenticated
  with check (bucket_id in ('avatars','chat-media') and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "nova manage files" on storage.objects;
create policy "nova manage files" on storage.objects for update to authenticated
  using (bucket_id in ('avatars','chat-media') and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "nova delete files" on storage.objects;
create policy "nova delete files" on storage.objects for delete to authenticated
  using (bucket_id in ('avatars','chat-media') and (storage.foldername(name))[1] = auth.uid()::text);

-- ───────────────────────────── ГОТОВО ───────────────────────────────────────
-- Дальше: Authentication → Sign In / Providers → Email → выключите "Confirm email",
-- чтобы можно было сразу входить без письма на почту.
