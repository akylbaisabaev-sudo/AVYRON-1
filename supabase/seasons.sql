-- ═══════════════════════════════════════════════════════════════════════════
-- AVYRON: Avix (внутренняя валюта) и сезоны соревнований
-- ═══════════════════════════════════════════════════════════════════════════
-- Запускать в Supabase → SQL Editor ПОСЛЕ games.sql и game_stats.sql. Файл можно запускать повторно.
--
-- Как это устроено
--   • Сезон длится 14 дней и общий для всех. Первый сезон начинается, когда его впервые откроют
--     в приложении; следующий начинается ровно в момент окончания предыдущего.
--   • Очки даёт каждая засчитанная партия с рейтингом (шахматы, морской бой, крестики-нолики, бильярд):
--     победа 3, ничья 1, поражение 0.
--   • Защита от накрутки: очки идут только за первые 5 партий с одним и тем же соперником за сезон,
--     а на приз можно претендовать, сыграв не меньше 10 партий минимум с 3 разными соперниками.
--   • Призы выдаёт сервер сам при закрытии сезона: 1 место — Premium на 7 дней,
--     2 место — Pro на 7 дней, 3 место — 300 Avix.
--   • Avix меняются на Pro (100 Avix = 3 дня). Баланс меняют только функции ниже, из приложения напрямую нельзя.
--
-- Что можно менять руками
--   • Призы:        функция season_close (ниже, блок «призы»).
--   • Цены Avix:    функция avix_price (и такой же список в src/lib/avix.ts).
--   • Длительность: «interval '14 days'» в функции season_roll.
--   • Сдвинуть начало первого сезона на день запуска:
--       update public.game_seasons set starts_at = now(), ends_at = now() + interval '14 days' where status = 'active';
-- ═══════════════════════════════════════════════════════════════════════════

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
  reason     text not null,          -- season_prize | buy_pro | admin
  ref        text,                   -- для призов: номер сезона, чтобы не выдать дважды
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

-- ─────────────────── 2. Сезоны ─────────────────────────────────────────────

create table if not exists public.game_seasons (
  id        int generated always as identity primary key,
  starts_at timestamptz not null,
  ends_at   timestamptz not null,
  status    text not null default 'active' check (status in ('active', 'closed')),
  closed_at timestamptz
);
create unique index if not exists game_seasons_one_active on public.game_seasons (status) where status = 'active';

create table if not exists public.season_scores (
  season_id int  not null references public.game_seasons(id) on delete cascade,
  user_id   uuid not null references public.profiles(id) on delete cascade,
  points    int  not null default 0,
  games     int  not null default 0,
  wins      int  not null default 0,
  draws     int  not null default 0,
  losses    int  not null default 0,
  opponents int  not null default 0,
  last_at   timestamptz not null default now(),
  primary key (season_id, user_id)
);
create index if not exists season_scores_rank on public.season_scores (season_id, points desc, wins desc);

-- сколько партий игрок сыграл с каждым соперником за сезон (для защиты от накрутки)
create table if not exists public.season_pairs (
  season_id int  not null references public.game_seasons(id) on delete cascade,
  user_id   uuid not null references public.profiles(id) on delete cascade,
  opp_id    uuid not null,
  games     int  not null default 0,
  primary key (season_id, user_id, opp_id)
);

create table if not exists public.season_prizes (
  season_id  int      not null references public.game_seasons(id) on delete cascade,
  place      smallint not null,
  user_id    uuid     not null references public.profiles(id) on delete cascade,
  tier       text,                -- premium | pro | null
  days       int,
  avix       bigint,
  points     int      not null default 0,
  seen       boolean  not null default false,
  created_at timestamptz not null default now(),
  primary key (season_id, place)
);

alter table public.game_seasons  enable row level security;
alter table public.season_scores enable row level security;
alter table public.season_pairs  enable row level security;
alter table public.season_prizes enable row level security;

drop policy if exists game_seasons_read on public.game_seasons;
create policy game_seasons_read on public.game_seasons for select to authenticated using (true);
drop policy if exists season_scores_read on public.season_scores;
create policy season_scores_read on public.season_scores for select to authenticated using (true);
drop policy if exists season_prizes_read on public.season_prizes;
create policy season_prizes_read on public.season_prizes for select to authenticated using (true);
-- season_pairs: только через функции

revoke all on public.game_seasons, public.season_scores, public.season_pairs, public.season_prizes from anon, authenticated;
grant select on public.game_seasons, public.season_scores, public.season_prizes to authenticated;

-- ─────────────────── 3. Внутренние помощники ───────────────────────────────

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

-- ─────────────────── 4. Закрытие сезона и выдача призов ────────────────────

