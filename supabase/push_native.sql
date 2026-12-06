-- ════════════════════════════════════════════════════════════════════════════
--  NOVA — уведомления на телефоне (Android и iPhone)
--
--  Выполните этот файл целиком в Supabase → SQL Editor ПОСЛЕ push.sql.
--  Запускать можно сколько угодно раз — ничего не сломается.
--  Он добавляет в ту же таблицу устройств телефонные адреса (токены Expo)
--  и ничего не меняет в уже работающих уведомлениях браузера.
-- ════════════════════════════════════════════════════════════════════════════

-- ─────────────────── 1. Таблица устройств умеет хранить токен телефона ───────
-- web  — браузер: адрес подписки и два ключа
-- expo — телефон: один токен вида ExponentPushToken[...]; ключей у него нет

alter table public.push_subscriptions add column if not exists kind     text not null default 'web';
alter table public.push_subscriptions add column if not exists platform text;
alter table public.push_subscriptions alter column p256dh   drop not null;
alter table public.push_subscriptions alter column auth_key drop not null;

alter table public.push_subscriptions drop constraint if exists push_subscriptions_kind_chk;
alter table public.push_subscriptions add constraint push_subscriptions_kind_chk check (
  (kind = 'web'  and p256dh is not null and auth_key is not null)
  or
  (kind = 'expo' and endpoint ~ '^(Exponent|Expo)PushToken\[[^\]]+\]$')
);

-- ─────────────────── 2. Сохранить токен телефона ────────────────────────────
-- Токен принадлежит устройству, а не аккаунту: если на телефоне вошёл другой человек,
-- токен просто переходит к нему (так же сделано для браузера).

create or replace function public.save_push_token(
  _token    text,
  _platform text default null,
  _ua       text default null
)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if _token is null or _token !~ '^(Exponent|Expo)PushToken\[[^\]]+\]$' then
    raise exception 'bad token';
  end if;

  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth_key, user_agent, kind, platform)
  values (auth.uid(), _token, null, null, left(_ua, 300), 'expo', left(_platform, 20))
  on conflict (endpoint) do update
    set user_id    = excluded.user_id,
        user_agent = excluded.user_agent,
        kind       = 'expo',
        platform   = excluded.platform,
        last_used  = now();
end $$;

revoke all on function public.save_push_token(text, text, text) from public, anon;
grant execute on function public.save_push_token(text, text, text) to authenticated;

-- ───────────────────────────── ГОТОВО ───────────────────────────────────────
