-- ═══════════════════════════════════════════════════════════════════════════
-- AVYRON: Avix (внутренняя валюта) и сезоны соревнований
-- ═══════════════════════════════════════════════════════════════════════════
-- Запускать в Supabase → SQL Editor ПОСЛЕ games.sql и game_stats.sql. Файл можно запускать повторно.
--
-- Как это устроено
--   • Соревнование запускает владелец из админ-панели в приложении: двухнедельное или месячное.
--     Само ничего не начинается. Пока соревнования нет, вкладка «Сезон» показывает призы и прошлых победителей.
--     Одновременно идёт только одно соревнование. Владелец может завершить его раньше срока (призы выдадутся)
--     или отменить (призов не будет).
--   • Очки даёт каждая засчитанная партия с рейтингом (шахматы, морской бой, крестики-нолики, бильярд):
--     победа 3, ничья 1, поражение 0.
--   • Защита от накрутки. Двухнедельное: очки за первые 5 партий с одним соперником, приз тем, кто сыграл
--     не меньше 10 партий минимум с 3 разными соперниками. Месячное строже: 8 партий, 20 партий и 5 соперников.
--   • Призы выдаёт сервер сам, когда соревнование заканчивается (в первый же момент, когда кто-то откроет
--     приложение или сыграет партию). План призов записывается в сезон при запуске, поэтому правка плана ниже
--     не меняет уже идущее соревнование.
--       двухнедельное: 1 место — Premium 7 дней, 2 место — Pro 7 дней, 3 место — 300 Avix.
--       месячное:      1 место — Premium 30 дней + 1000 Avix и значок «Чемпион месяца» навсегда,
--                      2 место — Premium 14 дней + 500 Avix, 3 место — Pro 14 дней + 300 Avix,
--                      4–10 места — по 150 Avix.
--   • Avix меняются на Pro (100 Avix = 3 дня). Баланс меняют только функции ниже, из приложения напрямую нельзя.
--
-- Что можно менять руками
--   • Призы:        функция season_plan (ниже).  Длительность и пороги допуска: функция season_rules.
--   • Цены Avix:    функция avix_price (и такой же список в src/lib/avix.ts).
--   • Если вы уже запускали прежнюю версию файла, где сезоны шли сами: идущий сезон станет двухнедельным
--     и закончится в своё время, новый сам уже не начнётся.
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

-- Вид соревнования, его правила и снимок призов на момент запуска (для файлов, запущенных раньше, колонки добавятся сами)
alter table public.game_seasons
  add column if not exists kind       text not null default 'biweek',
  add column if not exists min_games  int  not null default 10,
  add column if not exists min_opps   int  not null default 3,
  add column if not exists pair_cap   int  not null default 5,
  add column if not exists plan       jsonb,
  add column if not exists started_by uuid;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'game_seasons_kind_chk') then
    alter table public.game_seasons add constraint game_seasons_kind_chk check (kind in ('biweek', 'month'));
  end if;
end $$;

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

-- ─────────────────── 4. Правила, призы и закрытие соревнования ─────────────

-- Длительность и пороги допуска по видам соревнования.
create or replace function public.season_rules(_kind text)
returns jsonb language sql immutable as $$
  select case _kind
    when 'month' then '{"days": 30, "min_games": 20, "min_opps": 5, "pair_cap": 8}'::jsonb
    else              '{"days": 14, "min_games": 10, "min_opps": 3, "pair_cap": 5}'::jsonb
  end;
$$;

-- ─── призы ───  place — место; tier и days — подписка; avix — валюта. Можно и то и другое сразу.
-- При запуске соревнования план копируется в строку сезона, так что правка здесь не трогает идущее.
create or replace function public.season_plan(_kind text)
returns jsonb language sql immutable as $$
  select case _kind
    when 'month' then
      jsonb_build_array(
        jsonb_build_object('place', 1, 'tier', 'premium', 'days', 30, 'avix', 1000),
        jsonb_build_object('place', 2, 'tier', 'premium', 'days', 14, 'avix', 500),
        jsonb_build_object('place', 3, 'tier', 'pro',     'days', 14, 'avix', 300))
      || (select jsonb_agg(jsonb_build_object('place', g, 'avix', 150)) from generate_series(4, 10) g)
    else
      jsonb_build_array(
        jsonb_build_object('place', 1, 'tier', 'premium', 'days', 7),
        jsonb_build_object('place', 2, 'tier', 'pro',     'days', 7),
        jsonb_build_object('place', 3, 'avix', 300))
  end;
