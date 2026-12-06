-- ════════════════════════════════════════════════════════════════════════════
--  NOVA — личные контакты и свои имена для знакомых
--  Выполните целиком в Supabase → SQL Editor → Run. Можно запускать повторно.
--
--  • В «Контактах» показываются люди, с которыми есть переписка, и те, кого добавили вручную.
--  • Таблица contacts хранит только ручные добавления и свои имена; другие её не видят.
--  • custom_name — имя, которое человек сам дал знакомому (видно только ему).
--  • Поиск людей больше не отдаёт всех подряд: нужно ввести минимум 2 символа.
-- ════════════════════════════════════════════════════════════════════════════

create table if not exists public.contacts (
  owner_id    uuid not null references public.profiles(id) on delete cascade,
  contact_id  uuid not null references public.profiles(id) on delete cascade,
  custom_name text,
  created_at  timestamptz not null default now(),
  primary key (owner_id, contact_id),
  constraint contacts_not_self check (owner_id <> contact_id),
  constraint contacts_name_len check (custom_name is null or char_length(custom_name) <= 60)
);

alter table public.contacts enable row level security;

drop policy if exists contacts_select on public.contacts;
drop policy if exists contacts_insert on public.contacts;
drop policy if exists contacts_update on public.contacts;
drop policy if exists contacts_delete on public.contacts;

create policy contacts_select on public.contacts for select to authenticated using (owner_id = auth.uid());
create policy contacts_insert on public.contacts for insert to authenticated with check (owner_id = auth.uid());
create policy contacts_update on public.contacts for update to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy contacts_delete on public.contacts for delete to authenticated using (owner_id = auth.uid());

revoke all on public.contacts from anon;
grant select, insert, update, delete on public.contacts to authenticated;

-- Поиск людей по @username или имени. Пустой и слишком короткий запрос ничего не возвращает,
-- чтобы нельзя было просто выгрузить список всех пользователей.
-- Люди, которые вошли по номеру, но ещё не указали имя, в поиске не видны.
create or replace function public.search_users(_q text)
returns setof public.profiles language sql security definer stable set search_path = public as $$
  select * from public.profiles
  where id <> auth.uid()
    and char_length(btrim(_q)) >= 2
    and coalesce(setup_done, true)
    and (username ilike '%' || btrim(_q) || '%' or display_name ilike '%' || btrim(_q) || '%')
  order by display_name
  limit 50;
$$;
