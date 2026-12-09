-- ════════════════════════════════════════════════════════════════════════════
--  AVYRON — соревнования-турниры (олимпийская система)
--
--  Выполните этот файл в Supabase → SQL Editor ПОСЛЕ games.sql, game_stats.sql и avix.sql.
--  Запускать можно сколько угодно раз — ничего не сломается.
--  Старая система очков за сезон (seasons.sql) здесь удаляется: турнир её заменяет. Avix остаются.
--
--  Как это работает
--   1. Владелец запускает соревнование в админке («Соревнования»): двухнедельное или месячное.
--   2. Пять дней идёт запись. Каждый игрок нажимает «Участвовать» и выбирает ОДНУ игру:
--      шахматы, морской бой, крестики-нолики или бильярд.
--   3. Когда запись закончилась, смотрим, где набралось минимум 6 человек. Игры, где людей меньше,
--      отменяются. Их участникам даётся сутки, чтобы выбрать другую игру из тех, что состоятся.
--      (Если отменённых игр нет, турнир стартует сразу.) Кто не выбрал — не участвует.
--   4. Для каждой игры строится своя сетка на вылет. Сильнейшие по рейтингу получают «проход» в
--      следующий раунд, если людей не ровно степень двойки. Каждый матч — настоящая партия в личном
--      чате двух соперников. На партию отводится 48 часов (в месячном — 96).
--   5. Ничья — переигровка с обменом сторонами; вторая ничья подряд — решает жребий.
--      Не пришёл вовремя — проигрыш тому, чей сейчас ход (в морском бое — кто не расставил корабли).
--   6. Финал выигран — приз выдаётся сразу. 1 место, 2 место, 3–4 место (проигравшие в полуфинале)
--      и 5–8 место (проигравшие в четвертьфинале). Призы: функция tourney_plan ниже.
--
--  Время идёт «лениво»: сроки проверяются, когда кто-нибудь открывает вкладку соревнования
--  (и при каждом завершении партии). Если хотите, чтобы это происходило строго по часам,
--  включите расширение pg_cron и выполните один раз:
--     select cron.schedule('avyron-tourney', '*/10 * * * *', 'select public.tourney_tick()');
-- ════════════════════════════════════════════════════════════════════════════

-- ─────────────────── 0. Убираем старую систему очков ───────────────────────

do $$
declare r record;
begin
  for r in
    select p.oid::regprocedure as sig
      from pg_proc p
     where p.pronamespace = 'public'::regnamespace
       and p.proname in ('season_rules', 'season_plan', 'season_close', 'season_roll', 'season_on_result',
                         'season_current', 'season_prizes_unseen', 'season_prizes_seen',
                         'admin_season_start', 'admin_season_finish', 'admin_season_overview')
  loop
    execute 'drop function if exists ' || r.sig || ' cascade';
  end loop;
end $$;
drop table if exists public.season_scores, public.season_pairs, public.season_prizes, public.game_seasons cascade;

-- ─────────────────── 1. Таблицы ────────────────────────────────────────────

create table if not exists public.tournaments (
  id             int generated always as identity primary key,
  kind           text not null check (kind in ('biweek', 'month')),
  status         text not null default 'signup' check (status in ('signup', 'repick', 'playing', 'finished', 'cancelled')),
  created_at     timestamptz not null default now(),
  signup_ends_at timestamptz not null,
  repick_ends_at timestamptz,
  started_at     timestamptz,
  closed_at      timestamptz,
  round_hours    int not null default 48,
  plan           jsonb,
  started_by     uuid references public.profiles(id) on delete set null,
  cancel_reason  text
);
-- одновременно может идти только одно соревнование
create unique index if not exists tournaments_one_active on public.tournaments ((true))
  where status in ('signup', 'repick', 'playing');

-- кто участвует и в какой игре (одна игра на человека)
create table if not exists public.tournament_entries (
  tournament_id int  not null references public.tournaments(id) on delete cascade,
  user_id       uuid not null references public.profiles(id) on delete cascade,
  game_kind     text not null check (game_kind in ('chess', 'battleship', 'tictactoe', 'pool')),
  joined_at     timestamptz not null default now(),
  primary key (tournament_id, user_id)
);
create index if not exists tournament_entries_game on public.tournament_entries (tournament_id, game_kind);

-- сетка одной игры
create table if not exists public.tournament_brackets (
  tournament_id int  not null references public.tournaments(id) on delete cascade,
  game_kind     text not null,
  status        text not null default 'playing' check (status in ('playing', 'done', 'cancelled')),
  players       int  not null default 0,
  rounds        int  not null default 0,
  champion      uuid references public.profiles(id) on delete set null,
  primary key (tournament_id, game_kind)
);

-- матчи сетки; round 1 — первый круг, последний — финал
create table if not exists public.tournament_matches (
  id            bigint generated always as identity primary key,
  tournament_id int  not null references public.tournaments(id) on delete cascade,
  game_kind     text not null,
  round         int  not null,
  slot          int  not null,
  p1            uuid references public.profiles(id) on delete set null,
  p2            uuid references public.profiles(id) on delete set null,
  winner        uuid references public.profiles(id) on delete set null,
  status        text not null default 'waiting' check (status in ('waiting', 'playing', 'done', 'bye')),
  game_id       uuid references public.games(id) on delete set null,
  deadline      timestamptz,
  attempts      int  not null default 0,
  unique (tournament_id, game_kind, round, slot)
);
create index if not exists tournament_matches_game on public.tournament_matches (game_id) where game_id is not null;
create index if not exists tournament_matches_due  on public.tournament_matches (status, deadline);
create index if not exists tournament_matches_user on public.tournament_matches (tournament_id, p1, p2);