$$;

create or replace function public.season_close(_id int)
returns void language plpgsql security definer set search_path = public as $$
declare
  _s    public.game_seasons;
  _plan jsonb;
  _r    record;
  _p    jsonb;
  _tier text;
  _days int;
  _avix bigint;
begin
  update public.game_seasons set status = 'closed', closed_at = now() where id = _id and status = 'active' returning * into _s;
  if not found then return; end if;
  _plan := coalesce(_s.plan, public.season_plan(_s.kind));

  -- на приз попадают те, кто выполнил условия допуска; мест столько, сколько в плане
  for _r in
    select user_id, points, place from (
      select user_id, points,
             row_number() over (order by points desc, wins desc, last_at asc) as place
        from public.season_scores
       where season_id = _id and points > 0 and games >= _s.min_games and opponents >= _s.min_opps
    ) t
    where place <= jsonb_array_length(_plan)
    order by place
  loop
    select e into _p from jsonb_array_elements(_plan) e where (e ->> 'place')::int = _r.place;
    if _p is null then continue; end if;
    _tier := nullif(_p ->> 'tier', '');
    _days := nullif(_p ->> 'days', '')::int;
    _avix := nullif(_p ->> 'avix', '')::bigint;

    insert into public.season_prizes (season_id, place, user_id, tier, days, avix, points)
    values (_id, _r.place, _r.user_id, _tier, _days, _avix, _r.points)
    on conflict do nothing;
    if not found then continue; end if;

    if _tier is not null and _days is not null then
      perform public._grant_premium(_r.user_id, _tier, _days);
    end if;
    if _avix is not null and _avix > 0 then
      perform public._avix_add(_r.user_id, _avix, 'season_prize', _id::text);
    end if;

    -- значки навсегда: победитель любого соревнования и чемпион месяца
    if _r.place = 1 then
      insert into public.game_achievements (user_id, code) values (_r.user_id, 'season_winner') on conflict do nothing;
      if _s.kind = 'month' then
        insert into public.game_achievements (user_id, code) values (_r.user_id, 'month_champion') on conflict do nothing;
      end if;
    end if;
  end loop;
end $$;

-- Возвращает номер идущего соревнования или null, если его нет. Если срок вышел, закрывает его и выдаёт призы.
-- Новое само не начинается: его запускает владелец (admin_season_start).
create or replace function public.season_roll()
returns int language plpgsql security definer set search_path = public as $$
declare
  _id int;
  _s  record;
begin
  select id into _id from public.game_seasons where status = 'active' and ends_at > now();
  if found then return _id; end if;
  if exists (select 1 from public.game_seasons where status = 'active') then
    perform pg_advisory_xact_lock(7770001);
    for _s in select id from public.game_seasons where status = 'active' and ends_at <= now() loop
      perform public.season_close(_s.id);
    end loop;
  end if;
  return null;
end $$;

-- ─────────────────── 5. Очки за партию ─────────────────────────────────────
-- Срабатывает, когда игра записала итог игрока (game_results из game_stats.sql). Ошибка здесь не мешает закончить игру.
-- Если соревнования сейчас нет, очки никуда не идут.

create or replace function public.season_on_result()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  _g     record;
  _opp   uuid;
  _sid   int;
  _cap   int;
  _cnt   int;
  _fresh boolean;
  _pts   int;
begin
  begin
    if not new.counted or new.kind not in ('tictactoe', 'battleship', 'chess', 'pool') then
      return new;
    end if;
    _sid := public.season_roll();
    if _sid is null then return new; end if;

    select host_id, guest_id into _g from public.games where id = new.game_id;
    _opp := case when _g.host_id = new.user_id then _g.guest_id else _g.host_id end;
    if _opp is null or _opp = new.user_id then return new; end if;
    select pair_cap into _cap from public.game_seasons where id = _sid;

    insert into public.season_pairs (season_id, user_id, opp_id, games)
    values (_sid, new.user_id, _opp, 1)
    on conflict (season_id, user_id, opp_id) do update set games = season_pairs.games + 1
    returning games, (xmax = 0) into _cnt, _fresh;

    -- с одним и тем же соперником очки только за первые партии соревнования (5 или 8 — см. season_rules)
    if _cnt > _cap then return new; end if;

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