create or replace function public.season_close(_id int)
returns void language plpgsql security definer set search_path = public as $$
declare
  _r record;
begin
  update public.game_seasons set status = 'closed', closed_at = now() where id = _id and status = 'active';
  if not found then return; end if;

  -- на приз попадают те, кто сыграл не меньше 10 партий минимум с 3 разными соперниками
  for _r in
    select user_id, points, place from (
      select user_id, points,
             row_number() over (order by points desc, wins desc, last_at asc) as place
        from public.season_scores
       where season_id = _id and points > 0 and games >= 10 and opponents >= 3
    ) t
    where place <= 3
    order by place
  loop
    -- ─── призы ───
    if _r.place = 1 then
      insert into public.season_prizes (season_id, place, user_id, tier, days, points) values (_id, 1, _r.user_id, 'premium', 7, _r.points) on conflict do nothing;
      perform public._grant_premium(_r.user_id, 'premium', 7);
    elsif _r.place = 2 then
      insert into public.season_prizes (season_id, place, user_id, tier, days, points) values (_id, 2, _r.user_id, 'pro', 7, _r.points) on conflict do nothing;
      perform public._grant_premium(_r.user_id, 'pro', 7);
    else
      insert into public.season_prizes (season_id, place, user_id, avix, points) values (_id, 3, _r.user_id, 300, _r.points) on conflict do nothing;
      perform public._avix_add(_r.user_id, 300, 'season_prize', _id::text);
    end if;
  end loop;
end $$;

-- Возвращает номер действующего сезона. Если прежний закончился — закрывает его (с призами) и начинает следующий.
create or replace function public.season_roll()
returns int language plpgsql security definer set search_path = public as $$
declare
  _s public.game_seasons;
  _guard int := 0;
  _id int;
begin
  -- быстрый путь: сезон идёт, ничего блокировать не нужно
  select id into _id from public.game_seasons where status = 'active' and ends_at > now();
  if found then return _id; end if;

  perform pg_advisory_xact_lock(7770001);
  loop
    select * into _s from public.game_seasons where status = 'active';
    if not found then
      insert into public.game_seasons (starts_at, ends_at) values (now(), now() + interval '14 days') returning * into _s;
      exit;
    end if;
    exit when _s.ends_at > now();
    perform public.season_close(_s.id);
    insert into public.game_seasons (starts_at, ends_at) values (_s.ends_at, _s.ends_at + interval '14 days');
    _guard := _guard + 1;
    exit when _guard >= 30;
  end loop;

  select id into _id from public.game_seasons where status = 'active';
  return _id;
end $$;

-- ─────────────────── 5. Очки за партию ─────────────────────────────────────
-- Срабатывает, когда игра записала итог игрока (game_results из game_stats.sql). Ошибка здесь не мешает закончить игру.

create or replace function public.season_on_result()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  _g     record;
  _opp   uuid;
  _sid   int;
  _cnt   int;
  _fresh boolean;
  _pts   int;
begin
  begin
    if not new.counted or new.kind not in ('tictactoe', 'battleship', 'chess', 'pool') then
      return new;
    end if;
    select host_id, guest_id into _g from public.games where id = new.game_id;
    _opp := case when _g.host_id = new.user_id then _g.guest_id else _g.host_id end;
    if _opp is null or _opp = new.user_id then return new; end if;

    _sid := public.season_roll();

    insert into public.season_pairs (season_id, user_id, opp_id, games)
    values (_sid, new.user_id, _opp, 1)
    on conflict (season_id, user_id, opp_id) do update set games = season_pairs.games + 1
    returning games, (xmax = 0) into _cnt, _fresh;

    -- с одним и тем же соперником очки только за первые 5 партий сезона
    if _cnt > 5 then return new; end if;

    _pts := case new.outcome when 'win' then 3 when 'draw' then 1 else 0 end;

    insert into public.season_scores (season_id, user_id, points, games, wins, draws, losses, opponents, last_at)
    values (_sid, new.user_id, _pts, 1,
            (new.outcome = 'win')::int, (new.outcome = 'draw')::int, (new.outcome = 'loss')::int,
            case when _fresh then 1 else 0 end, now())
    on conflict (season_id, user_id) do update set
      points    = season_scores.points + _pts,
      games     = season_scores.games + 1,
      wins      = season_scores.wins   + (new.outcome = 'win')::int,
      draws     = season_scores.draws  + (new.outcome = 'draw')::int,
      losses    = season_scores.losses + (new.outcome = 'loss')::int,
      opponents = season_scores.opponents + case when _fresh then 1 else 0 end,
      last_at   = case when _pts > 0 then now() else season_scores.last_at end;
  exception when others then
    raise warning 'season_on_result: %', sqlerrm;
  end;
  return new;
