-- ════════════════════════════════════════════════════════════════════════════
--  AVYRON — рейтинг, достижения и таблица лидеров в играх
--
--  Выполните этот файл целиком в Supabase → SQL Editor ПОСЛЕ games.sql.
--  Запускать можно сколько угодно раз — ничего не сломается.
--
--  Как это устроено:
--   • Когда игра заканчивается, сервер сам (триггер на таблице games) записывает итог каждому игроку.
--     Подделать рейтинг с телефона нельзя: писать в эти таблицы может только сервер.
--   • Рейтинг (по системе Эло, старт 1000) ведётся в играх на двоих: крестики-нолики, морской бой,
--     шахматы, бильярд. В играх для компании считаются партии и победы, без рейтинга.
--   • Защита от накрутки: сдача в самом начале партии не считается; между одной и той же парой игроков
--     в одной игре засчитывается не больше шести партий за сутки.
--   • Достижения выдаёт сервер по итогам партии. Список и тексты лежат в приложении (src/lib/gameStats.ts),
--     здесь только коды: если добавляете достижение, добавьте код и туда, и сюда.
--   • Сбой в подсчёте никогда не мешает закончить игру: ошибки внутри триггера глушатся.
-- ════════════════════════════════════════════════════════════════════════════

-- Сводка игрока по каждой игре.
create table if not exists public.game_stats (
  user_id     uuid not null references public.profiles(id) on delete cascade,
  kind        text not null,
  played      int  not null default 0,
  won         int  not null default 0,
  lost        int  not null default 0,
  drawn       int  not null default 0,
  rating      int,                              -- только в играх на двоих
  streak      int  not null default 0,          -- побед подряд сейчас
  best_streak int  not null default 0,
  updated_at  timestamptz not null default now(),
  primary key (user_id, kind)
);
create index if not exists game_stats_board_idx on public.game_stats (kind, rating desc nulls last, won desc);

