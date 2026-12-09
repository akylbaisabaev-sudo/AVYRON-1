-- ════════════════════════════════════════════════════════════════════════════
--  AVYRON — Avix (внутренняя валюта) и помощники для выдачи призов
--
--  Выполните этот файл в Supabase → SQL Editor ПОСЛЕ game_stats.sql и ДО tournaments.sql.
--  Запускать можно сколько угодно раз — ничего не сломается.
--  (Раньше этот файл назывался seasons.sql и содержал ещё систему очков за сезон: её заменил турнир
--   из tournaments.sql, а Avix остались здесь без изменений.)
--
--  Как это устроено
--   • Avix дают за призовые места в турнирах, а меняют на Pro: 100 Avix = 3 дня Pro.
--   • Баланс меняют только функции в этом файле. Из приложения напрямую записать в кошелёк нельзя.
--   • Цены пакетов Pro: функция avix_price ниже (и такой же список в src/lib/avix.ts).
--   • Подарить Avix может владелец или админ: select public.admin_avix_grant('<id человека>', 500);
-- ════════════════════════════════════════════════════════════════════════════

-- ─────────────────── 1. Avix: кошелёк и журнал ─────────────────────────────

create table if not exists public.avix_wallets (
  user_id    uuid primary key references public.profiles(id) on delete cascade,
  balance    bigint not null default 0 check (balance >= 0),
  updated_at timestamptz not null default now()
);

create table if not exists public.avix_ledger (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  delta      bigint not null,
  reason     text not null,          -- tourney_prize | buy_pro | admin
  ref        text,                   -- для призов: номер турнира, чтобы не выдать дважды
  created_at timestamptz not null default now()
);
create unique index if not exists avix_ledger_once on public.avix_ledger (user_id, reason, ref) where ref is not null;
create index if not exists avix_ledger_user on public.avix_ledger (user_id, created_at desc);

alter table public.avix_wallets enable row level security;
alter table public.avix_ledger  enable row level security;

drop policy if exists avix_wallets_own on public.avix_wallets;
create policy avix_wallets_own on public.avix_wallets for select to authenticated using (user_id = auth.uid());
drop policy if exists avix_ledger_own on public.avix_ledger;
create policy avix_ledger_own on public.avix_ledger for select to authenticated using (user_id = auth.uid());

-- Писать в эти таблицы напрямую нельзя никому: только функции ниже. Читать человек может только свои строки (политики выше).
revoke all on public.avix_wallets, public.avix_ledger from anon, authenticated;
grant select on public.avix_wallets, public.avix_ledger to authenticated;

-- ─────────────────── 2. Внутренние помощники ───────────────────────────────

-- Продлевает подписку. Premium выше Pro: если человек уже на Premium, он на нём и остаётся.
create or replace function public._grant_premium(_user uuid, _tier text, _days int)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform set_config('nova.admin_action', 'on', true);
  update public.profiles
     set premium_tier = case
           when _tier = 'premium' or (premium_until > now() and premium_tier = 'premium') then 'premium'
           else 'pro' end,
         premium_until = greatest(coalesce(premium_until, now()), now()) + make_interval(days => _days)
   where id = _user;
  perform set_config('nova.admin_action', 'off', true);
end $$;

-- Добавляет (или списывает) Avix и пишет в журнал. Если пара (человек, причина, ref) уже есть — ничего не делает.
create or replace function public._avix_add(_user uuid, _amount bigint, _reason text, _ref text)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  insert into public.avix_wallets (user_id) values (_user) on conflict do nothing;
  begin
    insert into public.avix_ledger (user_id, delta, reason, ref) values (_user, _amount, _reason, _ref);
  exception when unique_violation then
    return false;
  end;
  update public.avix_wallets set balance = balance + _amount, updated_at = now() where user_id = _user;
  return true;
end $$;

revoke all on function public._grant_premium(uuid, text, int) from public, anon, authenticated;
revoke all on function public._avix_add(uuid, bigint, text, text) from public, anon, authenticated;

-- ─────────────────── 3. Avix: баланс и обмен ───────────────────────────────

create or replace function public.avix_balance()
returns bigint language plpgsql security definer set search_path = public as $$
declare _b bigint;
begin
  if auth.uid() is null then raise exception 'Нужно войти в аккаунт'; end if;
  insert into public.avix_wallets (user_id) values (auth.uid()) on conflict do nothing;
  select balance into _b from public.avix_wallets where user_id = auth.uid();
  return coalesce(_b, 0);
end $$;

-- Цена пакета Pro в Avix. Список должен совпадать с src/lib/avix.ts (там он только показывается, проверяет сервер).
create or replace function public.avix_price(_days int)
returns int language sql immutable as $$
  select case _days when 3 then 100 when 7 then 220 when 30 then 800 when 90 then 2200 when 365 then 8000 end;
$$;

create or replace function public.avix_buy_pro(_days int)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  _me    uuid := auth.uid();
  _price int := public.avix_price(_days);
  _bal   bigint;
  _until timestamptz;
begin
  if _me is null then raise exception 'Нужно войти в аккаунт'; end if;
  if _price is null then raise exception 'Такого пакета нет' using errcode = 'P0001'; end if;

  insert into public.avix_wallets (user_id) values (_me) on conflict do nothing;
  select balance into _bal from public.avix_wallets where user_id = _me for update;
  if _bal < _price then raise exception 'Не хватает Avix: нужно %, у вас %', _price, _bal using errcode = 'P0001'; end if;

  update public.avix_wallets set balance = balance - _price, updated_at = now() where user_id = _me;
  insert into public.avix_ledger (user_id, delta, reason, ref) values (_me, -_price, 'buy_pro', null);
  perform public._grant_premium(_me, 'pro', _days);

  select premium_until into _until from public.profiles where id = _me;
  return jsonb_build_object('balance', _bal - _price, 'premium_until', _until, 'days', _days, 'price', _price);
end $$;

-- Для команды: подарить Avix. Только владелец и админы.
create or replace function public.admin_avix_grant(_user uuid, _amount bigint)
returns bigint language plpgsql security definer set search_path = public as $$
declare _b bigint;
begin
  if not public.is_staff() then raise exception 'Недостаточно прав'; end if;
  if _amount = 0 then raise exception 'Укажите сумму'; end if;
  perform public._avix_add(_user, _amount, 'admin', null);
  select balance into _b from public.avix_wallets where user_id = _user;
  return _b;
end $$;

-- ─────────────────── 4. Права на вызов ─────────────────────────────────────

revoke all on function public.avix_balance()            from public, anon;
revoke all on function public.avix_buy_pro(int)         from public, anon;
revoke all on function public.admin_avix_grant(uuid, bigint) from public, anon;
grant execute on function public.avix_balance()         to authenticated;
grant execute on function public.avix_buy_pro(int)      to authenticated;
grant execute on function public.admin_avix_grant(uuid, bigint) to authenticated;