end $$;

drop trigger if exists season_on_result_trg on public.game_results;
create trigger season_on_result_trg
  after insert on public.game_results
  for each row execute function public.season_on_result();

-- ─────────────────── 6. Что видит приложение ───────────────────────────────

-- Всё для вкладки «Сезон»: сроки, мои очки и место, лучшие игроки, итоги прошлого сезона.
create or replace function public.season_current()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  _me   uuid := auth.uid();
  _sid  int;
  _s    public.game_seasons;
  _my   public.season_scores;
  _place int;
  _top  jsonb;
  _last jsonb;
  _lid  int;
begin
  if _me is null then raise exception 'Нужно войти в аккаунт'; end if;
  _sid := public.season_roll();
  select * into _s from public.game_seasons where id = _sid;
  select * into _my from public.season_scores where season_id = _sid and user_id = _me;

  if _my.user_id is not null and _my.points > 0 then
    select count(*) + 1 into _place from public.season_scores x
     where x.season_id = _sid and x.points > 0
       and (x.points > _my.points
         or (x.points = _my.points and x.wins > _my.wins)
         or (x.points = _my.points and x.wins = _my.wins and x.last_at < _my.last_at));
  end if;

  select coalesce(jsonb_agg(t order by t.place), '[]'::jsonb) into _top from (
    select row_number() over (order by x.points desc, x.wins desc, x.last_at asc) as place,
           x.user_id, p.display_name, p.username, p.avatar_url, x.points, x.wins, x.games,
           (x.games >= 10 and x.opponents >= 3) as eligible
      from public.season_scores x join public.profiles p on p.id = x.user_id
     where x.season_id = _sid and x.points > 0
     order by x.points desc, x.wins desc, x.last_at asc
     limit 20
  ) t;

  select id into _lid from public.game_seasons where status = 'closed' order by id desc limit 1;
  if _lid is not null then
    select coalesce(jsonb_agg(jsonb_build_object(
             'place', z.place, 'user_id', z.user_id, 'display_name', p.display_name, 'avatar_url', p.avatar_url,
             'points', z.points, 'tier', z.tier, 'days', z.days, 'avix', z.avix) order by z.place), '[]'::jsonb)
      into _last
      from public.season_prizes z join public.profiles p on p.id = z.user_id where z.season_id = _lid;
  end if;

  return jsonb_build_object(
    'id', _s.id, 'starts_at', _s.starts_at, 'ends_at', _s.ends_at, 'now', now(),
    'my', jsonb_build_object(
      'points', coalesce(_my.points, 0), 'games', coalesce(_my.games, 0), 'wins', coalesce(_my.wins, 0),
      'opponents', coalesce(_my.opponents, 0), 'place', _place,
      'eligible', coalesce(_my.games >= 10 and _my.opponents >= 3, false)),
    'top', _top,
    'last', coalesce(_last, '[]'::jsonb),
    'last_id', _lid
  );
end $$;

-- Призы, которые человек ещё не видел (для поздравления).
create or replace function public.season_prizes_unseen()
returns jsonb language sql security definer set search_path = public stable as $$
  select coalesce(jsonb_agg(jsonb_build_object('season_id', season_id, 'place', place, 'tier', tier, 'days', days, 'avix', avix, 'points', points) order by season_id desc), '[]'::jsonb)
    from public.season_prizes where user_id = auth.uid() and not seen;
$$;

create or replace function public.season_prizes_seen()
returns void language sql security definer set search_path = public as $$
  update public.season_prizes set seen = true where user_id = auth.uid() and not seen;
$$;

-- ─────────────────── 7. Avix: баланс и обмен ───────────────────────────────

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

-- ─────────────────── 8. Права на вызов ─────────────────────────────────────

revoke all on function public.season_close(int)         from public, anon, authenticated;
revoke all on function public.season_roll()             from public, anon, authenticated;
revoke all on function public.season_on_result()        from public, anon, authenticated;
revoke all on function public.season_current()          from public, anon;
revoke all on function public.season_prizes_unseen()    from public, anon;
revoke all on function public.season_prizes_seen()      from public, anon;
revoke all on function public.avix_balance()            from public, anon;
revoke all on function public.avix_buy_pro(int)         from public, anon;
revoke all on function public.admin_avix_grant(uuid, bigint) from public, anon;
grant execute on function public.season_current()       to authenticated;
grant execute on function public.season_prizes_unseen() to authenticated;
grant execute on function public.season_prizes_seen()   to authenticated;
grant execute on function public.avix_balance()         to authenticated;
grant execute on function public.avix_buy_pro(int)      to authenticated;
grant execute on function public.admin_avix_grant(uuid, bigint) to authenticated;