-- Всё для вкладки «Сезон»: идёт ли соревнование, сроки, мои очки и место, лучшие игроки, призы, итоги прошлого.
-- Когда соревнования нет, 'active' = false, а призы обоих видов всё равно приходят в 'plans'.
create or replace function public.season_current()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  _me    uuid := auth.uid();
  _sid   int;
  _s     public.game_seasons;
  _my    public.season_scores;
  _place int;
  _top   jsonb := '[]'::jsonb;
  _last  jsonb;
  _lid   int;
  _lkind text;
begin
  if _me is null then raise exception 'Нужно войти в аккаунт'; end if;
  _sid := public.season_roll();

  if _sid is not null then
    select * into _s  from public.game_seasons where id = _sid;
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
             (x.games >= _s.min_games and x.opponents >= _s.min_opps) as eligible
        from public.season_scores x join public.profiles p on p.id = x.user_id
       where x.season_id = _sid and x.points > 0
       order by x.points desc, x.wins desc, x.last_at asc
       limit 20
    ) t;
  end if;

  -- прошлое соревнование, у которого были победители (отменённые без призов не показываем)
  select season_id into _lid from public.season_prizes order by season_id desc limit 1;
  if _lid is not null then
    select kind into _lkind from public.game_seasons where id = _lid;
    select coalesce(jsonb_agg(jsonb_build_object(
             'place', z.place, 'user_id', z.user_id, 'display_name', p.display_name, 'avatar_url', p.avatar_url,
             'points', z.points, 'tier', z.tier, 'days', z.days, 'avix', z.avix) order by z.place), '[]'::jsonb)
      into _last
      from public.season_prizes z join public.profiles p on p.id = z.user_id where z.season_id = _lid;
  end if;

  return jsonb_build_object(
    'active', _sid is not null,
    'id', _s.id, 'kind', _s.kind, 'starts_at', _s.starts_at, 'ends_at', _s.ends_at, 'now', now(),
    'rules', case when _sid is null then null else jsonb_build_object('min_games', _s.min_games, 'min_opps', _s.min_opps, 'pair_cap', _s.pair_cap) end,
    'plan', case when _sid is null then null else coalesce(_s.plan, public.season_plan(_s.kind)) end,
    'plans', jsonb_build_object('biweek', public.season_plan('biweek'), 'month', public.season_plan('month')),
    'my', jsonb_build_object(
      'points', coalesce(_my.points, 0), 'games', coalesce(_my.games, 0), 'wins', coalesce(_my.wins, 0),
      'opponents', coalesce(_my.opponents, 0), 'place', _place,
      'eligible', coalesce(_my.games >= _s.min_games and _my.opponents >= _s.min_opps, false)),
    'top', _top,
    'last', coalesce(_last, '[]'::jsonb),
    'last_id', _lid,
    'last_kind', _lkind
  );
end $$;

-- Призы, которые человек ещё не видел (для поздравления).
create or replace function public.season_prizes_unseen()
returns jsonb language sql security definer set search_path = public stable as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'season_id', z.season_id, 'place', z.place, 'tier', z.tier, 'days', z.days, 'avix', z.avix, 'points', z.points,
           'kind', s.kind) order by z.season_id desc), '[]'::jsonb)
    from public.season_prizes z join public.game_seasons s on s.id = z.season_id
   where z.user_id = auth.uid() and not z.seen;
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

-- ─────────────────── 8. Запуск соревнований (только владелец) ──────────────

-- Запустить соревнование: 'biweek' (14 дней) или 'month' (30 дней). Возвращает номер.
create or replace function public.admin_season_start(_kind text)
returns int language plpgsql security definer set search_path = public as $$
declare
  _rules jsonb;
  _id    int;
begin
  if not public.is_owner() then raise exception 'Запускать соревнования может только владелец'; end if;
  if _kind not in ('biweek', 'month') then raise exception 'Неизвестный вид соревнования'; end if;
  perform public.season_roll();
  perform pg_advisory_xact_lock(7770001);
  if exists (select 1 from public.game_seasons where status = 'active') then
    raise exception 'Соревнование уже идёт. Дождитесь конца или завершите его';
  end if;

  _rules := public.season_rules(_kind);
  begin
    insert into public.game_seasons (starts_at, ends_at, kind, min_games, min_opps, pair_cap, plan, started_by)
    values (now(), now() + make_interval(days => (_rules ->> 'days')::int), _kind,
            (_rules ->> 'min_games')::int, (_rules ->> 'min_opps')::int, (_rules ->> 'pair_cap')::int,
            public.season_plan(_kind), auth.uid())
    returning id into _id;
  exception when unique_violation then
    raise exception 'Соревнование уже идёт';
  end;
  return _id;
