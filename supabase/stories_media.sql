-- ════════════════════════════════════════════════════════════════════════════
--  NOVA — истории с фото и видео
--
--  Выполните этот файл в Supabase → SQL Editor один раз.
--  Запускать можно повторно — ничего не сломается.
-- ════════════════════════════════════════════════════════════════════════════

alter table public.stories add column if not exists media_url  text;
alter table public.stories add column if not exists media_type text check (media_type in ('image', 'video'));
alter table public.stories add column if not exists duration   integer;   -- секунды (для видео)

-- ───────────────────────────── ГОТОВО ───────────────────────────────────────
