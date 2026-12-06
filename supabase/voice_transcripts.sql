-- ═══════════════════════════════════════════════════════════════════════════
-- NOVA Messenger — «Голос в текст» (NOVA Premium)
-- Выполнить в Supabase → SQL Editor одним запросом.
--
-- Готовая расшифровка хранится один раз на голосовое сообщение: если её уже просил кто-то
-- из чата, остальные получают текст мгновенно и без повторной оплаты распознавания.
-- Читать и писать таблицу может только Edge Function «transcribe» (ключ service role):
-- так проверка «есть ли Premium» остаётся на сервере.
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.voice_transcripts (
  message_id   uuid not null references public.messages(id) on delete cascade,
  att_id       text not null,
  body         text not null,
  lang         text,
  requested_by uuid references public.profiles(id) on delete set null,
  created_at   timestamptz not null default now(),
  primary key (message_id, att_id)
);

-- для суточного лимита на человека
create index if not exists voice_transcripts_by_user_day on public.voice_transcripts (requested_by, created_at desc);

-- политик нет намеренно: приложение таблицу напрямую не видит
alter table public.voice_transcripts enable row level security;
