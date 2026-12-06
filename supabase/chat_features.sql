-- NOVA: функции сообщений (этап 2 ТЗ). Выполните целиком в Supabase → SQL Editor. Безопасно запускать повторно.
--  1) пересланные сообщения   2) закреплённые сообщения   3) «удалить у меня»   4) статус «доставлено»

-- 1. Пересланные: кто автор оригинала ({"name": "...", "user_id": "..."})
alter table public.messages add column if not exists forwarded_from jsonb;

-- 2. Закреплённые сообщения чата
create table if not exists public.chat_pins (
  chat_id    uuid not null references public.chats(id) on delete cascade,
  message_id uuid not null references public.messages(id) on delete cascade,
  pinned_by  uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (chat_id, message_id)
);
alter table public.chat_pins enable row level security;
alter table public.chat_pins replica identity full;

drop policy if exists chat_pins_select on public.chat_pins;
create policy chat_pins_select on public.chat_pins for select to authenticated
  using (public.is_chat_member(chat_id));

-- закреплять может любой участник личного чата, «Избранного» и группы; в каналах — только владелец/админ
drop policy if exists chat_pins_insert on public.chat_pins;
create policy chat_pins_insert on public.chat_pins for insert to authenticated
  with check (
    public.is_chat_member(chat_id)
    and (
      (select type from public.chats c where c.id = chat_id) <> 'channel'
      or exists (select 1 from public.chat_members m where m.chat_id = chat_pins.chat_id and m.user_id = auth.uid() and m.role in ('owner','admin'))
    )
  );
drop policy if exists chat_pins_delete on public.chat_pins;
create policy chat_pins_delete on public.chat_pins for delete to authenticated
  using (
    public.is_chat_member(chat_id)
    and (
      (select type from public.chats c where c.id = chat_id) <> 'channel'
      or exists (select 1 from public.chat_members m where m.chat_id = chat_pins.chat_id and m.user_id = auth.uid() and m.role in ('owner','admin'))
    )
  );

-- 3. «Удалить у меня»: сообщение скрывается только для одного человека
create table if not exists public.hidden_messages (
  user_id    uuid not null references public.profiles(id) on delete cascade,
  message_id uuid not null references public.messages(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, message_id)
);
alter table public.hidden_messages enable row level security;
drop policy if exists hidden_select on public.hidden_messages;
create policy hidden_select on public.hidden_messages for select to authenticated using (user_id = auth.uid());
drop policy if exists hidden_insert on public.hidden_messages;
create policy hidden_insert on public.hidden_messages for insert to authenticated with check (user_id = auth.uid());
drop policy if exists hidden_delete on public.hidden_messages;
create policy hidden_delete on public.hidden_messages for delete to authenticated using (user_id = auth.uid());

-- 4. Доставка: когда устройство получателя получило сообщения (отдельно от «прочитано»)
alter table public.chat_members add column if not exists last_delivered_at timestamptz not null default to_timestamp(0);

create or replace function public.mark_chat_delivered(_chat uuid)
returns void language sql security definer set search_path = public as $$
  update public.chat_members
     set last_delivered_at = now()
   where chat_id = _chat and user_id = auth.uid();
$$;
grant execute on function public.mark_chat_delivered(uuid) to authenticated;

-- 5. Реальное время для закрепов
do $$ begin
  begin alter publication supabase_realtime add table public.chat_pins; exception when duplicate_object then null; end;
end $$;