-- Итог каждой партии для каждого игрока: из него экран итогов берёт «+18 к рейтингу» и новые достижения.
create table if not exists public.game_results (
  game_id    uuid not null references public.games(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  kind       text not null,
  outcome    text not null check (outcome in ('win', 'loss', 'draw')),
  counted    boolean not null default true,     -- false: партия не пошла в зачёт (слишком короткая или накрутка)
  delta      int  not null default 0,
  rating     int,                               -- рейтинг после партии
  ach        text[] not null default '{}',      -- достижения, полученные в этой партии
  created_at timestamptz not null default now(),
  primary key (game_id, user_id)
);
create index if not exists game_results_user_idx on public.game_results (user_id, created_at desc);

-- Полученные достижения.
create table if not exists public.game_achievements (
  user_id   uuid not null references public.profiles(id) on delete cascade,
  code      text not null,
  game_id   uuid references public.games(id) on delete set null,
  earned_at timestamptz not null default now(),
  primary key (user_id, code)
);

alter table public.game_stats        enable row level security;
alter table public.game_results      enable row level security;
alter table public.game_achievements enable row level security;

-- Рейтинг и достижения видны всем вошедшим: так работают таблица лидеров и «рейтинг соперника» в лобби.
drop policy if exists game_stats_select on public.game_stats;
create policy game_stats_select on public.game_stats for select to authenticated using (true);
drop policy if exists game_achievements_select on public.game_achievements;
create policy game_achievements_select on public.game_achievements for select to authenticated using (true);
-- Итоги партий: свои и тех партий, что сыграны в чатах, где вы состоите.
drop policy if exists game_results_select on public.game_results;
create policy game_results_select on public.game_results for select to authenticated
  using (user_id = auth.uid() or exists (select 1 from public.games g where g.id = game_id and public.is_chat_member(g.chat_id)));

revoke all on public.game_stats, public.game_results, public.game_achievements from anon, authenticated;
grant select on public.game_stats, public.game_results, public.game_achievements to authenticated;

-- ─────────────────── Подсчёт итогов ─────────────────────────────────────────

create or replace function public.game_finish_stats()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  _players uuid[];
  _rated   boolean := new.kind in ('tictactoe', 'battleship', 'chess', 'pool');
  _party   boolean := new.kind in ('cards', 'quiz', 'mafia', 'react', 'race', 'story', 'durak');
  _min     int := case new.kind when 'tictactoe' then 5 when 'battleship' then 12 when 'chess' then 10 else 4 end;
  _counted boolean;
  _uid     uuid;
  _opp     uuid;
  _out     text;
  _role    text;
  _outs    text[] := '{}';
  _n       int;
  _ratings int[] := '{}';
  _plays   int[] := '{}';
  _ra int; _rb int; _k numeric; _e numeric; _s numeric; _d int; _newr int;
  _st      public.game_stats;
  _codes   text[];
  _new     text[];
  _tot     record;
  _i       int;
begin
  begin
    if jsonb_typeof(new.state -> 'players') = 'array' then
      _players := public.jarr_uuid(new.state -> 'players');
    else
      _players := array_remove(array[new.host_id, new.guest_id], null);
    end if;
    _n := coalesce(cardinality(_players), 0);
    if _n < 2 then return new; end if;

    -- в зачёт идёт естественный конец партии, а сдачу или выход считаем, только если игра успела развернуться
    _counted := coalesce(new.result, '') in ('win', 'draw') or new.move_no >= _min;

    -- накрутка: слишком много партий подряд с одним и тем же соперником
    if _counted and _n = 2 and _rated then
      if (select count(*) from public.game_results a
            join public.game_results b on b.game_id = a.game_id and b.user_id = _players[2]
           where a.user_id = _players[1] and a.kind = new.kind and a.counted
             and a.created_at > now() - interval '24 hours') >= 6 then
        _counted := false;
      end if;
    end if;

    -- итог каждого игрока
    for _i in 1.._n loop
      _uid := _players[_i];
      if new.kind = 'mafia' then
        _role := new.state -> 'roles' ->> _uid::text;
        _out := case
                  when new.state ->> 'win' = 'draw' or _role is null then 'draw'
                  when (new.state ->> 'win' = 'mafia') = (_role = 'mafia') then 'win'
                  else 'loss' end;
      elsif new.kind = 'story' then
        _out := case when new.result = 'win' then 'win' else 'loss' end;
      elsif new.kind = 'durak' then
        -- в дураке проигрывает один: тот, кто остался с картами; остальные выиграли
        _out := case when new.result = 'draw' or coalesce(new.state ->> 'fool', '') = '' then 'draw'
                     when new.state ->> 'fool' = _uid::text then 'loss' else 'win' end;
      elsif new.result = 'draw' then
        _out := 'draw';
      elsif new.winner is not null then
        _out := case when new.winner = _uid then 'win' else 'loss' end;
      else
        _out := 'draw';
      end if;
      _outs := _outs || _out;
      insert into public.game_stats (user_id, kind, rating) values (_uid, new.kind, case when _rated then 1000 end)
        on conflict (user_id, kind) do nothing;
      select * into _st from public.game_stats where user_id = _uid and kind = new.kind;
      _ratings := _ratings || coalesce(_st.rating, 1000);
      _plays := _plays || _st.played;
    end loop;

    for _i in 1.._n loop
      _uid := _players[_i];
      _out := _outs[_i];
      _d := 0;
      select * into _st from public.game_stats where user_id = _uid and kind = new.kind for update;
      _newr := _st.rating;

      if _counted then
        -- рейтинг Эло: только в партии двоих
        if _rated and _n = 2 then
          _ra := _ratings[_i];
          _rb := _ratings[3 - _i];
          _k := case when _plays[_i] < 20 then 32 else 20 end;
          _e := 1 / (1 + power(10, (_rb - _ra) / 400.0));
          _s := case _out when 'win' then 1 when 'draw' then 0.5 else 0 end;
          _newr := greatest(100, _ra + round(_k * (_s - _e))::int);
          _d := _newr - _ra;
        end if;
        update public.game_stats set
          played = played + 1,
          won    = won   + (_out = 'win')::int,
          lost   = lost  + (_out = 'loss')::int,
          drawn  = drawn + (_out = 'draw')::int,
          rating = case when _rated then _newr else rating end,
          streak = case when _out = 'win' then streak + 1 else 0 end,
          best_streak = greatest(best_streak, case when _out = 'win' then streak + 1 else 0 end),
          updated_at = now()
        where user_id = _uid and kind = new.kind;

        -- достижения
        select coalesce(sum(played), 0) as played, coalesce(sum(won), 0) as won,
               count(*) filter (where played > 0) as kinds,
               coalesce(max(best_streak), 0) as streak, coalesce(max(rating), 0) as rating,
               coalesce(sum(won) filter (where kind = 'battleship'), 0) as sea,
               coalesce(sum(played) filter (where kind in ('cards', 'quiz', 'mafia', 'react', 'race', 'story', 'durak')), 0) as party
          into _tot from public.game_stats where user_id = _uid;
        _codes := '{}';
        if _tot.played >= 1  then _codes := _codes || 'first_game'::text; end if;
        if _tot.won >= 1     then _codes := _codes || 'first_win'::text; end if;
        if _tot.won >= 10    then _codes := _codes || 'wins_10'::text; end if;
        if _tot.won >= 50    then _codes := _codes || 'wins_50'::text; end if;
        if _tot.streak >= 3  then _codes := _codes || 'streak_3'::text; end if;
        if _tot.streak >= 5  then _codes := _codes || 'streak_5'::text; end if;
        if _tot.rating >= 1200 then _codes := _codes || 'rating_1200'::text; end if;
        if _tot.rating >= 1500 then _codes := _codes || 'rating_1500'::text; end if;
        if _tot.kinds >= 5   then _codes := _codes || 'all_rounder'::text; end if;
        if _tot.sea >= 5     then _codes := _codes || 'sea_wolf'::text; end if;
        if _tot.party >= 10  then _codes := _codes || 'party_soul'::text; end if;
        if new.kind = 'chess' and _out = 'win' and new.state ->> 'why' = 'mate' then _codes := _codes || 'chess_mate'::text; end if;

        with want(code) as (select unnest(_codes)),
             ins as (
               insert into public.game_achievements (user_id, code, game_id)
               select _uid, code, new.id from want
               on conflict do nothing returning code)
        select coalesce(array_agg(code), '{}') into _new from ins;
      else
        _new := '{}';
      end if;

      insert into public.game_results (game_id, user_id, kind, outcome, counted, delta, rating, ach)
      values (new.id, _uid, new.kind, _out, _counted, _d, case when _rated then _newr end, _new)
      on conflict (game_id, user_id) do nothing;
    end loop;
  exception when others then
    -- статистика не должна мешать закончить игру
    raise warning 'game_finish_stats: %', sqlerrm;
  end;
  return new;
end $$;

drop trigger if exists game_finish_stats_trg on public.games;
create trigger game_finish_stats_trg
  before update of status on public.games
  for each row
  when (new.status = 'finished' and old.status is distinct from 'finished')
  execute function public.game_finish_stats();

-- ─────────────────── Таблица лидеров ────────────────────────────────────────
-- _kind: вид игры или пусто («все игры»: по числу побед). Возвращает до 50 игроков.
create or replace function public.game_leaderboard(_kind text default null, _limit int default 30)
returns table (place int, user_id uuid, display_name text, username text, avatar_url text, rating int, played int, won int)
language plpgsql stable security definer set search_path = public as $$
declare _lim int := least(greatest(coalesce(_limit, 30), 1), 50);
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if _kind is null or _kind = '' or _kind = 'all' then
    return query
      select (row_number() over (order by sum(s.won) desc, sum(s.played) asc, p.created_at))::int,
             p.id, p.display_name, p.username, p.avatar_url, null::int, sum(s.played)::int, sum(s.won)::int
        from public.game_stats s join public.profiles p on p.id = s.user_id
       group by p.id, p.display_name, p.username, p.avatar_url, p.created_at
      having sum(s.won) > 0
       order by 1 limit _lim;
  else
    return query
      select (row_number() over (order by s.rating desc nulls last, s.won desc, s.played asc, p.created_at))::int,
             p.id, p.display_name, p.username, p.avatar_url, s.rating, s.played, s.won
        from public.game_stats s join public.profiles p on p.id = s.user_id
       where s.kind = _kind and s.played > 0
       order by 1 limit _lim;
  end if;
end $$;

revoke all on function public.game_finish_stats() from public, anon, authenticated;
revoke all on function public.game_leaderboard(text, int) from public, anon;
grant execute on function public.game_leaderboard(text, int) to authenticated;
