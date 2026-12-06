-- ═══════════════════════════════════════════════════════════════════════════
-- NOVA Messenger — «Перевод сообщений» (NOVA Premium)
-- Выполнить в Supabase → SQL Editor одним запросом.
--
-- Готовый перевод хранится один раз на пару «сообщение + язык»: если его уже просил кто-то из чата,
-- остальные получают текст мгновенно и без повторного обращения к ИИ. Если автор изменил сообщение,
-- перевод считается устаревшим (хеш исходного текста не совпал) и делается заново.
-- Читать и писать таблицу может только Edge Function (ключ service role): проверка Premium остаётся на сервере.
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.message_translations (
  message_id   uuid not null references public.messages(id) on delete cascade,
  lang         text not null,
  body         text not null,
  src_hash     text not null,
  requested_by uuid references public.profiles(id) on delete set null,
  created_at   timestamptz not null default now(),
  primary key (message_id, lang)
);

-- для суточного лимита на человека
create index if not exists message_translations_by_user_day on public.message_translations (requested_by, created_at desc);

-- политик нет намеренно: приложение таблицу напрямую не видит
alter table public.message_translations enable row level security;