create table if not exists public.tournament_prizes (
  tournament_id int  not null references public.tournaments(id) on delete cascade,
  user_id       uuid not null references public.profiles(id) on delete cascade,
  game_kind     text not null,
  place         smallint not null,          -- 1, 2, 3 (3–4 места), 5 (5–8 места)
  tier          text,
  days          int,
  avix          bigint,
  seen          boolean not null default false,
  created_at    timestamptz not null default now(),
  primary key (tournament_id, user_id)
);

-- Уведомления, которые рассылает Edge Function notify (тип «tournament»)
create table if not exists public.tournament_notices (
  id            bigint generated always as identity primary key,
  user_id       uuid not null references public.profiles(id) on delete cascade,
  kind          text not null,
  title         text not null,
  body          text not null,
  tournament_id int,
  chat_id       uuid,
  sent          boolean not null default false,
  created_at    timestamptz not null default now()
);
create index if not exists tournament_notices_unsent on public.tournament_notices (id) where not sent;

alter table public.tournaments        enable row level security;
alter table public.tournament_entries enable row level security;
alter table public.tournament_brackets enable row level security;
alter table public.tournament_matches enable row level security;
alter table public.tournament_prizes  enable row level security;
alter table public.tournament_notices enable row level security;

drop policy if exists tournaments_read on public.tournaments;
create policy tournaments_read on public.tournaments for select to authenticated using (true);
drop policy if exists tournament_entries_own on public.tournament_entries;
create policy tournament_entries_own on public.tournament_entries for select to authenticated using (user_id = auth.uid());
drop policy if exists tournament_brackets_read on public.tournament_brackets;
create policy tournament_brackets_read on public.tournament_brackets for select to authenticated using (true);
drop policy if exists tournament_matches_read on public.tournament_matches;
create policy tournament_matches_read on public.tournament_matches for select to authenticated using (true);
drop policy if exists tournament_prizes_read on public.tournament_prizes;
create policy tournament_prizes_read on public.tournament_prizes for select to authenticated using (true);

-- Писать в таблицы напрямую нельзя никому: только функции ниже. Уведомления не читает никто, кроме сервера.
revoke all on public.tournaments, public.tournament_entries, public.tournament_brackets,
              public.tournament_matches, public.tournament_prizes, public.tournament_notices from anon, authenticated;
grant select on public.tournaments, public.tournament_entries, public.tournament_brackets,
                public.tournament_matches, public.tournament_prizes to authenticated;

-- ─────────────────── 2. Правила и призы ────────────────────────────────────

-- Минимум участников в одной игре: меньше — игра отменяется
create or replace function public.tourney_min() returns int language sql immutable as $$ select 6 $$;

create or replace function public.tourney_hours(_kind text) returns int language sql immutable as $$
  select case _kind when 'month' then 96 else 48 end $$;

create or replace function public._game_title(_k text) returns text language sql immutable as $$
  select case _k when 'chess' then 'Шахматы' when 'battleship' then 'Морской бой'
                 when 'tictactoe' then 'Крестики-нолики' when 'pool' then 'Бильярд' else 'Игра' end $$;

-- Призы в КАЖДОЙ из игр. place: 1 — победитель, 2 — проигравший финалист, 3 — проигравшие в полуфинале (3–4 места),
-- 5 — проигравшие в четвертьфинале (5–8 места). tier и days — подписка (premium или pro), avix — валюта.
-- Все цифры меняются здесь; запущенные соревнования хранят свой снимок и не меняются.
create or replace function public.tourney_plan(_kind text)
returns jsonb language sql immutable as $$
  select case _kind
    when 'month' then jsonb_build_array(
      jsonb_build_object('place', 1, 'tier', 'premium', 'days', 30, 'avix', 1000),
      jsonb_build_object('place', 2, 'tier', 'premium', 'days', 14, 'avix', 500),
      jsonb_build_object('place', 3, 'tier', 'pro',     'days', 14, 'avix', 300),
      jsonb_build_object('place', 5, 'avix', 150))
    else jsonb_build_array(
      jsonb_build_object('place', 1, 'tier', 'premium', 'days', 7),
      jsonb_build_object('place', 2, 'tier', 'pro',     'days', 7),
      jsonb_build_object('place', 3, 'avix', 300),
      jsonb_build_object('place', 5, 'avix', 100))
  end $$;

-- Порядок посева в сетке: для 8 мест 1-8, 4-5, 2-7, 3-6 (сильнейшие встречаются как можно позже)
create or replace function public._bracket_order(_size int)
returns int[] language plpgsql immutable as $$
declare _o int[] := array[1, 2]; _n int := 2; _r int[]; _x int;
begin
  while _n < _size loop
    _r := '{}';
    foreach _x in array _o loop
      _r := _r || _x || (_n * 2 + 1 - _x);
    end loop;
    _o := _r; _n := _n * 2;
  end loop;
  return _o;
end $$;

create or replace function public._round_name(_round int, _rounds int)
returns text language sql immutable as $$
  select case _rounds - _round when 0 then 'Финал' when 1 then 'Полуфинал' when 2 then 'Четвертьфинал'
              else 'Раунд ' || _round end $$;

-- ─────────────────── 3. Внутренние помощники ───────────────────────────────

create or replace function public._tourney_notice(_user uuid, _kind text, _title text, _body text, _tid int, _chat uuid default null)
returns void language sql security definer set search_path = public as $$
  insert into public.tournament_notices (user_id, kind, title, body, tournament_id, chat_id)
  values (_user, _kind, _title, _body, _tid, _chat);
$$;