end $$;

-- Завершить идущее соревнование сейчас. _award = true: подвести итоги и выдать призы; false: отменить без призов.
-- Возвращает, сколько призов выдано.
create or replace function public.admin_season_finish(_award boolean default true)
returns int language plpgsql security definer set search_path = public as $$
declare
  _id int;
begin
  if not public.is_owner() then raise exception 'Завершать соревнования может только владелец'; end if;
  perform pg_advisory_xact_lock(7770001);
  select id into _id from public.game_seasons where status = 'active';
  if not found then raise exception 'Сейчас соревнования нет'; end if;

  update public.game_seasons set ends_at = least(ends_at, now()) where id = _id;
  if _award then
    perform public.season_close(_id);
  else
    update public.game_seasons set status = 'closed', closed_at = now() where id = _id;
  end if;
  return (select count(*) from public.season_prizes where season_id = _id);
end $$;

-- Для панели владельца: что идёт сейчас (с числом участников) и пять последних соревнований.
create or replace function public.admin_season_overview()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  _s      public.game_seasons;
  _sid    int;
  _active jsonb;
  _hist   jsonb;
begin
  if not public.is_owner() then raise exception 'Недостаточно прав'; end if;
  _sid := public.season_roll();
  if _sid is not null then
    select * into _s from public.game_seasons where id = _sid;
    select jsonb_build_object(
             'id', _s.id, 'kind', _s.kind, 'starts_at', _s.starts_at, 'ends_at', _s.ends_at, 'now', now(),
             'players',  count(*) filter (where x.points > 0),
             'eligible', count(*) filter (where x.points > 0 and x.games >= _s.min_games and x.opponents >= _s.min_opps))
      into _active
      from public.season_scores x where x.season_id = _sid;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', h.id, 'kind', h.kind, 'starts_at', h.starts_at, 'closed_at', h.closed_at,
           'winners', (select count(*) from public.season_prizes z where z.season_id = h.id)) order by h.id desc), '[]'::jsonb)
    into _hist
    from (select * from public.game_seasons where status = 'closed' order by id desc limit 5) h;

  return jsonb_build_object(
    'active', _active,
    'plans', jsonb_build_object('biweek', public.season_plan('biweek'), 'month', public.season_plan('month')),
    'rules', jsonb_build_object('biweek', public.season_rules('biweek'), 'month', public.season_rules('month')),
    'history', _hist);
end $$;

-- ─────────────────── 9. Права на вызов ─────────────────────────────────────

revoke all on function public.season_rules(text)        from public, anon, authenticated;
revoke all on function public.season_plan(text)         from public, anon, authenticated;
revoke all on function public.season_close(int)         from public, anon, authenticated;
revoke all on function public.season_roll()             from public, anon, authenticated;
revoke all on function public.season_on_result()        from public, anon, authenticated;
revoke all on function public.season_current()          from public, anon;
revoke all on function public.season_prizes_unseen()    from public, anon;
revoke all on function public.season_prizes_seen()      from public, anon;
revoke all on function public.avix_balance()            from public, anon;
revoke all on function public.avix_buy_pro(int)         from public, anon;
revoke all on function public.admin_avix_grant(uuid, bigint) from public, anon;
revoke all on function public.admin_season_start(text)  from public, anon;
revoke all on function public.admin_season_finish(boolean) from public, anon;
revoke all on function public.admin_season_overview()   from public, anon;
grant execute on function public.season_current()       to authenticated;
grant execute on function public.season_prizes_unseen() to authenticated;
grant execute on function public.season_prizes_seen()   to authenticated;
grant execute on function public.avix_balance()         to authenticated;
grant execute on function public.avix_buy_pro(int)      to authenticated;
grant execute on function public.admin_avix_grant(uuid, bigint) to authenticated;
grant execute on function public.admin_season_start(text)  to authenticated;
grant execute on function public.admin_season_finish(boolean) to authenticated;
grant execute on function public.admin_season_overview()   to authenticated;
