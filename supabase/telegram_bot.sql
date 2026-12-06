-- ════════════════════════════════════════════════════════════════════════════
--  NOVA — коды входа через Telegram-бота
--
--  Выполните этот файл в Supabase → SQL Editor один раз (повторный запуск безопасен).
--  Таблицы закрыты от приложения: читать и писать в них может только функция
--  telegram-sms (она работает с ключом service_role).
-- ════════════════════════════════════════════════════════════════════════════

-- Какой номер к какому чату с ботом привязан (только цифры номера, без «+»)
create table if not exists public.telegram_links (
  phone      text primary key,
  chat_id    bigint not null,
  tg_user_id bigint,
  created_at timestamptz not null default now()
);

-- Код, который ждёт, пока человек впервые откроет бота и поделится номером
create table if not exists public.telegram_pending (
  phone      text primary key,
  otp        text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

alter table public.telegram_links   enable row level security;
alter table public.telegram_pending enable row level security;

-- Политик нет специально: из приложения к этим таблицам доступа нет.
revoke all on public.telegram_links, public.telegram_pending from anon, authenticated;

-- ───────────────────────────── ГОТОВО ───────────────────────────────────────
