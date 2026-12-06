-- ============================================================
-- NOVA Messenger — пользовательские папки с чатами
-- Выполните в Supabase SQL Editor
-- ============================================================

-- 1. Таблица папок
create table if not exists public.chat_folders (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users(id) on delete cascade,
  name       text not null check (char_length(name) between 1 and 40),
  icon       text not null default 'folder',
  color      text not null default '#3B82F6',
  "position" int  not null default 0,
  created_at timestamptz not null default now()
);

-- Индекс для быстрого получения папок пользователя
create index if not exists idx_chat_folders_user
  on public.chat_folders(user_id, "position");

-- 2. Таблица привязки чатов к папкам
create table if not exists public.chat_folder_members (
  folder_id  uuid not null references public.chat_folders(id) on delete cascade,
  chat_id    uuid not null,
  added_at   timestamptz not null default now(),
  primary key (folder_id, chat_id)
);

create index if not exists idx_cfm_folder
  on public.chat_folder_members(folder_id);

-- 3. RLS
alter table public.chat_folders      enable row level security;
alter table public.chat_folder_members enable row level security;

-- Пользователь видит и редактирует только свои папки
create policy "Users manage own folders"
  on public.chat_folders
  for all
  using  (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- Пользователь управляет только привязками в своих папках
create policy "Users manage own folder members"
  on public.chat_folder_members
  for all
  using  (folder_id in (select id from public.chat_folders where user_id = auth.uid()))
  with check (folder_id in (select id from public.chat_folders where user_id = auth.uid()));

-- 4. Получить все папки текущего пользователя с chat_ids
create or replace function public.get_my_folders()
returns table (
  id         uuid,
  user_id    uuid,
  name       text,
  icon       text,
  color      text,
  "position" int,
  chat_ids   uuid[]
)
language sql
stable
security definer
set search_path = public
as $$
  select
    f.id,
    f.user_id,
    f.name,
    f.icon,
    f.color,
    f."position",
    coalesce(array_agg(m.chat_id) filter (where m.chat_id is not null), '{}')
  from chat_folders f
  left join chat_folder_members m on m.folder_id = f.id
  where f.user_id = auth.uid()
  group by f.id
  order by f."position", f.created_at;
$$;

-- 5. Создать папку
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
begin
  select coalesce(max("position"), -1) + 1 into _next_pos
  from chat_folders where user_id = auth.uid();

  insert into chat_folders (user_id, name, icon, color, "position")
  values (auth.uid(), _name, _icon, _color, _next_pos)
  returning id into _new_id;

  return _new_id;
end;
$$;

-- 6. Обновить папку (имя, иконка, цвет, позиция)
create or replace function public.update_chat_folder(
  _folder_id uuid,
  _name  text    default null,
  _icon  text    default null,
  _color text    default null,
  _position int  default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update chat_folders set
    name       = coalesce(_name, name),
    icon       = coalesce(_icon, icon),
    color      = coalesce(_color, color),
    "position" = coalesce(_position, "position")
  where id = _folder_id and user_id = auth.uid();
end;
$$;

-- 7. Удалить папку
create or replace function public.delete_chat_folder(_folder_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from chat_folders
  where id = _folder_id and user_id = auth.uid();
end;
$$;

-- 8. Добавить чат в папку
create or replace function public.add_chat_to_folder(_folder_id uuid, _chat_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  -- проверяем, что папка принадлежит пользователю
  if not exists (select 1 from chat_folders where id = _folder_id and user_id = auth.uid()) then
    raise exception 'Folder not found';
  end if;

  insert into chat_folder_members (folder_id, chat_id)
  values (_folder_id, _chat_id)
  on conflict do nothing;
end;
$$;

-- 9. Убрать чат из папки
create or replace function public.remove_chat_from_folder(_folder_id uuid, _chat_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from chat_folder_members
  where folder_id = _folder_id and chat_id = _chat_id
    and folder_id in (select id from chat_folders where user_id = auth.uid());
end;
$$;

-- 10. Массовая установка чатов в папке (заменяет все привязки)
create or replace function public.set_folder_chats(_folder_id uuid, _chat_ids uuid[])
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (select 1 from chat_folders where id = _folder_id and user_id = auth.uid()) then
    raise exception 'Folder not found';
  end if;

  delete from chat_folder_members where folder_id = _folder_id;

  insert into chat_folder_members (folder_id, chat_id)
  select _folder_id, unnest(_chat_ids)
  on conflict do nothing;
end;
$$;

-- 11. Пересортировка папок (массовая)
create or replace function public.reorder_folders(_folder_ids uuid[])
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _i int;
begin
  for _i in 1..array_length(_folder_ids, 1) loop
    update chat_folders
    set "position" = _i - 1
    where id = _folder_ids[_i] and user_id = auth.uid();
  end loop;
end;
$$;

-- 12. Права
revoke all on function public.get_my_folders()          from anon;
revoke all on function public.create_chat_folder(text, text, text) from anon;
revoke all on function public.update_chat_folder(uuid, text, text, text, int) from anon;
revoke all on function public.delete_chat_folder(uuid)   from anon;
revoke all on function public.add_chat_to_folder(uuid, uuid)    from anon;
revoke all on function public.remove_chat_from_folder(uuid, uuid) from anon;
revoke all on function public.set_folder_chats(uuid, uuid[])    from anon;
revoke all on function public.reorder_folders(uuid[])    from anon;

grant execute on function public.get_my_folders()          to authenticated;
grant execute on function public.create_chat_folder(text, text, text) to authenticated;
grant execute on function public.update_chat_folder(uuid, text, text, text, int) to authenticated;
grant execute on function public.delete_chat_folder(uuid)   to authenticated;
grant execute on function public.add_chat_to_folder(uuid, uuid)    to authenticated;
grant execute on function public.remove_chat_from_folder(uuid, uuid) to authenticated;
grant execute on function public.set_folder_chats(uuid, uuid[])    to authenticated;
grant execute on function public.reorder_folders(uuid[])    to authenticated;
