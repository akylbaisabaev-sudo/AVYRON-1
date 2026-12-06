-- ============================================================================
--  NOVA Messenger — звонки и настройки приватности
--  Вставьте весь файл в Supabase → SQL Editor → New query → Run
--  Запускать можно повторно, данные не пострадают.
-- ============================================================================

-- ─────────────────── 1. Настройки приватности в профиле ─────────────────────

alter table public.profiles add column if not exists show_last_seen boolean not null default true;
alter table public.profiles add column if not exists allow_calls    boolean not null default true;
alter table public.profiles add column if not exists show_avatar    boolean not null default true;

-- ─────────────────── 2. История звонков ─────────────────────────────────────

create table if not exists public.calls (
  id         uuid primary key default gen_random_uuid(),
  caller_id  uuid not null references public.profiles(id) on delete cascade,
  callee_id  uuid not null references public.profiles(id) on delete cascade,
  kind       text not null default 'audio' check (kind in ('audio','video')),
  status     text not null default 'missed' check (status in ('missed','answered','declined','cancelled','failed')),
  duration   int  not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists calls_participants_idx on public.calls (caller_id, callee_id, created_at desc);

alter table public.calls enable row level security;

drop policy if exists calls_select on public.calls;
create policy calls_select on public.calls for select to authenticated
  using (caller_id = auth.uid() or callee_id = auth.uid());

drop policy if exists calls_insert on public.calls;
create policy calls_insert on public.calls for insert to authenticated
  with check (caller_id = auth.uid() or callee_id = auth.uid());

drop policy if exists calls_update on public.calls;
create policy calls_update on public.calls for update to authenticated
  using (caller_id = auth.uid() or callee_id = auth.uid());

-- Запись о звонке создаёт тот, кто звонит; он же потом её закрывает.
create or replace function public.log_call(_callee uuid, _kind text)
returns uuid language plpgsql security definer set search_path = public as $$
declare _id uuid;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  insert into public.calls (caller_id, callee_id, kind)
  values (auth.uid(), _callee, coalesce(_kind,'audio'))
  returning id into _id;
  return _id;
end $$;

create or replace function public.close_call(_id uuid, _status text, _duration int)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.calls
  set status = coalesce(_status,'missed'), duration = greatest(coalesce(_duration,0), 0)
  where id = _id and (caller_id = auth.uid() or callee_id = auth.uid());
end $$;

-- История звонков с профилем собеседника
create or replace function public.get_my_calls()
returns jsonb language sql security definer stable set search_path = public as $$
  select coalesce(jsonb_agg(row order by created_at desc), '[]'::jsonb) from (
    select
      c.id, c.kind, c.status, c.duration, c.created_at,
      case when c.caller_id = auth.uid() then 'outgoing' else 'incoming' end as direction,
      (
        select to_jsonb(p) from public.profiles p
        where p.id = case when c.caller_id = auth.uid() then c.callee_id else c.caller_id end
      ) as other_user
    from public.calls c
    where c.caller_id = auth.uid() or c.callee_id = auth.uid()
    order by c.created_at desc
    limit 100
  ) as row;
$$;

-- ─────────────────── 3. Скрытие «был(а) недавно» ────────────────────────────
-- Если человек выключил показ времени захода, другие получают пустое значение.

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

-- ─────────────────── 4. Realtime для таблицы звонков ────────────────────────

alter table public.calls replica identity full;

do $$
begin
  begin alter publication supabase_realtime add table public.calls; exception when duplicate_object then null; end;
end $$;

-- ───────────────────────────── ГОТОВО ───────────────────────────────────────
