-- ═══════════════════════════════════════════════════════════════════════════
-- NOVA Messenger — «Сводка чата» (NOVA Premium)
-- Выполнить в Supabase → SQL Editor одним запросом.
--
-- Готовая сводка хранится для того, кто её просил: если в чате ничего нового не появилось,
-- повторный запрос отдаёт сохранённый текст без обращения к ИИ. Строки нужны и для суточного лимита.
-- Читать и писать таблицу может только Edge Function (ключ service role).
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.chat_summaries (
  id              uuid primary key default gen_random_uuid(),
  chat_id         uuid not null references public.chats(id) on delete cascade,
  requested_by    uuid not null references public.profiles(id) on delete cascade,
  last_message_id uuid,
  lang            text not null,
  msg_count       int not null default 0,
  body            text not null,
  created_at      timestamptz not null default now()
);

create index if not exists chat_summaries_lookup on public.chat_summaries (requested_by, chat_id, created_at desc);

-- политик нет намеренно: приложение таблицу напрямую не видит
alter table public.chat_summaries enable row level security;