-- Личный чат двоих (находит или создаёт). Партия турнира играется в нём.
create or replace function public._tourney_dm(_a uuid, _b uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare _chat uuid;
begin
  select c.id into _chat
    from public.chats c
    join public.chat_members x on x.chat_id = c.id and x.user_id = _a
    join public.chat_members y on y.chat_id = c.id and y.user_id = _b
   where c.type = 'direct'
   limit 1;
  if _chat is not null then return _chat; end if;
  insert into public.chats (type, created_by) values ('direct', _a) returning id into _chat;
  insert into public.chat_members (chat_id, user_id, role) values (_chat, _a, 'owner'), (_chat, _b, 'member');
  return _chat;
end $$;

-- Запускает партию матча: создаёт игру в личном чате, кладёт туда карточку игры и сообщает обоим.
-- _swap — поменять стороны (для переигровки после ничьей).
create or replace function public._tourney_start_match(_mid bigint, _swap boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare
  _m    public.tournament_matches;
  _t    public.tournaments;
  _b    public.tournament_brackets;
  _host uuid;
  _gst  uuid;
  _chat uuid;
  _gid  uuid;
begin
  select * into _m from public.tournament_matches where id = _mid for update;
  if not found or _m.p1 is null or _m.p2 is null then return; end if;
  select * into _t from public.tournaments where id = _m.tournament_id;
  select * into _b from public.tournament_brackets where tournament_id = _m.tournament_id and game_kind = _m.game_kind;

  _host := case when _swap then _m.p2 else _m.p1 end;
  _gst  := case when _swap then _m.p1 else _m.p2 end;
  _chat := public._tourney_dm(_host, _gst);

  if public.party_min(_m.game_kind) is not null then   -- бильярд устроен как игра для компании: игроки лежат в state.players
    insert into public.games (chat_id, kind, host_id, state)
    values (_chat, _m.game_kind, _host, jsonb_build_object('players', jsonb_build_array(_host, _gst), 'min', 2, 'max', 2))
    returning id into _gid;
    perform public.pool_begin(_gid);
  else
    insert into public.games (chat_id, kind, host_id, guest_id, status, turn, state)
    values (_chat, _m.game_kind, _host, _gst, 'playing', _host, public.game_initial_state(_m.game_kind))
    returning id into _gid;
  end if;

  update public.tournament_matches
     set status = 'playing', game_id = _gid, deadline = now() + make_interval(hours => _t.round_hours)
   where id = _mid;

  -- карточка игры в чате (если чат не пустит сообщение — не страшно, партию можно открыть из вкладки соревнования)
  begin
    insert into public.messages (chat_id, sender_id, content, attachments)
    values (_chat, _host, '', jsonb_build_array(jsonb_build_object(
      'id', gen_random_uuid()::text, 'type', 'game', 'url', '',
      'name', 'Соревнование: ' || public._game_title(_m.game_kind),
      'game_id', _gid, 'game_kind', _m.game_kind)));
  exception when others then null;
  end;

  perform public._tourney_notice(_m.p1, case when _swap or _m.attempts > 0 then 'rematch' else 'match' end,
    case when _m.attempts > 0 then 'Ничья — переигровка' else public._round_name(_m.round, _b.rounds) || ': ваш матч готов' end,
    public._game_title(_m.game_kind) || '. На партию — ' || _t.round_hours || ' ч.', _m.tournament_id, _chat);
  perform public._tourney_notice(_m.p2, case when _swap or _m.attempts > 0 then 'rematch' else 'match' end,
    case when _m.attempts > 0 then 'Ничья — переигровка' else public._round_name(_m.round, _b.rounds) || ': ваш матч готов' end,
    public._game_title(_m.game_kind) || '. На партию — ' || _t.round_hours || ' ч.', _m.tournament_id, _chat);
end $$;

-- Победитель матча идёт дальше; выигравший финал закрывает сетку.
create or replace function public._tourney_advance(_mid bigint, _winner uuid, _bye boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare
  _m public.tournament_matches;
  _b public.tournament_brackets;
  _n public.tournament_matches;
begin
  update public.tournament_matches
     set winner = _winner, status = case when _bye then 'bye' else 'done' end
   where id = _mid returning * into _m;
  select * into _b from public.tournament_brackets
   where tournament_id = _m.tournament_id and game_kind = _m.game_kind for update;

  if _m.round >= _b.rounds then   -- финал
    update public.tournament_brackets set status = 'done', champion = _winner
     where tournament_id = _m.tournament_id and game_kind = _m.game_kind;
    perform public._tourney_bracket_close(_m.tournament_id, _m.game_kind);
    return;
  end if;

  update public.tournament_matches
     set p1 = case when _m.slot % 2 = 0 then _winner else p1 end,
         p2 = case when _m.slot % 2 = 1 then _winner else p2 end
   where tournament_id = _m.tournament_id and game_kind = _m.game_kind and round = _m.round + 1 and slot = _m.slot / 2
   returning * into _n;
  if _n.p1 is not null and _n.p2 is not null and _n.status = 'waiting' then
    perform public._tourney_start_match(_n.id);
  end if;
end $$;

-- Выдаёт призы одной сетки сразу после финала и закрывает соревнование, если все сетки сыграны.
create or replace function public._tourney_bracket_close(_tid int, _game text)
returns void language plpgsql security definer set search_path = public as $$
declare
  _t    public.tournaments;
  _b    public.tournament_brackets;
  _plan jsonb;
  _r    record;
  _p    jsonb;
  _tier text;
  _days int;
  _avix bigint;
begin
  select * into _t from public.tournaments where id = _tid;
  select * into _b from public.tournament_brackets where tournament_id = _tid and game_kind = _game;
  _plan := coalesce(_t.plan, public.tourney_plan(_t.kind));

  for _r in
    select _b.champion as uid, 1 as place
    union all
    select case when m.winner = m.p1 then m.p2 else m.p1 end, 2
      from public.tournament_matches m
     where m.tournament_id = _tid and m.game_kind = _game and m.round = _b.rounds and m.status = 'done'
    union all
    select case when m.winner = m.p1 then m.p2 else m.p1 end, 3
      from public.tournament_matches m
     where m.tournament_id = _tid and m.game_kind = _game and m.round = _b.rounds - 1 and m.status = 'done'
    union all
    select case when m.winner = m.p1 then m.p2 else m.p1 end, 5
      from public.tournament_matches m
     where m.tournament_id = _tid and m.game_kind = _game and m.round = _b.rounds - 2 and m.status = 'done'
  loop
    continue when _r.uid is null;
    select e into _p from jsonb_array_elements(_plan) e where (e ->> 'place')::int = _r.place;
    _tier := nullif(_p ->> 'tier', '');
    _days := nullif(_p ->> 'days', '')::int;
    _avix := nullif(_p ->> 'avix', '')::bigint;

    insert into public.tournament_prizes (tournament_id, user_id, game_kind, place, tier, days, avix)
    values (_tid, _r.uid, _game, _r.place, _tier, _days, _avix)
    on conflict do nothing;
    if not found then continue; end if;

    if _tier is not null and _days is not null then
      perform public._grant_premium(_r.uid, _tier, _days);
    end if;
    if _avix is not null and _avix > 0 then
      perform public._avix_add(_r.uid, _avix, 'tourney_prize', _tid::text);
    end if;

    if _r.place = 1 then   -- значки навсегда: победитель соревнования и чемпион месяца
      insert into public.game_achievements (user_id, code) values (_r.uid, 'season_winner') on conflict do nothing;
      if _t.kind = 'month' then
        insert into public.game_achievements (user_id, code) values (_r.uid, 'month_champion') on conflict do nothing;
      end if;
    end if;

    perform public._tourney_notice(_r.uid, 'prize',
      case _r.place when 1 then 'Вы победили!' when 2 then 'Серебро: вы в финале' when 3 then 'Вы в числе лучших четырёх' else 'Вы в числе лучших восьми' end,
      public._game_title(_game) || ': приз уже начислен. Подробности — во вкладке «Соревнование».', _tid);
  end loop;

  if not exists (select 1 from public.tournament_brackets where tournament_id = _tid and status = 'playing') then
    update public.tournaments set status = 'finished', closed_at = now() where id = _tid and status = 'playing';
  end if;
end $$;

-- Сыгранная партия турнира решает матч. Ничья — переигровка со сменой сторон, вторая ничья — жребий.
create or replace function public.tourney_on_game_end()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  _m public.tournament_matches;
  _w uuid;
begin
  select m.* into _m
    from public.tournament_matches m
    join public.tournaments t on t.id = m.tournament_id and t.status = 'playing'
   where m.game_id = new.id and m.status = 'playing'
   for update of m;
  if not found then return new; end if;

  _w := new.winner;
  if _w is null or _w not in (_m.p1, _m.p2) then
    if _m.attempts = 0 then
      update public.tournament_matches set attempts = 1 where id = _m.id;
      perform public._tourney_start_match(_m.id, true);
      return new;
    end if;
    _w := case when random() < 0.5 then _m.p1 else _m.p2 end;
  end if;
  perform public._tourney_advance(_m.id, _w);
  return new;
end $$;

drop trigger if exists tourney_game_end_trg on public.games;
create trigger tourney_game_end_trg
  after update of status on public.games
  for each row
  when (new.status = 'finished' and old.status is distinct from 'finished')
  execute function public.tourney_on_game_end();

-- Отмена соревнования целиком (мало людей или решение владельца)
create or replace function public._tourney_cancel(_tid int, _reason text)
returns void language plpgsql security definer set search_path = public as $$
declare _u uuid;
begin
  update public.tournaments set status = 'cancelled', closed_at = now(), cancel_reason = _reason
   where id = _tid and status in ('signup', 'repick', 'playing');
  if not found then return; end if;
  for _u in select user_id from public.tournament_entries where tournament_id = _tid loop
    perform public._tourney_notice(_u, 'cancelled', 'Соревнование отменено', _reason, _tid);
  end loop;
end $$;

-- Старт сеток. Игры, где меньше минимума, отменяются, а их участники, не выбравшие другую игру, выбывают.
create or replace function public._tourney_begin(_tid int)
returns void language plpgsql security definer set search_path = public as $$
declare
  _t       public.tournaments;
  _k       record;
  _players uuid[];
  _n       int;
  _size    int;
  _rounds  int;
  _order   int[];
  _r       int;
  _s       int;
  _m       record;
  _u       uuid;
begin
  select * into _t from public.tournaments where id = _tid for update;
  if _t.status not in ('signup', 'repick') then return; end if;

  -- отменённые игры
  for _k in
    select game_kind, count(*)::int as n from public.tournament_entries
     where tournament_id = _tid group by game_kind having count(*) < public.tourney_min()
  loop
    insert into public.tournament_brackets (tournament_id, game_kind, status, players)
    values (_tid, _k.game_kind, 'cancelled', _k.n) on conflict do nothing;
    for _u in select user_id from public.tournament_entries where tournament_id = _tid and game_kind = _k.game_kind loop
      perform public._tourney_notice(_u, 'dropped', 'Вы не попали на соревнование',
        '«' || public._game_title(_k.game_kind) || '» не состоялась: не набралось ' || public.tourney_min() || ' участников.', _tid);
    end loop;
    delete from public.tournament_entries where tournament_id = _tid and game_kind = _k.game_kind;
  end loop;

  if not exists (select 1 from public.tournament_entries where tournament_id = _tid) then
    perform public._tourney_cancel(_tid, 'Ни в одной игре не набралось ' || public.tourney_min() || ' участников.');
    return;
  end if;

  update public.tournaments set status = 'playing', started_at = now() where id = _tid;

  for _k in select distinct game_kind from public.tournament_entries where tournament_id = _tid order by 1 loop
    -- посев по рейтингу: сильнейшие получают «проход», если людей не степень двойки
    select array_agg(e.user_id order by coalesce(gs.rating, 1000) desc, e.joined_at, e.user_id) into _players
      from public.tournament_entries e
      left join public.game_stats gs on gs.user_id = e.user_id and gs.kind = e.game_kind
     where e.tournament_id = _tid and e.game_kind = _k.game_kind;
    _n := cardinality(_players);
    _size := 2; _rounds := 1;
    while _size < _n loop _size := _size * 2; _rounds := _rounds + 1; end loop;
    _order := public._bracket_order(_size);

    insert into public.tournament_brackets (tournament_id, game_kind, status, players, rounds)
    values (_tid, _k.game_kind, 'playing', _n, _rounds)
    on conflict (tournament_id, game_kind) do update set status = 'playing', players = _n, rounds = _rounds;

    for _r in 1.._rounds loop
      for _s in 0..(_size / (2 ^ _r)::int) - 1 loop
        insert into public.tournament_matches (tournament_id, game_kind, round, slot, p1, p2)
        values (_tid, _k.game_kind, _r, _s,
                case when _r = 1 and _order[2 * _s + 1] <= _n then _players[_order[2 * _s + 1]] end,
                case when _r = 1 and _order[2 * _s + 2] <= _n then _players[_order[2 * _s + 2]] end);
      end loop;
    end loop;

    for _m in select * from public.tournament_matches
               where tournament_id = _tid and game_kind = _k.game_kind and round = 1 order by slot loop
      if _m.p1 is null or _m.p2 is null then
        perform public._tourney_advance(_m.id, coalesce(_m.p1, _m.p2), true);
        perform public._tourney_notice(coalesce(_m.p1, _m.p2), 'bye', 'Вы сразу проходите дальше',
          public._game_title(_k.game_kind) || ': в первом круге у вас нет соперника. Ждите следующего раунда.', _tid);
      else
        perform public._tourney_start_match(_m.id);
      end if;
    end loop;
  end loop;
end $$;

-- ─────────────────── 4. Ход времени ────────────────────────────────────────

-- Двигает соревнование вперёд: закрывает запись, запускает турнир, засчитывает неявки.
-- Вызывается из tourney_current и безопасна для любого человека (она лишь соблюдает сроки).
create or replace function public.tourney_tick()
returns void language plpgsql security definer set search_path = public as $$
declare
  _t      public.tournaments;
  _total  int;
  _viable int;
  _orph   int;
  _mid    bigint;
  _m      public.tournament_matches;
  _g      public.games;
  _loser  uuid;
  _win    uuid;
  _hr     boolean;
  _gr     boolean;
  _u      uuid;
begin
  perform pg_advisory_xact_lock(7771001);
  select * into _t from public.tournaments where status in ('signup', 'repick', 'playing') limit 1;
  if not found then return; end if;

  if _t.status = 'signup' and now() >= _t.signup_ends_at then
    select count(*) filter (where n >= public.tourney_min()), coalesce(sum(n) filter (where n < public.tourney_min()), 0)
      into _viable, _orph
      from (select count(*)::int as n from public.tournament_entries where tournament_id = _t.id group by game_kind) c;
    select count(*) into _total from public.tournament_entries where tournament_id = _t.id;
    if _total < public.tourney_min() then
      perform public._tourney_cancel(_t.id, 'Записалось меньше ' || public.tourney_min() || ' человек.');
    elsif _orph = 0 then
      perform public._tourney_begin(_t.id);
    else
      update public.tournaments set status = 'repick', repick_ends_at = now() + interval '24 hours' where id = _t.id;
      for _u in
        select e.user_id from public.tournament_entries e
         where e.tournament_id = _t.id
           and (select count(*) from public.tournament_entries x where x.tournament_id = _t.id and x.game_kind = e.game_kind) < public.tourney_min()
      loop
        perform public._tourney_notice(_u, 'repick', 'Выберите другую игру',
          'В вашей игре не набралось ' || public.tourney_min() || ' участников, её не будет. У вас сутки, чтобы выбрать другую из тех, что состоятся.', _t.id);
      end loop;
    end if;
    return;
  end if;

  if _t.status = 'repick' and now() >= _t.repick_ends_at then
    perform public._tourney_begin(_t.id);
    return;
  end if;

  if _t.status = 'playing' then
    for _mid in
      select id from public.tournament_matches
       where tournament_id = _t.id and status = 'playing' and deadline < now() order by id
    loop
      select * into _m from public.tournament_matches where id = _mid and status = 'playing';
      if not found then continue; end if;
      select * into _g from public.games where id = _m.game_id for update;

      if not found or _g.status = 'cancelled' then   -- партии нет: решает жребий
        perform public._tourney_advance(_m.id, case when random() < 0.5 then _m.p1 else _m.p2 end);
        continue;
      end if;
      if _g.status = 'finished' then   -- партия уже закончена, а матч не обновился
        perform public._tourney_advance(_m.id, case when _g.winner in (_m.p1, _m.p2) then _g.winner
                                                    when random() < 0.5 then _m.p1 else _m.p2 end);
        continue;
      end if;
      if _g.status <> 'playing' then continue; end if;

      -- кто не успел: в морском бое — кто не расставил корабли, в остальных играх — тот, чей сейчас ход
      _loser := null;
      if _g.state ->> 'phase' = 'placing' then
        _hr := coalesce((_g.state -> 'ready' ->> 'h')::boolean, false);
        _gr := coalesce((_g.state -> 'ready' ->> 'g')::boolean, false);
        if _hr and not _gr then _loser := _g.guest_id;
        elsif _gr and not _hr then _loser := _g.host_id; end if;
      elsif _g.turn in (_m.p1, _m.p2) then
        _loser := _g.turn;
      end if;
      if _loser is null then _loser := case when random() < 0.5 then _m.p1 else _m.p2 end; end if;
      _win := case when _loser = _m.p1 then _m.p2 else _m.p1 end;

      -- завершение партии само вызовет триггер и продвинет сетку
      update public.games
         set status = 'finished', result = 'resign', turn = null, updated_at = now(), move_no = move_no + 1,
             winner = _win,
             state = case when kind = 'battleship' then public.bs_reveal(id, host_id, guest_id, state) else state end
       where id = _g.id;
    end loop;
  end if;
end $$;

-- ─────────────────── 5. Действия игрока ────────────────────────────────────

create or replace function public.tourney_join(_game text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  _me     uuid := auth.uid();
  _t      public.tournaments;
  _cur    text;
  _n_new  int;
  _n_cur  int;
  _any    int;
begin
  if _me is null then raise exception 'Нужно войти в аккаунт'; end if;
  if public.is_blocked() then raise exception 'Ваш доступ ограничен' using errcode = 'P0001'; end if;
  if _game not in ('chess', 'battleship', 'tictactoe', 'pool') then
    raise exception 'Выберите шахматы, морской бой, крестики-нолики или бильярд' using errcode = 'P0001';
  end if;
  perform public.tourney_tick();

  select * into _t from public.tournaments where status in ('signup', 'repick') for share;
  if not found then raise exception 'Сейчас запись на соревнование не идёт' using errcode = 'P0001'; end if;

  if _t.status = 'signup' then
    insert into public.tournament_entries (tournament_id, user_id, game_kind) values (_t.id, _me, _game)
    on conflict (tournament_id, user_id) do update set game_kind = excluded.game_kind
      where public.tournament_entries.game_kind <> excluded.game_kind;
  else
    select game_kind into _cur from public.tournament_entries where tournament_id = _t.id and user_id = _me;
    if _cur is null then raise exception 'Запись уже закрыта' using errcode = 'P0001'; end if;
    select count(*) into _n_cur from public.tournament_entries where tournament_id = _t.id and game_kind = _cur;
    select count(*) into _n_new from public.tournament_entries where tournament_id = _t.id and game_kind = _game;
    select count(*) into _any from (select 1 from public.tournament_entries where tournament_id = _t.id
                                    group by game_kind having count(*) >= public.tourney_min()) v;
    if _any > 0 and _n_cur >= public.tourney_min() then
      raise exception 'Ваша игра состоится, менять её уже нельзя' using errcode = 'P0001';
    end if;
    if _any > 0 and _n_new < public.tourney_min() then
      raise exception 'В этой игре не набралось участников: выберите ту, что состоится' using errcode = 'P0001';
    end if;
    update public.tournament_entries set game_kind = _game where tournament_id = _t.id and user_id = _me;
  end if;
  return public.tourney_current();
end $$;

create or replace function public.tourney_leave()
returns jsonb language plpgsql security definer set search_path = public as $$
declare _me uuid := auth.uid(); _t public.tournaments;
begin
  if _me is null then raise exception 'Нужно войти в аккаунт'; end if;
  select * into _t from public.tournaments where status in ('signup', 'repick') for share;
  if found then
    delete from public.tournament_entries where tournament_id = _t.id and user_id = _me;
  end if;
  return public.tourney_current();
end $$;

-- ─────────────────── 6. Что видит приложение ───────────────────────────────

create or replace function public.tourney_current()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  _me     uuid := auth.uid();
  _t      public.tournaments;
  _l      public.tournaments;
  _games  jsonb;
  _my     jsonb;
  _mm     jsonb;
  _last   jsonb;
  _mygame text;
  _n      int;
begin
  if _me is null then raise exception 'Нужно войти в аккаунт'; end if;
  perform public.tourney_tick();

  select * into _t from public.tournaments where status in ('signup', 'repick', 'playing') limit 1;
  select * into _l from public.tournaments where status in ('finished', 'cancelled') order by id desc limit 1;

  if _l.id is not null then
    _last := jsonb_build_object('id', _l.id, 'kind', _l.kind, 'status', _l.status, 'closed_at', _l.closed_at, 'reason', _l.cancel_reason,
      'champions', coalesce((
        select jsonb_agg(jsonb_build_object('game_kind', b.game_kind, 'user_id', p.id, 'display_name', p.display_name,
                                            'username', p.username, 'avatar_url', p.avatar_url) order by b.game_kind)
          from public.tournament_brackets b join public.profiles p on p.id = b.champion
         where b.tournament_id = _l.id and b.status = 'done'), '[]'::jsonb));
  end if;

  if _t.id is not null then
    select coalesce(jsonb_agg(jsonb_build_object(
             'kind', g.k, 'players', coalesce(c.n, b.players, 0), 'viable', coalesce(c.n, 0) >= public.tourney_min(),
             'bracket', case when b.game_kind is null then null
                        else jsonb_build_object('status', b.status, 'rounds', b.rounds, 'players', b.players, 'champion', b.champion) end
           ) order by g.ord), '[]'::jsonb)
      into _games
      from unnest(array['chess', 'battleship', 'tictactoe', 'pool']) with ordinality as g(k, ord)
      left join (select game_kind, count(*)::int as n from public.tournament_entries where tournament_id = _t.id group by 1) c on c.game_kind = g.k
      left join public.tournament_brackets b on b.tournament_id = _t.id and b.game_kind = g.k;

    select game_kind into _mygame from public.tournament_entries where tournament_id = _t.id and user_id = _me;
    if _mygame is not null then
      select count(*)::int into _n from public.tournament_entries where tournament_id = _t.id and game_kind = _mygame;
      _my := jsonb_build_object('game_kind', _mygame, 'orphan', _t.status = 'repick' and _n < public.tourney_min());
      if _t.status = 'playing' then
        select jsonb_build_object('id', m.id, 'game_id', m.game_id, 'game_kind', m.game_kind, 'round', m.round, 'rounds', b.rounds,
                 'deadline', m.deadline,
                 'opponent', jsonb_build_object('id', o.id, 'display_name', o.display_name, 'username', o.username, 'avatar_url', o.avatar_url))
          into _mm
          from public.tournament_matches m
          join public.tournament_brackets b on b.tournament_id = m.tournament_id and b.game_kind = m.game_kind
          join public.profiles o on o.id = case when m.p1 = _me then m.p2 else m.p1 end
         where m.tournament_id = _t.id and m.status = 'playing' and _me in (m.p1, m.p2)
         limit 1;
        _my := _my || jsonb_build_object(
          'match', _mm,
          'waiting', exists (select 1 from public.tournament_matches where tournament_id = _t.id and status = 'waiting' and _me in (p1, p2)),
          'place', (select place from public.tournament_prizes where tournament_id = _t.id and user_id = _me));
      end if;
    end if;
  end if;

  return jsonb_build_object(
    'active', _t.id is not null, 'now', now(), 'id', _t.id, 'kind', _t.kind, 'status', _t.status,
    'signup_ends_at', _t.signup_ends_at, 'repick_ends_at', _t.repick_ends_at, 'started_at', _t.started_at,
    'round_hours', _t.round_hours, 'plan', _t.plan, 'min_players', public.tourney_min(),
    'games', coalesce(_games, '[]'::jsonb), 'my', _my, 'last', _last,
    'plans', jsonb_build_object('biweek', public.tourney_plan('biweek'), 'month', public.tourney_plan('month')),
    'hours', jsonb_build_object('biweek', public.tourney_hours('biweek'), 'month', public.tourney_hours('month')),
    'pending_notices', (select count(*) from public.tournament_notices where not sent));
end $$;

-- Сетка одной игры (по умолчанию — идущего соревнования, а если его нет — последнего)
create or replace function public.tourney_bracket(_game text, _tid int default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare _id int; _b public.tournament_brackets;
begin
  if auth.uid() is null then raise exception 'Нужно войти в аккаунт'; end if;
  _id := coalesce(_tid, (select id from public.tournaments where status in ('signup', 'repick', 'playing')),
                        (select max(id) from public.tournaments));
  select * into _b from public.tournament_brackets where tournament_id = _id and game_kind = _game;
  if not found then return null; end if;
  return jsonb_build_object(
    'tournament_id', _id, 'game_kind', _game, 'status', _b.status, 'rounds', _b.rounds, 'players', _b.players, 'champion', _b.champion,
    'matches', coalesce((
      select jsonb_agg(jsonb_build_object('round', m.round, 'slot', m.slot, 'status', m.status, 'p1', m.p1, 'p2', m.p2,
                                          'winner', m.winner, 'deadline', m.deadline) order by m.round, m.slot)
        from public.tournament_matches m where m.tournament_id = _id and m.game_kind = _game), '[]'::jsonb),
    'people', coalesce((
      select jsonb_object_agg(p.id::text, jsonb_build_object('display_name', p.display_name, 'username', p.username, 'avatar_url', p.avatar_url))
        from public.profiles p
       where p.id in (select m.p1 from public.tournament_matches m where m.tournament_id = _id and m.game_kind = _game
                      union select m.p2 from public.tournament_matches m where m.tournament_id = _id and m.game_kind = _game)), '{}'::jsonb));
end $$;

-- Призы, которые человек ещё не видел (чтобы показать поздравление)
create or replace function public.tourney_prizes_unseen()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then return '[]'::jsonb; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('tournament_id', p.tournament_id, 'kind', t.kind, 'game_kind', p.game_kind,
                                        'place', p.place, 'tier', p.tier, 'days', p.days, 'avix', p.avix) order by p.created_at)
      from public.tournament_prizes p join public.tournaments t on t.id = p.tournament_id
     where p.user_id = auth.uid() and not p.seen), '[]'::jsonb);
end $$;

create or replace function public.tourney_prizes_seen()
returns void language sql security definer set search_path = public as $$
  update public.tournament_prizes set seen = true where user_id = auth.uid() and not seen;
$$;

-- Для сервера (Edge Function notify): забрать неотправленные уведомления и пометить их отправленными
create or replace function public.tourney_notices_claim(_limit int default 200)
returns table (user_id uuid, kind text, title text, body text, chat_id uuid)
language plpgsql security definer set search_path = public as $$
begin
  return query
  with c as (
    select n.id from public.tournament_notices n where not n.sent order by n.id
     limit least(greatest(coalesce(_limit, 200), 1), 500) for update skip locked
  ), u as (
    update public.tournament_notices n set sent = true from c where n.id = c.id
    returning n.user_id, n.kind, n.title, n.body, n.chat_id
  )
  select u.user_id, u.kind, u.title, u.body, u.chat_id from u;
  delete from public.tournament_notices where sent and created_at < now() - interval '14 days';
end $$;

-- ─────────────────── 7. Запуск и управление (только владелец) ──────────────

create or replace function public.admin_tourney_start(_kind text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare _id int;
begin
  if not public.is_owner() then raise exception 'Только владелец может запускать соревнования' using errcode = 'P0001'; end if;
  if _kind not in ('biweek', 'month') then raise exception 'Выберите двухнедельное или месячное соревнование' using errcode = 'P0001'; end if;
  perform public.tourney_tick();
  if exists (select 1 from public.tournaments where status in ('signup', 'repick', 'playing')) then
    raise exception 'Соревнование уже идёт: дождитесь конца или отмените его' using errcode = 'P0001';
  end if;
  insert into public.tournaments (kind, status, signup_ends_at, round_hours, plan, started_by)
  values (_kind, 'signup', now() + interval '5 days', public.tourney_hours(_kind), public.tourney_plan(_kind), auth.uid())
  returning id into _id;
  return public.admin_tourney_overview();
end $$;

-- Отменить идущее соревнование (призы не выдаются; уже начатые партии можно доиграть как обычные)
create or replace function public.admin_tourney_cancel()
returns jsonb language plpgsql security definer set search_path = public as $$
declare _t public.tournaments;
begin
  if not public.is_owner() then raise exception 'Недостаточно прав' using errcode = 'P0001'; end if;
  select * into _t from public.tournaments where status in ('signup', 'repick', 'playing');
  if found then
    perform public._tourney_cancel(_t.id, 'Соревнование отменил организатор.');
  end if;
  return public.admin_tourney_overview();
end $$;

create or replace function public.admin_tourney_overview()
returns jsonb language plpgsql security definer set search_path = public as $$
declare _t public.tournaments; _act jsonb;
begin
  if not public.is_owner() then raise exception 'Недостаточно прав' using errcode = 'P0001'; end if;
  perform public.tourney_tick();
  select * into _t from public.tournaments where status in ('signup', 'repick', 'playing');
  if _t.id is not null then
    _act := jsonb_build_object('id', _t.id, 'kind', _t.kind, 'status', _t.status, 'created_at', _t.created_at,
      'signup_ends_at', _t.signup_ends_at, 'repick_ends_at', _t.repick_ends_at, 'started_at', _t.started_at,
      'round_hours', _t.round_hours, 'plan', _t.plan,
      'total', (select count(*) from public.tournament_entries where tournament_id = _t.id),
      'games', (select jsonb_agg(jsonb_build_object(
                  'kind', g.k, 'players', coalesce(c.n, b.players, 0), 'viable', coalesce(c.n, 0) >= public.tourney_min(),
                  'bracket_status', b.status, 'rounds', b.rounds,
                  'matches_left', (select count(*) from public.tournament_matches m
                                    where m.tournament_id = _t.id and m.game_kind = g.k and m.status in ('waiting', 'playing'))
                ) order by g.ord)
                from unnest(array['chess', 'battleship', 'tictactoe', 'pool']) with ordinality as g(k, ord)
                left join (select game_kind, count(*)::int as n from public.tournament_entries where tournament_id = _t.id group by 1) c on c.game_kind = g.k
                left join public.tournament_brackets b on b.tournament_id = _t.id and b.game_kind = g.k));
  end if;
  return jsonb_build_object(
    'active', _act, 'now', now(), 'min_players', public.tourney_min(),
    'plans', jsonb_build_object('biweek', public.tourney_plan('biweek'), 'month', public.tourney_plan('month')),
    'hours', jsonb_build_object('biweek', public.tourney_hours('biweek'), 'month', public.tourney_hours('month')),
    'history', coalesce((
      select jsonb_agg(h order by (h ->> 'id')::int desc) from (
        select jsonb_build_object('id', t.id, 'kind', t.kind, 'status', t.status, 'created_at', t.created_at, 'closed_at', t.closed_at,
                 'reason', t.cancel_reason,
                 'players', (select coalesce(sum(b.players), 0) from public.tournament_brackets b where b.tournament_id = t.id and b.status = 'done'),
                 'champions', coalesce((select jsonb_agg(jsonb_build_object('game_kind', b.game_kind, 'display_name', p.display_name, 'username', p.username) order by b.game_kind)
                                          from public.tournament_brackets b join public.profiles p on p.id = b.champion
                                         where b.tournament_id = t.id and b.status = 'done'), '[]'::jsonb)) as h
          from public.tournaments t where t.status in ('finished', 'cancelled') order by t.id desc limit 10) x), '[]'::jsonb));
end $$;

-- ─────────────────── 8. Права на вызов ─────────────────────────────────────

revoke all on function public._tourney_notice(uuid, text, text, text, int, uuid)   from public, anon, authenticated;
revoke all on function public._tourney_dm(uuid, uuid)                              from public, anon, authenticated;
revoke all on function public._tourney_start_match(bigint, boolean)                from public, anon, authenticated;
revoke all on function public._tourney_advance(bigint, uuid, boolean)              from public, anon, authenticated;
revoke all on function public._tourney_bracket_close(int, text)                    from public, anon, authenticated;
revoke all on function public._tourney_cancel(int, text)                           from public, anon, authenticated;
revoke all on function public._tourney_begin(int)                                  from public, anon, authenticated;
revoke all on function public.tourney_on_game_end()                                from public, anon, authenticated;
revoke all on function public.tourney_tick()                                       from public, anon;
revoke all on function public.tourney_join(text)                                   from public, anon;
revoke all on function public.tourney_leave()                                      from public, anon;
revoke all on function public.tourney_current()                                    from public, anon;
revoke all on function public.tourney_bracket(text, int)                           from public, anon;
revoke all on function public.tourney_prizes_unseen()                              from public, anon;
revoke all on function public.tourney_prizes_seen()                                from public, anon;
revoke all on function public.tourney_notices_claim(int)                           from public, anon, authenticated;
revoke all on function public.admin_tourney_start(text)                            from public, anon;
revoke all on function public.admin_tourney_cancel()                               from public, anon;
revoke all on function public.admin_tourney_overview()                             from public, anon;

grant execute on function public.tourney_tick()            to authenticated;
grant execute on function public.tourney_join(text)        to authenticated;
grant execute on function public.tourney_leave()           to authenticated;
grant execute on function public.tourney_current()         to authenticated;
grant execute on function public.tourney_bracket(text, int) to authenticated;
grant execute on function public.tourney_prizes_unseen()   to authenticated;
grant execute on function public.tourney_prizes_seen()     to authenticated;
grant execute on function public.admin_tourney_start(text) to authenticated;
grant execute on function public.admin_tourney_cancel()    to authenticated;
grant execute on function public.admin_tourney_overview()  to authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.tourney_notices_claim(int) to service_role;
  end if;
end $$;
