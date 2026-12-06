-- ════════════════════════════════════════════════════════════════════════════
--  NOVA — уведомления (push)
--
--  Выполните этот файл целиком в Supabase → SQL Editor.
--  Запускать можно сколько угодно раз — ничего не сломается.
-- ════════════════════════════════════════════════════════════════════════════

-- ─────────────────── 1. Настройки уведомлений у человека ────────────────────

alter table public.profiles add column if not exists push_messages boolean not null default true;
alter table public.profiles add column if not exists push_calls    boolean not null default true;
alter table public.profiles add column if not exists push_preview  boolean not null default true;

-- ─────────────────── 2. Куда отправлять уведомления ─────────────────────────
-- Одна строка — одно устройство (браузер). У человека их может быть несколько.

create table if not exists public.push_subscriptions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users(id) on delete cascade,
  endpoint   text not null unique,
  p256dh     text not null,
  auth_key   text not null,
  user_agent text,
  created_at timestamptz not null default now(),
  last_used  timestamptz not null default now()
);

create index if not exists push_subscriptions_user_idx on public.push_subscriptions (user_id);

alter table public.push_subscriptions enable row level security;

-- Свои подписки человек видит и может удалить. Чужие — нет.
drop policy if exists push_select_own on public.push_subscriptions;
create policy push_select_own on public.push_subscriptions
  for select to authenticated using (user_id = auth.uid());

drop policy if exists push_delete_own on public.push_subscriptions;
create policy push_delete_own on public.push_subscriptions
  for delete to authenticated using (user_id = auth.uid());

-- ─────────────────── 3. Сохранить и удалить подписку ────────────────────────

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

  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth_key, user_agent)
  values (auth.uid(), _endpoint, _p256dh, _auth, _ua)
  on conflict (endpoint) do update
    set user_id    = excluded.user_id,
        p256dh     = excluded.p256dh,
        auth_key   = excluded.auth_key,
        user_agent = excluded.user_agent,
        last_used  = now();
end $$;

create or replace function public.delete_push_subscription(_endpoint text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  delete from public.push_subscriptions where endpoint = _endpoint and user_id = auth.uid();
end $$;

-- ─────────────────── 4. Кому слать уведомление о сообщении ──────────────────
-- Список получателей (push_recipients) здесь НЕ задаётся: актуальная версия с «без звука» и блокировками
-- лежит в security_fixes.sql и store_compliance.sql. Если задать её и здесь, повторный запуск этого файла
-- вернул бы старую версию и уведомления стали бы приходить из заглушённых чатов и от заблокированных.

-- ─────────────────── 5. Уборка мёртвых подписок ─────────────────────────────
-- Браузер иногда отзывает подписку. Функция отправки сама зовёт это.

create or replace function public.drop_dead_subscription(_endpoint text)
returns void language sql security definer set search_path = public as $$
  delete from public.push_subscriptions where endpoint = _endpoint;
$$;

revoke execute on function public.drop_dead_subscription(text) from anon, authenticated;

-- ───────────────────────────── ГОТОВО ───────────────────────────────────────
