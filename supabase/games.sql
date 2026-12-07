-- ════════════════════════════════════════════════════════════════════════════
--  AVYRON — игры в чате (крестики-нолики, морской бой, шахматы, UNO, дурак и другие)
--
--  Выполните этот файл целиком в Supabase → SQL Editor ПОСЛЕ остальных файлов.
--  Запускать можно сколько угодно раз — ничего не сломается.
--
--  Как это устроено:
--   • Игра — строка в таблице games, а в чат уходит обычное сообщение-карточка со ссылкой на неё.
--   • Все ходы проходят через функции ниже: сервер сам проверяет, чей ход, свободна ли клетка
--     и кто выиграл. Подделать ход или сходить за соперника с телефона нельзя.
--   • Читать игру могут только участники чата. Создавать: не больше 20 игр в час.
--   • Шахматы: все правила (ходы фигур, шах, мат, пат, рокировка, взятие на проходе, превращение
--     пешки, ничья по повторению и по 50 ходам) проверяет сервер. Список разрешённых ходов лежит в
--     самой игре, поэтому приложение лишь показывает подсказки, а нечестно сходить не получится.
--   • Карточная игра (до 6 человек): список игроков лежит в самой игре, а карты на руках и колода —
--     в таблице game_private, и каждый читает только свою строку. Сервер сам раздаёт карты, проверяет
--     каждый ход и тянет карты из колоды, поэтому подсмотреть чужие карты с телефона нельзя.
--   • Дурак (2–6 человек, подкидной, колода 36 карт): так же, карты на руках лежат в game_private, а все правила
--     (кто ходит, чем можно бить, что можно подкинуть, сколько карт на столе) проверяет сервер.
--   • Морской бой: расстановка кораблей каждого игрока хранится отдельно (таблица game_secrets) и
--     видна только ему самому. Сервер сам проверяет расстановку и сам говорит «мимо», «попал»,
--     «потопил», поэтому подсмотреть корабли соперника с телефона нельзя. Корабли обоих открываются
--     только когда игра закончилась.
-- ════════════════════════════════════════════════════════════════════════════

create table if not exists public.games (
  id         uuid primary key default gen_random_uuid(),
  chat_id    uuid not null references public.chats(id) on delete cascade,
  kind       text not null check (kind in ('tictactoe','battleship','chess','cards','quiz','mafia','react','race','pool','story','durak')),
  host_id    uuid not null references public.profiles(id) on delete cascade,
  guest_id   uuid references public.profiles(id) on delete cascade,
  status     text not null default 'waiting' check (status in ('waiting','playing','finished','cancelled')),
  turn       uuid references public.profiles(id) on delete set null,
  state      jsonb not null default '{}'::jsonb,
  winner     uuid references public.profiles(id) on delete set null,
  result     text check (result in ('win','draw','resign')),
  move_no    int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- для баз, где таблица уже создана раньше: расширить список видов игр
alter table public.games drop constraint if exists games_kind_check;
alter table public.games add constraint games_kind_check check (kind in ('tictactoe','battleship','chess','cards','quiz','mafia','react','race','pool','story','durak'));
create index if not exists games_chat_idx      on public.games (chat_id, created_at desc);
create index if not exists games_host_time_idx on public.games (host_id, created_at desc);

alter table public.games enable row level security;
drop policy if exists games_select on public.games;
create policy games_select on public.games for select to authenticated using (public.is_chat_member(chat_id));

-- Писать в таблицу напрямую нельзя никому: только через функции game_* ниже.
revoke all on public.games from anon, authenticated;
grant select on public.games to authenticated;

do $$
begin
  begin alter publication supabase_realtime add table public.games; exception when duplicate_object then null; end;
end $$;

-- Секретные расстановки кораблей: каждый видит только свою строку, писать можно только через game_place.
create table if not exists public.game_secrets (
  game_id uuid not null references public.games(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  ships   jsonb not null,
  primary key (game_id, user_id)
);
alter table public.game_secrets enable row level security;
drop policy if exists game_secrets_select on public.game_secrets;
create policy game_secrets_select on public.game_secrets for select to authenticated using (user_id = auth.uid());
revoke all on public.game_secrets from anon, authenticated;
grant select on public.game_secrets to authenticated;

-- ─────────────────── Правила крестиков-ноликов ──────────────────────────────

-- Выигрышная линия (номера клеток 0..8) или null. Поле — строка из 9 символов: X, O или точка.
create or replace function public.ttt_line(_b text)
returns int[] language plpgsql immutable set search_path = public as $$
declare
  _l int[];
  _lines int[] := array[[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
begin
  foreach _l slice 1 in array _lines loop
    if substr(_b, _l[1] + 1, 1) <> '.'
       and substr(_b, _l[1] + 1, 1) = substr(_b, _l[2] + 1, 1)
       and substr(_b, _l[2] + 1, 1) = substr(_b, _l[3] + 1, 1) then
      return _l;
    end if;
  end loop;
  return null;
end $$;

create or replace function public.game_initial_state(_kind text)
returns jsonb language plpgsql immutable set search_path = public as $$
declare
  _b text := public.chess_start_board();
begin
  if _kind = 'tictactoe' then
    return jsonb_build_object('b', '.........');
  elsif _kind = 'battleship' then
    -- h — поле хозяина, каким его видит соперник; g — поле гостя. «.» не стреляли, o мимо, x ранил, s потоплен
    return jsonb_build_object(
      'phase', 'placing',
      'ready', jsonb_build_object('h', false, 'g', false),
      'h', repeat('.', 100),
      'g', repeat('.', 100));
  elsif _kind = 'chess' then
    -- b доска, c права на рокировку, ep клетка для взятия на проходе (-1 нет), hm ходов без взятий и пешек,
    -- fm номер хода, lm разрешённые ходы того, чей сейчас ход, chk шах, rep сколько раз встречалась позиция
    return jsonb_build_object(
      'b', _b, 'c', 'KQkq', 'ep', -1, 'hm', 0, 'fm', 1,
      'lm', to_jsonb(public.chess_moves(_b, true, 'KQkq', -1)),
      'chk', false,
      'rep', jsonb_build_object(_b || ':w:KQkq:-1', 1));
  end if;
  return '{}'::jsonb;
end $$;

-- ─────────────────── Правила морского боя ───────────────────────────────────

-- Проверка расстановки. Поле 10×10, клетки 0..99 (ряд*10 + столбец). Флот: 1×4, 2×3, 3×2, 4×1.
-- Корабли прямые и не касаются друг друга, даже углами.
create or replace function public.bs_check_fleet(_ships jsonb)
returns void language plpgsql set search_path = public as $$
declare
  _owner int[] := array_fill(0, array[100]);
  _cnt   int[] := array[0, 0, 0, 0];
  _i int; _k int; _len int; _cells int[]; _c int; _h boolean; _v boolean;
  _r int; _col int; _dr int; _dc int; _nr int; _nc int; _o int; _n int;
begin
  if _ships is null or jsonb_typeof(_ships) <> 'array' or jsonb_array_length(_ships) <> 10 then
    raise exception 'Нужно расставить 10 кораблей' using errcode = 'P0001';
  end if;
  for _i in 0..9 loop
    if jsonb_typeof(_ships -> _i) <> 'array' or jsonb_array_length(_ships -> _i) not between 1 and 4 then
      raise exception 'Неверная расстановка кораблей' using errcode = 'P0001';
    end if;
    if exists (
      select 1 from jsonb_array_elements(_ships -> _i) x
      where jsonb_typeof(x) <> 'number'
         or case when jsonb_typeof(x) = 'number'
                 then ((x #>> '{}')::numeric <> trunc((x #>> '{}')::numeric) or (x #>> '{}')::numeric not between 0 and 99)
                 else true end
    ) then
      raise exception 'Неверная расстановка кораблей' using errcode = 'P0001';
    end if;
    _cells := array(select (x #>> '{}')::int from jsonb_array_elements(_ships -> _i) x order by 1);
    _len := array_length(_cells, 1);
    _h := true; _v := true;
    for _k in 2.._len loop
      if _cells[_k] <> _cells[_k - 1] + 1 or _cells[_k] / 10 <> _cells[1] / 10 then _h := false; end if;
      if _cells[_k] <> _cells[_k - 1] + 10 then _v := false; end if;
    end loop;
    if not (_h or _v) then
      raise exception 'Корабль должен стоять ровно, по прямой' using errcode = 'P0001';
    end if;
    foreach _c in array _cells loop
      if _owner[_c + 1] <> 0 then
        raise exception 'Корабли не могут стоять друг на друге' using errcode = 'P0001';
      end if;
      _owner[_c + 1] := _i + 1;
    end loop;
    _cnt[_len] := _cnt[_len] + 1;
  end loop;
  if _cnt <> array[4, 3, 2, 1] then
    raise exception 'Нужно: один четырёхпалубный, два трёхпалубных, три двухпалубных и четыре однопалубных' using errcode = 'P0001';
  end if;
  for _c in 0..99 loop
    _o := _owner[_c + 1];
    if _o = 0 then continue; end if;
    _r := _c / 10; _col := _c % 10;
    for _dr in -1..1 loop
      for _dc in -1..1 loop
        _nr := _r + _dr; _nc := _col + _dc;
        if (_dr = 0 and _dc = 0) or _nr < 0 or _nr > 9 or _nc < 0 or _nc > 9 then continue; end if;
        _n := _owner[_nr * 10 + _nc + 1];
        if _n <> 0 and _n <> _o then
          raise exception 'Корабли не должны касаться друг друга' using errcode = 'P0001';
        end if;
      end loop;
    end loop;
  end loop;
end $$;

-- Открыть корабли обоих игроков (когда игра закончилась).
create or replace function public.bs_reveal(_gid uuid, _host uuid, _guest uuid, _state jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare _fh jsonb; _fg jsonb;
begin
  select ships into _fh from public.game_secrets where game_id = _gid and user_id = _host;
  select ships into _fg from public.game_secrets where game_id = _gid and user_id = _guest;
  return _state || jsonb_strip_nulls(jsonb_build_object('fh', _fh, 'fg', _fg));
end $$;

-- ─────────────────── Правила шахмат ─────────────────────────────────────────
-- Доска — строка из 64 символов: ряд за рядом сверху вниз (клетка 0 = a8, 7 = h8, 56 = a1, 63 = h1).
-- Большие буквы — белые, маленькие — чёрные, точка — пусто. Белые (хозяин игры) ходят вверх по доске.
-- Ход кодируется числом «откуда * 64 + куда».

-- Атакует ли клетка _sq фигура цвета _by_white?
create or replace function public.chess_attacked(_b text, _sq int, _by_white boolean)
returns boolean language plpgsql immutable set search_path = public as $$
declare
  _r int := _sq / 8;
  _c int := _sq % 8;
  _wp text := case when _by_white then 'P' else 'p' end;
  _wn text := case when _by_white then 'N' else 'n' end;
  _wb text := case when _by_white then 'B' else 'b' end;
  _wr text := case when _by_white then 'R' else 'r' end;
  _wq text := case when _by_white then 'Q' else 'q' end;
  _wk text := case when _by_white then 'K' else 'k' end;
  _kn int[] := array[-2,-1, -2,1, -1,-2, -1,2, 1,-2, 1,2, 2,-1, 2,1];
  _pr int := case when _by_white then _r + 1 else _r - 1 end;
  _i int; _k int; _dr int; _dc int; _nr int; _nc int; _t text;
begin
  if _pr between 0 and 7 then
    if _c > 0 and substr(_b, _pr * 8 + (_c - 1) + 1, 1) = _wp then return true; end if;
    if _c < 7 and substr(_b, _pr * 8 + (_c + 1) + 1, 1) = _wp then return true; end if;
  end if;
  for _i in 0..7 loop
    _nr := _r + _kn[_i * 2 + 1]; _nc := _c + _kn[_i * 2 + 2];
    if _nr between 0 and 7 and _nc between 0 and 7 and substr(_b, _nr * 8 + _nc + 1, 1) = _wn then return true; end if;
  end loop;
  for _dr in -1..1 loop
    for _dc in -1..1 loop
      if _dr = 0 and _dc = 0 then continue; end if;
      _nr := _r + _dr; _nc := _c + _dc;
      if _nr between 0 and 7 and _nc between 0 and 7 and substr(_b, _nr * 8 + _nc + 1, 1) = _wk then return true; end if;
      for _k in 1..7 loop
        _nr := _r + _dr * _k; _nc := _c + _dc * _k;
        exit when _nr < 0 or _nr > 7 or _nc < 0 or _nc > 7;
        _t := substr(_b, _nr * 8 + _nc + 1, 1);
        if _t <> '.' then
          if _dr = 0 or _dc = 0 then
            if _t = _wr or _t = _wq then return true; end if;
          else
            if _t = _wb or _t = _wq then return true; end if;
          end if;
          exit;
        end if;
      end loop;
    end loop;
  end loop;
  return false;
end $$;

-- Поставить ход на доску (взятие на проходе, рокировка и превращение учтены). Законность не проверяет.
create or replace function public.chess_apply_board(_b text, _from int, _to int, _promo text, _ep int)
returns text language plpgsql immutable set search_path = public as $$
declare
  _orig text := substr(_b, _from + 1, 1);
  _p text := _orig;
  _nb text := _b;
  _fc int := _from % 8;
  _tc int := _to % 8;
  _row int := _from / 8;
begin
  _nb := overlay(_nb placing '.' from _from + 1 for 1);
  if upper(_orig) = 'P' and _tc <> _fc and substr(_b, _to + 1, 1) = '.' then
    _nb := overlay(_nb placing '.' from _row * 8 + _tc + 1 for 1);   -- взятие на проходе
  end if;
  if upper(_orig) = 'P' and (_to / 8 = 0 or _to / 8 = 7) then
    _p := case when _orig = 'P' then upper(coalesce(nullif(_promo, ''), 'q')) else lower(coalesce(nullif(_promo, ''), 'q')) end;
  end if;
  _nb := overlay(_nb placing _p from _to + 1 for 1);
  if upper(_orig) = 'K' and abs(_tc - _fc) = 2 then
    if _tc = 6 then
      _nb := overlay(_nb placing '.' from _row * 8 + 7 + 1 for 1);
      _nb := overlay(_nb placing case when _orig = 'K' then 'R' else 'r' end from _row * 8 + 5 + 1 for 1);
    else
      _nb := overlay(_nb placing '.' from _row * 8 + 0 + 1 for 1);
      _nb := overlay(_nb placing case when _orig = 'K' then 'R' else 'r' end from _row * 8 + 3 + 1 for 1);
    end if;
  end if;
  return _nb;
end $$;

-- Ход не оставляет собственного короля под шахом?
create or replace function public.chess_safe(_b text, _from int, _to int, _white boolean, _ep int)
returns boolean language plpgsql immutable set search_path = public as $$
declare
  _nb text := public.chess_apply_board(_b, _from, _to, 'q', _ep);
  _king int := position(case when _white then 'K' else 'k' end in _nb) - 1;
begin
  if _king < 0 then return false; end if;
  return not public.chess_attacked(_nb, _king, not _white);
end $$;

-- Что меняется после хода: доска, права на рокировку, клетка для взятия на проходе, необратимый ли ход.
create or replace function public.chess_step(
  _b text, _castle text, _ep int, _from int, _to int, _promo text,
  out nb text, out ncastle text, out nep int, out irrev boolean)
language plpgsql immutable set search_path = public as $$
declare
  _p text := substr(_b, _from + 1, 1);
  _cap text := substr(_b, _to + 1, 1);
begin
  nb := public.chess_apply_board(_b, _from, _to, _promo, _ep);
  ncastle := _castle;
  if _p = 'K' then ncastle := replace(replace(ncastle, 'K', ''), 'Q', ''); end if;
  if _p = 'k' then ncastle := replace(replace(ncastle, 'k', ''), 'q', ''); end if;
  if _from = 63 or _to = 63 then ncastle := replace(ncastle, 'K', ''); end if;
  if _from = 56 or _to = 56 then ncastle := replace(ncastle, 'Q', ''); end if;
  if _from = 7  or _to = 7  then ncastle := replace(ncastle, 'k', ''); end if;
  if _from = 0  or _to = 0  then ncastle := replace(ncastle, 'q', ''); end if;
  if ncastle = '' then ncastle := '-'; end if;
  nep := case when upper(_p) = 'P' and abs(_to - _from) = 16 then (_from + _to) / 2 else -1 end;
  irrev := upper(_p) = 'P' or _cap <> '.';
end $$;

-- Все разрешённые ходы стороны: массив чисел «откуда * 64 + куда» (превращение пешки — один ход на любую фигуру).
create or replace function public.chess_moves(_b text, _white boolean, _castle text, _ep int)
returns int[] language plpgsql immutable set search_path = public as $$
declare
  _out int[] := '{}';
  _kn int[] := array[-2,-1, -2,1, -1,-2, -1,2, 1,-2, 1,2, 2,-1, 2,1];
  _fwd int := case when _white then -1 else 1 end;
  _start int := case when _white then 6 else 1 end;
  _sq int; _p text; _u text; _r int; _c int; _nr int; _nc int; _to int; _t text; _i int; _k int; _dr int; _dc int;
  _row int; _diag boolean;
  _ck text := case when _white then 'K' else 'k' end;
  _cq text := case when _white then 'Q' else 'q' end;
  _rk text := case when _white then 'R' else 'r' end;
begin
  for _sq in 0..63 loop
    _p := substr(_b, _sq + 1, 1);
    if _p = '.' then continue; end if;
    if (_p = upper(_p)) <> _white then continue; end if;
    _u := upper(_p);
    _r := _sq / 8; _c := _sq % 8;

    if _u = 'P' then
      _nr := _r + _fwd;
      if _nr between 0 and 7 then
        _to := _nr * 8 + _c;
        if substr(_b, _to + 1, 1) = '.' then
          if public.chess_safe(_b, _sq, _to, _white, _ep) then _out := _out || (_sq * 64 + _to); end if;
          if _r = _start then
            _to := (_r + 2 * _fwd) * 8 + _c;
            if substr(_b, _to + 1, 1) = '.' and public.chess_safe(_b, _sq, _to, _white, _ep) then _out := _out || (_sq * 64 + _to); end if;
          end if;
        end if;
        for _dc in -1..1 by 2 loop
          _nc := _c + _dc;
          if _nc < 0 or _nc > 7 then continue; end if;
          _to := _nr * 8 + _nc;
          _t := substr(_b, _to + 1, 1);
          if (_t <> '.' and (_t = upper(_t)) <> _white) or (_t = '.' and _to = _ep) then
            if public.chess_safe(_b, _sq, _to, _white, _ep) then _out := _out || (_sq * 64 + _to); end if;
          end if;
        end loop;
      end if;

    elsif _u = 'N' then
      for _i in 0..7 loop
        _nr := _r + _kn[_i * 2 + 1]; _nc := _c + _kn[_i * 2 + 2];
        if _nr < 0 or _nr > 7 or _nc < 0 or _nc > 7 then continue; end if;
        _to := _nr * 8 + _nc;
        _t := substr(_b, _to + 1, 1);
        if (_t = '.' or (_t = upper(_t)) <> _white) and public.chess_safe(_b, _sq, _to, _white, _ep) then
          _out := _out || (_sq * 64 + _to);
        end if;
      end loop;

    elsif _u = 'K' then
      for _dr in -1..1 loop
        for _dc in -1..1 loop
          if _dr = 0 and _dc = 0 then continue; end if;
          _nr := _r + _dr; _nc := _c + _dc;
          if _nr < 0 or _nr > 7 or _nc < 0 or _nc > 7 then continue; end if;
          _to := _nr * 8 + _nc;
          _t := substr(_b, _to + 1, 1);
          if (_t = '.' or (_t = upper(_t)) <> _white) and public.chess_safe(_b, _sq, _to, _white, _ep) then
            _out := _out || (_sq * 64 + _to);
          end if;
        end loop;
      end loop;
      -- рокировка: король и ладья не ходили, между ними пусто, король не под шахом и не проходит через бой
      _row := case when _white then 7 else 0 end;
      if _sq = _row * 8 + 4 and not public.chess_attacked(_b, _sq, not _white) then
        if position(_ck in _castle) > 0
           and substr(_b, _row * 8 + 5 + 1, 1) = '.' and substr(_b, _row * 8 + 6 + 1, 1) = '.'
           and substr(_b, _row * 8 + 7 + 1, 1) = _rk
           and not public.chess_attacked(_b, _row * 8 + 5, not _white)
           and public.chess_safe(_b, _sq, _row * 8 + 6, _white, _ep) then
          _out := _out || (_sq * 64 + _row * 8 + 6);
        end if;
        if position(_cq in _castle) > 0
           and substr(_b, _row * 8 + 3 + 1, 1) = '.' and substr(_b, _row * 8 + 2 + 1, 1) = '.' and substr(_b, _row * 8 + 1 + 1, 1) = '.'
           and substr(_b, _row * 8 + 0 + 1, 1) = _rk
           and not public.chess_attacked(_b, _row * 8 + 3, not _white)
           and public.chess_safe(_b, _sq, _row * 8 + 2, _white, _ep) then
          _out := _out || (_sq * 64 + _row * 8 + 2);
        end if;
      end if;

    else  -- слон, ладья, ферзь
      for _dr in -1..1 loop
        for _dc in -1..1 loop
          if _dr = 0 and _dc = 0 then continue; end if;
          _diag := _dr <> 0 and _dc <> 0;
          if (_u = 'B' and not _diag) or (_u = 'R' and _diag) then continue; end if;
          for _k in 1..7 loop
            _nr := _r + _dr * _k; _nc := _c + _dc * _k;
            exit when _nr < 0 or _nr > 7 or _nc < 0 or _nc > 7;
            _to := _nr * 8 + _nc;
            _t := substr(_b, _to + 1, 1);
            if _t = '.' then
              if public.chess_safe(_b, _sq, _to, _white, _ep) then _out := _out || (_sq * 64 + _to); end if;
            else
              if (_t = upper(_t)) <> _white and public.chess_safe(_b, _sq, _to, _white, _ep) then
                _out := _out || (_sq * 64 + _to);
              end if;
              exit;
            end if;
          end loop;
        end loop;
      end loop;
    end if;
  end loop;
  return _out;
end $$;

-- Матовать нечем: остались только короли, либо короли и один конь или слон.
create or replace function public.chess_dead(_b text)
returns boolean language sql immutable set search_path = public as $$
  select regexp_replace(_b, '[.Kk]', '', 'g') in ('', 'B', 'b', 'N', 'n');
$$;

-- Начальная позиция. Ключ позиции нужен для ничьей при троекратном повторении.
create or replace function public.chess_start_board()
returns text language sql immutable as $$
  select 'rnbqkbnr' || 'pppppppp' || '........' || '........' || '........' || '........' || 'PPPPPPPP' || 'RNBQKBNR';
$$;

-- ─────────────────── Действия игроков ───────────────────────────────────────

-- Создать игру в чате. Возвращает её номер: дальше приложение кладёт в чат карточку.
create or replace function public.game_create(_chat uuid, _kind text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  _me   uuid := auth.uid();
  _type text;
  _id   uuid;
begin
  if _me is null then raise exception 'not authenticated'; end if;
  if _kind not in ('tictactoe', 'battleship', 'chess', 'cards', 'quiz', 'mafia', 'react', 'race', 'pool', 'story', 'durak') then
    raise exception 'Эта игра скоро появится' using errcode = 'P0001';
  end if;
  select type into _type from public.chats where id = _chat;
  if _type is null or not public.is_chat_member(_chat) then
    raise exception 'Нет доступа к чату' using errcode = 'P0001';
  end if;
  if _type in ('channel', 'saved') then
    raise exception 'В этом чате играть нельзя' using errcode = 'P0001';
  end if;
  if _kind = 'mafia' then
    if _type <> 'group' then
      raise exception 'Мафия — для группового чата: нужна компания от пяти человек' using errcode = 'P0001';
    end if;
    if (select count(*) from public.chat_members where chat_id = _chat) < 5 then
      raise exception 'В чате меньше пяти человек: для мафии нужно не меньше пяти' using errcode = 'P0001';
    end if;
  end if;
  if (select count(*) from public.games where host_id = _me and created_at > now() - interval '1 hour') >= 20 then
    raise exception 'Слишком много игр за час, попробуйте позже' using errcode = 'P0001';
  end if;
  if (select count(*) from public.games where host_id = _me and chat_id = _chat and status = 'waiting') >= 3 then
    raise exception 'В этом чате уже есть ваши игры, которые ждут соперника' using errcode = 'P0001';
  end if;
  if public.party_min(_kind) is not null then   -- игра для компании: в ней сразу записан создатель
    insert into public.games (chat_id, kind, host_id, state)
    values (_chat, _kind, _me, jsonb_build_object(
      'players', jsonb_build_array(_me), 'min', public.party_min(_kind),
      'max', case when _type = 'direct' then 2 else public.party_max(_kind) end))
    returning id into _id;
    return _id;
  end if;
  insert into public.games (chat_id, kind, host_id) values (_chat, _kind, _me) returning id into _id;
  return _id;
end $$;

-- Присоединиться к игре, которая ждёт соперника. Первым ходит тот, кто её создал (он играет крестиками).
create or replace function public.game_join(_id uuid)
returns public.games language plpgsql security definer set search_path = public as $$
declare
  _me uuid := auth.uid();
  _g  public.games;
begin
  if _me is null then raise exception 'not authenticated'; end if;
  select * into _g from public.games where id = _id for update;
  if not found or not public.is_chat_member(_g.chat_id) then
    raise exception 'Игра не найдена' using errcode = 'P0001';
  end if;
  if public.party_min(_g.kind) is not null then return public.party_join(_id); end if;
  if _g.guest_id = _me then return _g; end if;   -- повторное нажатие
  if _g.host_id = _me then
    raise exception 'Это ваша игра: дождитесь соперника' using errcode = 'P0001';
  end if;
  if _g.status <> 'waiting' then
    raise exception 'К этой игре уже нельзя присоединиться' using errcode = 'P0001';
  end if;
  update public.games
     set guest_id = _me, status = 'playing', turn = host_id,
         state = public.game_initial_state(kind), updated_at = now()
   where id = _id
   returning * into _g;
  return _g;
end $$;

-- Морской бой: сохранить свою расстановку. Когда готовы оба, начинается бой, первым стреляет хозяин игры.
create or replace function public.game_place(_id uuid, _ships jsonb)
returns public.games language plpgsql security definer set search_path = public as $$
declare
  _me    uuid := auth.uid();
  _g     public.games;
  _side  text;
  _ready jsonb;
begin
  if _me is null then raise exception 'not authenticated'; end if;
  select * into _g from public.games where id = _id for update;
  if not found or not public.is_chat_member(_g.chat_id) then
    raise exception 'Игра не найдена' using errcode = 'P0001';
  end if;
  if _g.kind <> 'battleship' then
    raise exception 'В этой игре корабли не нужны' using errcode = 'P0001';
  end if;
  if _me is distinct from _g.host_id and _me is distinct from _g.guest_id then
    raise exception 'Вы не участвуете в этой игре' using errcode = 'P0001';
  end if;
  if _g.status <> 'playing' or _g.state ->> 'phase' <> 'placing' then
    raise exception 'Расстановка уже закончилась' using errcode = 'P0001';
  end if;
  _side := case when _me = _g.host_id then 'h' else 'g' end;
  if (_g.state -> 'ready' ->> _side)::boolean then
    raise exception 'Вы уже готовы к бою' using errcode = 'P0001';
  end if;
  perform public.bs_check_fleet(_ships);

  insert into public.game_secrets (game_id, user_id, ships) values (_id, _me, _ships)
  on conflict (game_id, user_id) do update set ships = excluded.ships;

  _ready := jsonb_set(_g.state -> 'ready', array[_side], 'true'::jsonb);
  if (_ready ->> 'h')::boolean and (_ready ->> 'g')::boolean then
    update public.games
       set state = jsonb_set(jsonb_set(state, '{ready}', _ready), '{phase}', '"battle"'::jsonb),
           turn = host_id, move_no = move_no + 1, updated_at = now()
     where id = _id returning * into _g;
  else
    update public.games
       set state = jsonb_set(state, '{ready}', _ready), move_no = move_no + 1, updated_at = now()
     where id = _id returning * into _g;
  end if;
  return _g;
end $$;

-- Сделать ход. Крестики-нолики: {"cell": 0..8}. Морской бой: {"cell": 0..99} — выстрел по полю соперника.
create or replace function public.game_move(_id uuid, _move jsonb)
returns public.games language plpgsql security definer set search_path = public as $$
declare
  _me    uuid := auth.uid();
  _g     public.games;
  _other uuid;
  _num   numeric;
  _cell  int;
  _b     text;
  _mark  text;
  _line  int[];
  _key   text;
  _view  text;
  _fleet jsonb;
  _own   jsonb;
  _ship  jsonb;
  _res   text;
  _hit   boolean := false;
  _state jsonb;
  _i int; _c int; _dr int; _dc int; _nr int; _nc int; _idx int;
  _from int; _to int; _promo text; _white boolean; _piece text; _st record; _newlm int[]; _kingsq int;
  _chk boolean; _hm int; _fm int; _rep jsonb; _rkey text; _cnt int; _why text; _cap boolean; _san text;
begin
  if _me is null then raise exception 'not authenticated'; end if;
  select * into _g from public.games where id = _id for update;
  if not found or not public.is_chat_member(_g.chat_id) then
    raise exception 'Игра не найдена' using errcode = 'P0001';
  end if;
  if public.party_min(_g.kind) is not null then return public.party_move(_id, _move); end if;
  if _me is distinct from _g.host_id and _me is distinct from _g.guest_id then
    raise exception 'Вы не участвуете в этой игре' using errcode = 'P0001';
  end if;
  if _g.status = 'waiting' then
    raise exception 'Соперник ещё не присоединился' using errcode = 'P0001';
  end if;
  if _g.status <> 'playing' then
    raise exception 'Игра уже закончилась' using errcode = 'P0001';
  end if;
  if _g.kind = 'battleship' and _g.state ->> 'phase' <> 'battle' then
    raise exception 'Сначала нужно расставить корабли' using errcode = 'P0001';
  end if;
  if _g.turn is distinct from _me then
    raise exception 'Сейчас не ваш ход' using errcode = 'P0001';
  end if;
  _other := case when _me = _g.host_id then _g.guest_id else _g.host_id end;

  if _g.kind = 'tictactoe' then
    if _move is null or jsonb_typeof(_move) <> 'object' or coalesce(jsonb_typeof(_move -> 'cell'), '') <> 'number' then
      raise exception 'Некорректный ход' using errcode = 'P0001';
    end if;
    _num := (_move ->> 'cell')::numeric;
    if _num <> trunc(_num) or _num < 0 or _num > 8 then
      raise exception 'Некорректный ход' using errcode = 'P0001';
    end if;
    _cell := _num::int;
    _b := _g.state ->> 'b';
    if substr(_b, _cell + 1, 1) <> '.' then
      raise exception 'Эта клетка уже занята' using errcode = 'P0001';
    end if;
    _mark := case when _me = _g.host_id then 'X' else 'O' end;
    _b := overlay(_b placing _mark from _cell + 1 for 1);
    _line := public.ttt_line(_b);

    if _line is not null then
      update public.games
         set status = 'finished', winner = _me, result = 'win', turn = null,
             state = jsonb_build_object('b', _b, 'line', to_jsonb(_line)),
             move_no = move_no + 1, updated_at = now()
       where id = _id returning * into _g;
    elsif position('.' in _b) = 0 then
      update public.games
         set status = 'finished', winner = null, result = 'draw', turn = null,
             state = jsonb_build_object('b', _b),
             move_no = move_no + 1, updated_at = now()
       where id = _id returning * into _g;
    else
      update public.games
         set turn = _other, state = jsonb_build_object('b', _b),
             move_no = move_no + 1, updated_at = now()
       where id = _id returning * into _g;
    end if;
  elsif _g.kind = 'battleship' then
    if _move is null or jsonb_typeof(_move) <> 'object' or coalesce(jsonb_typeof(_move -> 'cell'), '') <> 'number' then
      raise exception 'Некорректный ход' using errcode = 'P0001';
    end if;
    _num := (_move ->> 'cell')::numeric;
    if _num <> trunc(_num) or _num < 0 or _num > 99 then
      raise exception 'Некорректный ход' using errcode = 'P0001';
    end if;
    _cell := _num::int;
    -- стреляем по полю соперника: хозяин по полю гостя (g), гость по полю хозяина (h)
    _key := case when _me = _g.host_id then 'g' else 'h' end;
    _view := _g.state ->> _key;
    if substr(_view, _cell + 1, 1) <> '.' then
      raise exception 'Сюда уже стреляли' using errcode = 'P0001';
    end if;
    select ships into _fleet from public.game_secrets where game_id = _id and user_id = _other;
    if _fleet is null then
      raise exception 'Соперник ещё не расставил корабли' using errcode = 'P0001';
    end if;
    for _i in 0..jsonb_array_length(_fleet) - 1 loop
      if (_fleet -> _i) @> to_jsonb(_cell) then
        _hit := true;
        _ship := _fleet -> _i;
        exit;
      end if;
    end loop;

    if not _hit then
      _view := overlay(_view placing 'o' from _cell + 1 for 1);
      _res := 'miss';
    else
      _view := overlay(_view placing 'x' from _cell + 1 for 1);
      _res := 'hit';
      if not exists (select 1 from jsonb_array_elements_text(_ship) e where substr(_view, e::int + 1, 1) <> 'x') then
        -- корабль потоплен: клетки помечаем, вокруг ставим «мимо» (там кораблей быть не может)
        _res := 'sunk';
        for _c in select e::int from jsonb_array_elements_text(_ship) e loop
          _view := overlay(_view placing 's' from _c + 1 for 1);
        end loop;
        for _c in select e::int from jsonb_array_elements_text(_ship) e loop
          for _dr in -1..1 loop
            for _dc in -1..1 loop
              _nr := _c / 10 + _dr; _nc := _c % 10 + _dc;
              if _nr < 0 or _nr > 9 or _nc < 0 or _nc > 9 then continue; end if;
              _idx := _nr * 10 + _nc;
              if substr(_view, _idx + 1, 1) = '.' then
                _view := overlay(_view placing 'o' from _idx + 1 for 1);
              end if;
            end loop;
          end loop;
        end loop;
      end if;
    end if;

    _state := jsonb_set(_g.state, array[_key], to_jsonb(_view));
    _state := jsonb_set(_state, '{last}', jsonb_build_object(
      'by', case when _me = _g.host_id then 'h' else 'g' end, 'cell', _cell, 'res', _res));

    if length(_view) - length(replace(_view, 's', '')) = 20 then
      _state := public.bs_reveal(_id, _g.host_id, _g.guest_id, _state);
      update public.games
         set status = 'finished', winner = _me, result = 'win', turn = null, state = _state,
             move_no = move_no + 1, updated_at = now()
       where id = _id returning * into _g;
    else
      -- попал или потопил — стреляешь ещё раз; промах — ход соперника
      update public.games
         set turn = case when _res = 'miss' then _other else _me end, state = _state,
             move_no = move_no + 1, updated_at = now()
       where id = _id returning * into _g;
    end if;
  elsif _g.kind = 'chess' then
    if _move is null or jsonb_typeof(_move) <> 'object'
       or coalesce(jsonb_typeof(_move -> 'from'), '') <> 'number' or coalesce(jsonb_typeof(_move -> 'to'), '') <> 'number' then
      raise exception 'Некорректный ход' using errcode = 'P0001';
    end if;
    _num := (_move ->> 'from')::numeric;
    if _num <> trunc(_num) or _num < 0 or _num > 63 then
      raise exception 'Некорректный ход' using errcode = 'P0001';
    end if;
    _from := _num::int;
    _num := (_move ->> 'to')::numeric;
    if _num <> trunc(_num) or _num < 0 or _num > 63 then
      raise exception 'Некорректный ход' using errcode = 'P0001';
    end if;
    _to := _num::int;
    _white := (_me = _g.host_id);
    -- разрешённые ходы посчитал сервер ещё после прошлого хода: ход вне списка — не ход
    if not ((_g.state -> 'lm') @> to_jsonb(_from * 64 + _to)) then
      raise exception 'Так ходить нельзя' using errcode = 'P0001';
    end if;
    _b := _g.state ->> 'b';
    _piece := substr(_b, _from + 1, 1);
    _promo := '';
    if upper(_piece) = 'P' and (_to / 8 = 0 or _to / 8 = 7) then
      _promo := lower(coalesce(_move ->> 'promo', ''));
      if _promo not in ('q', 'r', 'b', 'n') then
        raise exception 'Выберите, во что превратить пешку' using errcode = 'P0001';
      end if;
    end if;

    select * into _st from public.chess_step(_b, _g.state ->> 'c', (_g.state ->> 'ep')::int, _from, _to, _promo);
    _newlm := public.chess_moves(_st.nb, not _white, _st.ncastle, _st.nep);
    _kingsq := position(case when _white then 'k' else 'K' end in _st.nb) - 1;
    _chk := public.chess_attacked(_st.nb, _kingsq, _white);
    _hm := case when _st.irrev then 0 else (_g.state ->> 'hm')::int + 1 end;
    _fm := (_g.state ->> 'fm')::int + case when _white then 0 else 1 end;
    _rep := case when _st.irrev then '{}'::jsonb else coalesce(_g.state -> 'rep', '{}'::jsonb) end;
    _rkey := _st.nb || ':' || case when _white then 'b' else 'w' end || ':' || _st.ncastle || ':' || _st.nep::text;
    _cnt := coalesce((_rep ->> _rkey)::int, 0) + 1;
    _rep := jsonb_set(_rep, array[_rkey], to_jsonb(_cnt));

    _why := null;
    if coalesce(array_length(_newlm, 1), 0) = 0 then
      _why := case when _chk then 'mate' else 'stalemate' end;
    elsif public.chess_dead(_st.nb) then
      _why := 'material';
    elsif _hm >= 100 then
      _why := 'fifty';
    elsif _cnt >= 3 then
      _why := 'repetition';
    end if;

    -- запись хода в длинной нотации: Ng1-f3, e2-e4, Qd1xd8+, O-O, e7-e8=Q#
    _cap := substr(_b, _to + 1, 1) <> '.' or (upper(_piece) = 'P' and (_from % 8) <> (_to % 8));
    _san := case
              when upper(_piece) = 'K' and abs(_to - _from) = 2 then case when _to > _from then 'O-O' else 'O-O-O' end
              else (case when upper(_piece) = 'P' then '' else upper(_piece) end)
                   || chr(97 + _from % 8) || (8 - _from / 8)::text
                   || (case when _cap then 'x' else '-' end)
                   || chr(97 + _to % 8) || (8 - _to / 8)::text
                   || (case when _promo <> '' then '=' || upper(_promo) else '' end)
            end
            || (case when _why = 'mate' then '#' when _chk then '+' else '' end);

    -- предложение ничьей снимается любым ходом (его не приняли), поэтому в новое состояние оно не попадает
    _state := jsonb_build_object(
      'b', _st.nb, 'c', _st.ncastle, 'ep', _st.nep, 'hm', _hm, 'fm', _fm,
      'lm', to_jsonb(coalesce(_newlm, '{}'::int[])), 'chk', _chk, 'rep', _rep,
      'last', jsonb_build_object('f', _from, 't', _to),
      'mv', coalesce(_g.state -> 'mv', '[]'::jsonb) || to_jsonb(_san),
      'dn', coalesce(_g.state -> 'dn', '{}'::jsonb));

    if _why is null then
      update public.games
         set turn = _other, state = _state, move_no = move_no + 1, updated_at = now()
       where id = _id returning * into _g;
    elsif _why = 'mate' then
      update public.games
         set status = 'finished', winner = _me, result = 'win', turn = null,
             state = _state || jsonb_build_object('why', 'mate'), move_no = move_no + 1, updated_at = now()
       where id = _id returning * into _g;
    else
      update public.games
         set status = 'finished', winner = null, result = 'draw', turn = null,
             state = _state || jsonb_build_object('why', _why), move_no = move_no + 1, updated_at = now()
       where id = _id returning * into _g;
    end if;
  else
    raise exception 'Эта игра скоро появится' using errcode = 'P0001';
  end if;
  return _g;
end $$;

-- Шахматы: ничья по согласию.
--   offer   — предложить ничью (не больше трёх раз за партию с каждой стороны);
--   accept  — принять предложение соперника: партия заканчивается вничью;
--   decline — отклонить предложение соперника;
--   cancel  — забрать своё предложение.
-- Предложение лежит в state.dr (кто предложил); любой ход его снимает.
create or replace function public.game_draw(_id uuid, _action text)
returns public.games language plpgsql security definer set search_path = public as $$
declare
  _me    uuid := auth.uid();
  _g     public.games;
  _dr    text;
  _times int;
begin
  if _me is null then raise exception 'not authenticated'; end if;
  select * into _g from public.games where id = _id for update;
  if not found or not public.is_chat_member(_g.chat_id) then
    raise exception 'Игра не найдена' using errcode = 'P0001';
  end if;
  if _g.kind <> 'chess' then
    raise exception 'В этой игре ничью предлагать нельзя' using errcode = 'P0001';
  end if;
  if _me is distinct from _g.host_id and _me is distinct from _g.guest_id then
    raise exception 'Вы не участвуете в этой игре' using errcode = 'P0001';
  end if;
  if _g.status <> 'playing' then return _g; end if;
  _dr := _g.state ->> 'dr';

  if _action = 'offer' then
    if _dr is not null then
      if _dr = _me::text then return _g; end if;   -- повторное нажатие
      raise exception 'Соперник уже предложил ничью: примите её или отклоните' using errcode = 'P0001';
    end if;
    _times := coalesce((_g.state -> 'dn' ->> _me::text)::int, 0);
    if _times >= 3 then
      raise exception 'Ничью можно предложить не больше трёх раз за партию' using errcode = 'P0001';
    end if;
    update public.games
       set state = jsonb_set(jsonb_set(state, '{dr}', to_jsonb(_me::text)), '{dn}',
                             coalesce(state -> 'dn', '{}'::jsonb) || jsonb_build_object(_me::text, _times + 1)),
           move_no = move_no + 1, updated_at = now()
     where id = _id returning * into _g;
  elsif _action = 'accept' then
    if _dr is null or _dr = _me::text then
      raise exception 'Нет предложения ничьей от соперника' using errcode = 'P0001';
    end if;
    update public.games
       set status = 'finished', result = 'draw', winner = null, turn = null,
           state = (state - 'dr') || jsonb_build_object('why', 'agreed'),
           move_no = move_no + 1, updated_at = now()
     where id = _id returning * into _g;
  elsif _action in ('decline', 'cancel') then
    if _dr is null then return _g; end if;
    if (_action = 'decline' and _dr = _me::text) or (_action = 'cancel' and _dr <> _me::text) then
      raise exception 'Так сделать нельзя' using errcode = 'P0001';
    end if;
    update public.games
       set state = state - 'dr', move_no = move_no + 1, updated_at = now()
     where id = _id returning * into _g;
  else
    raise exception 'Неизвестное действие' using errcode = 'P0001';
  end if;
  return _g;
end $$;

-- Сдаться: победа достаётся сопернику.
create or replace function public.game_resign(_id uuid)
returns public.games language plpgsql security definer set search_path = public as $$
declare
  _me uuid := auth.uid();
  _g  public.games;
begin
  if _me is null then raise exception 'not authenticated'; end if;
  select * into _g from public.games where id = _id for update;
  if not found or not public.is_chat_member(_g.chat_id) then
    raise exception 'Игра не найдена' using errcode = 'P0001';
  end if;
  if public.party_min(_g.kind) is not null then return public.party_leave(_id); end if;
  if _me is distinct from _g.host_id and _me is distinct from _g.guest_id then
    raise exception 'Вы не участвуете в этой игре' using errcode = 'P0001';
  end if;
  if _g.status <> 'playing' then return _g; end if;
  update public.games
     set status = 'finished', result = 'resign', turn = null, updated_at = now(),
         move_no = move_no + 1,
         state = case when kind = 'battleship' then public.bs_reveal(id, host_id, guest_id, state) else state end,
         winner = case when _me = host_id then guest_id else host_id end
   where id = _id returning * into _g;
  return _g;
end $$;

-- Отменить свою игру, пока никто не присоединился.
create or replace function public.game_cancel(_id uuid)
returns public.games language plpgsql security definer set search_path = public as $$
declare
  _me uuid := auth.uid();
  _g  public.games;
begin
  if _me is null then raise exception 'not authenticated'; end if;
  select * into _g from public.games where id = _id for update;
  if not found or _g.host_id is distinct from _me then
    raise exception 'Игра не найдена' using errcode = 'P0001';
  end if;
  if _g.status <> 'waiting' then return _g; end if;
  update public.games set status = 'cancelled', turn = null, move_no = move_no + 1, updated_at = now()
   where id = _id returning * into _g;
  return _g;
end $$;

-- ─────────────────── Игры для компании (до 6 человек) ───────────────────────
-- В такой игре могут быть не двое, а до шести человек. Список игроков лежит в state.players
-- (первым идёт создатель). Всё тайное — карты на руках и колода — хранится в game_private,
-- и каждый читает только свою строку. Остальные видят лишь число карт у каждого.

create table if not exists public.game_private (
  game_id uuid not null references public.games(id) on delete cascade,
  who     text not null,                        -- id игрока или слово 'deck' (колода и сброс)
  data    jsonb not null default '{}'::jsonb,
  primary key (game_id, who)
);
alter table public.game_private enable row level security;
drop policy if exists game_private_select on public.game_private;
create policy game_private_select on public.game_private for select to authenticated using (who = auth.uid()::text);
revoke all on public.game_private from anon, authenticated;
grant select on public.game_private to authenticated;

-- Сколько нужно игроков. Пусто — игра на двоих, а не для компании.
create or replace function public.party_min(_kind text) returns int language sql immutable as $$
  select case _kind when 'cards' then 2 when 'quiz' then 2 when 'mafia' then 5 when 'react' then 2 when 'race' then 2 when 'pool' then 2 when 'story' then 2 when 'durak' then 2 else null end;
$$;
create or replace function public.party_max(_kind text) returns int language sql immutable as $$
  select case _kind when 'cards' then 6 when 'quiz' then 6 when 'mafia' then 12 when 'react' then 6 when 'race' then 6 when 'pool' then 2 when 'story' then 6 when 'durak' then 6 else null end;
$$;

-- Мелкие помощники: массивы из json (в том же порядке) и перемешивание.
create or replace function public.jarr_text(_j jsonb) returns text[] language sql immutable as $$
  select coalesce(array(select e from jsonb_array_elements_text(case when jsonb_typeof(_j) = 'array' then _j else '[]'::jsonb end) with ordinality t(e, i) order by i), '{}'::text[]);
$$;
create or replace function public.jarr_int(_j jsonb) returns int[] language sql immutable as $$
  select coalesce(array(select e::int from jsonb_array_elements_text(case when jsonb_typeof(_j) = 'array' then _j else '[]'::jsonb end) with ordinality t(e, i) order by i), '{}'::int[]);
$$;
create or replace function public.jarr_uuid(_j jsonb) returns uuid[] language sql immutable as $$
  select coalesce(array(select e::uuid from jsonb_array_elements_text(case when jsonb_typeof(_j) = 'array' then _j else '[]'::jsonb end) with ordinality t(e, i) order by i), '{}'::uuid[]);
$$;
create or replace function public.arr_shuffle(_a text[]) returns text[] language sql volatile as $$
  select coalesce(array(select c from unnest(_a) c order by random()), '{}'::text[]);
$$;
create or replace function public.arr_remove_one(_a text[], _c text) returns text[] language plpgsql immutable as $$
declare _p int := array_position(_a, _c);
begin
  if _p is null then return _a; end if;
  return coalesce(_a[1:_p - 1], '{}'::text[]) || coalesce(_a[_p + 1:], '{}'::text[]);
end $$;

-- ─────────────────── Правила карточной игры ─────────────────────────────────
-- Карта — две буквы: цвет R/Y/G/B (красный, жёлтый, зелёный, синий) или W (без цвета) и значение.
--   0–9 — числа, S — пропуск хода, V — разворот, D — «+2 и пропуск»,
--   WW — «Радуга» (выбор цвета), WF — «Шторм» (выбор цвета, +4 и пропуск), WX — «Обмен» (меняетесь руками с игроком).
-- В колоде 110 карт. Две «фишки» этой игры: можно класть число, которое на 1 больше или меньше верхнего
-- (цвет не важен), и можно класть сразу несколько карт с одним числом.

create or replace function public.uno_deck() returns text[] language sql immutable as $$
  select array_agg(c) from (
    select col || d::text as c from unnest(array['R','Y','G','B']) col, generate_series(0, 9) d
    union all
    select col || d::text from unnest(array['R','Y','G','B']) col, generate_series(1, 9) d
    union all
    select col || f from unnest(array['R','Y','G','B']) col, unnest(array['S','V','D']) f, generate_series(1, 2) k
    union all
    select 'W' || f from unnest(array['W','W','W','W','F','F','F','F','X','X']) f
  ) x;
$$;

-- Можно ли положить карту на верхнюю (с учётом выбранного цвета).
create or replace function public.uno_can(_top text, _color text, _card text)
returns boolean language plpgsql immutable as $$
declare cc text := left(_card, 1); cf text := right(_card, 1); tf text := right(_top, 1);
begin
  if cc = 'W' then return true; end if;
  if cc = _color then return true; end if;
  if cf = tf then return true; end if;                       -- то же число или тот же значок
  if cf ~ '^[0-9]$' and tf ~ '^[0-9]$' then
    if abs(cf::int - tf::int) = 1 then return true; end if;  -- соседнее число
  end if;
  return false;
end $$;

create or replace function public.uno_hand(_gid uuid, _uid uuid) returns text[]
language sql stable security definer set search_path = public as $$
  select public.jarr_text(data -> 'hand') from public.game_private where game_id = _gid and who = _uid::text;
$$;

create or replace function public.uno_put(_gid uuid, _uid uuid, _hand text[], _drew text) returns void
language sql security definer set search_path = public as $$
  insert into public.game_private (game_id, who, data)
  values (_gid, _uid::text, jsonb_build_object('hand', to_jsonb(_hand), 'drew', _drew))
  on conflict (game_id, who) do update set data = excluded.data;
$$;

create or replace function public.uno_deckn(_gid uuid) returns int
language sql stable security definer set search_path = public as $$
  select jsonb_array_length(data -> 'draw') from public.game_private where game_id = _gid and who = 'deck';
$$;

-- Взять карты из колоды; когда она кончилась, сброс перемешивается и становится новой колодой.
create or replace function public.uno_take(_gid uuid, _n int)
returns text[] language plpgsql security definer set search_path = public as $$
declare
  _d    jsonb;
  _draw text[];
  _disc text[];
  _out  text[] := '{}';
begin
  select data into _d from public.game_private where game_id = _gid and who = 'deck' for update;
  if _d is null then return _out; end if;
  _draw := public.jarr_text(_d -> 'draw');
  _disc := public.jarr_text(_d -> 'discard');
  while _n > 0 loop
    if cardinality(_draw) = 0 then
      exit when cardinality(_disc) = 0;
      _draw := public.arr_shuffle(_disc);
      _disc := '{}';
    end if;
    _out := _out || _draw[1];
    _draw := _draw[2:];
    _n := _n - 1;
  end loop;
  update public.game_private
     set data = jsonb_build_object('draw', to_jsonb(_draw), 'discard', to_jsonb(_disc))
   where game_id = _gid and who = 'deck';
  return _out;
end $$;

-- ─────────────────── Вход, старт, выход ─────────────────────────────────────

-- Раздать карты и начать игру. Первым ходит создатель.
create or replace function public.party_begin(_id uuid)
returns public.games language plpgsql security definer set search_path = public as $$
declare
  _g    public.games;
  _pl   uuid[];
  _n    int;
  _deck text[];
  _cnt  int[] := '{}';
  _c    text;
  _k    int;
begin
  select * into _g from public.games where id = _id for update;
  if not found then raise exception 'Игра не найдена' using errcode = 'P0001'; end if;
  _pl := public.jarr_uuid(_g.state -> 'players');
  _n := cardinality(_pl);
  if _g.kind = 'cards' then
    _deck := public.arr_shuffle(public.uno_deck());
    for _k in 1.._n loop
      perform public.uno_put(_g.id, _pl[_k], _deck[(_k - 1) * 7 + 1 : _k * 7], null);
      _cnt := _cnt || 7;
    end loop;
    _deck := _deck[_n * 7 + 1 :];
    loop   -- первая карта на столе — обычная числовая
      _c := _deck[1];
      _deck := _deck[2:];
      exit when right(_c, 1) ~ '^[0-9]$';
      _deck := _deck || _c;
    end loop;
    insert into public.game_private (game_id, who, data)
    values (_g.id, 'deck', jsonb_build_object('draw', to_jsonb(_deck), 'discard', '[]'::jsonb))
    on conflict (game_id, who) do update set data = excluded.data;
    update public.games
       set status = 'playing', turn = _pl[1], move_no = move_no + 1, updated_at = now(),
           state = state || jsonb_build_object('cnt', to_jsonb(_cnt), 'dir', 1, 'top', _c, 'color', left(_c, 1),
                                                'deckn', cardinality(_deck), 'drew', false)
     where id = _id returning * into _g;
  elsif _g.kind = 'quiz' then
    return public.quiz_begin(_id);
  elsif _g.kind = 'mafia' then
    return public.mafia_begin(_id);
  elsif _g.kind = 'react' then
    return public.react_begin(_id);
  elsif _g.kind = 'race' then
    return public.race_begin(_id);
  elsif _g.kind = 'pool' then
    return public.pool_begin(_id);
  elsif _g.kind = 'story' then
    return public.story_begin(_id);
  elsif _g.kind = 'durak' then
    return public.durak_begin(_id);
  else
    raise exception 'Эта игра скоро появится' using errcode = 'P0001';
  end if;
  return _g;
end $$;

-- Присоединиться к игре. Когда места закончились, игра начинается сама.
create or replace function public.party_join(_id uuid)
returns public.games language plpgsql security definer set search_path = public as $$
declare
  _me uuid := auth.uid();
  _g  public.games;
  _pl uuid[];
begin
  if _me is null then raise exception 'not authenticated'; end if;
  select * into _g from public.games where id = _id for update;
  if not found or not public.is_chat_member(_g.chat_id) then
    raise exception 'Игра не найдена' using errcode = 'P0001';
  end if;
  _pl := public.jarr_uuid(_g.state -> 'players');
  if _me = any(_pl) then return _g; end if;   -- повторное нажатие
  if _g.status <> 'waiting' then
    raise exception 'К этой игре уже нельзя присоединиться' using errcode = 'P0001';
  end if;
  if cardinality(_pl) >= (_g.state ->> 'max')::int then
    raise exception 'В игре уже все места заняты' using errcode = 'P0001';
  end if;
  update public.games
     set state = state || jsonb_build_object('players', to_jsonb(_pl || _me)), move_no = move_no + 1, updated_at = now()
   where id = _id returning * into _g;
  if cardinality(_pl) + 1 >= (_g.state ->> 'max')::int then
    return public.party_begin(_id);
  end if;
  return _g;
end $$;

-- Создатель нажимает «Начать», когда собралось достаточно игроков.
create or replace function public.party_start(_id uuid)
returns public.games language plpgsql security definer set search_path = public as $$
declare
  _me uuid := auth.uid();
  _g  public.games;
begin
  if _me is null then raise exception 'not authenticated'; end if;
  select * into _g from public.games where id = _id for update;
  if not found or not public.is_chat_member(_g.chat_id) then
    raise exception 'Игра не найдена' using errcode = 'P0001';
  end if;
  if _g.host_id is distinct from _me then
    raise exception 'Начать игру может только тот, кто её создал' using errcode = 'P0001';
  end if;
  if _g.status <> 'waiting' then return _g; end if;
  if cardinality(public.jarr_uuid(_g.state -> 'players')) < coalesce((_g.state ->> 'min')::int, 2) then
    raise exception 'Нужно больше игроков' using errcode = 'P0001';
  end if;
  return public.party_begin(_id);
end $$;

-- Убрать игрока из игры (вышел сам или его исключили за долгое молчание).
create or replace function public.party_remove(_id uuid, _uid uuid)
returns public.games language plpgsql security definer set search_path = public as $$
declare
  _g    public.games;
  _pl   uuid[];
  _pl2  uuid[];
  _n    int;
  _i    int;
  _cnt  int[];
  _dir  int;
  _hand text[];
  _nxt  uuid;
  _state jsonb;
begin
  select * into _g from public.games where id = _id for update;
  if not found then return null; end if;
  _pl := public.jarr_uuid(_g.state -> 'players');
  _n := cardinality(_pl);
  _i := array_position(_pl, _uid);
  if _i is null then return _g; end if;
  _pl2 := _pl[1:_i - 1] || _pl[_i + 1:];
  if _g.status = 'waiting' then
    if _uid = _g.host_id then
      raise exception 'Создатель не может выйти: отмените игру' using errcode = 'P0001';
    end if;
    update public.games
       set state = state || jsonb_build_object('players', to_jsonb(_pl2)), move_no = move_no + 1, updated_at = now()
     where id = _id returning * into _g;
    return _g;
  end if;
  if _g.status <> 'playing' then return _g; end if;
  if _g.kind = 'quiz' then return public.quiz_remove(_id, _uid); end if;
  if _g.kind = 'mafia' then return public.mafia_remove(_id, _uid); end if;
  if _g.kind = 'react' then return public.react_remove(_id, _uid); end if;
  if _g.kind = 'race' then return public.race_remove(_id, _uid); end if;
  if _g.kind = 'pool' then return public.pool_remove(_id, _uid); end if;
  if _g.kind = 'story' then return public.story_remove(_id, _uid); end if;
  if _g.kind = 'durak' then return public.durak_remove(_id, _uid); end if;

  _cnt := public.jarr_int(_g.state -> 'cnt');
  _cnt := _cnt[1:_i - 1] || _cnt[_i + 1:];
  _dir := (_g.state ->> 'dir')::int;
  _hand := coalesce(public.uno_hand(_g.id, _uid), '{}'::text[]);
  update public.game_private
     set data = jsonb_set(data, '{discard}', to_jsonb(public.jarr_text(data -> 'discard') || _hand))
   where game_id = _g.id and who = 'deck';
  delete from public.game_private where game_id = _g.id and who = _uid::text;
  _state := _g.state || jsonb_build_object('players', to_jsonb(_pl2), 'cnt', to_jsonb(_cnt), 'drew', false,
                                           'last', jsonb_build_object('by', _uid, 'act', 'left'));
  if cardinality(_pl2) < 2 then
    update public.games
       set status = 'finished', result = 'resign', winner = _pl2[1], turn = null,
           state = _state || jsonb_build_object('why', 'left'), move_no = move_no + 1, updated_at = now()
     where id = _id returning * into _g;
    return _g;
  end if;
  _nxt := case when _g.turn = _uid then _pl[((_i - 1 + _dir) % _n + _n) % _n + 1] else _g.turn end;
  update public.games
     set turn = _nxt, state = _state, move_no = move_no + 1, updated_at = now()
   where id = _id returning * into _g;
  return _g;
end $$;

create or replace function public.party_leave(_id uuid)
returns public.games language plpgsql security definer set search_path = public as $$
declare
  _me uuid := auth.uid();
  _g  public.games;
begin
  if _me is null then raise exception 'not authenticated'; end if;
  select * into _g from public.games where id = _id;
  if not found or not public.is_chat_member(_g.chat_id) then
    raise exception 'Игра не найдена' using errcode = 'P0001';
  end if;
  if not (_me = any(public.jarr_uuid(_g.state -> 'players'))) then
    raise exception 'Вы не участвуете в этой игре' using errcode = 'P0001';
  end if;
  return public.party_remove(_id, _me);
end $$;

-- Если игрок, чей сейчас ход, молчит больше полутора минут, любой другой игрок может его исключить.
create or replace function public.party_kick(_id uuid)
returns public.games language plpgsql security definer set search_path = public as $$
declare
  _me uuid := auth.uid();
  _g  public.games;
begin
  if _me is null then raise exception 'not authenticated'; end if;
  select * into _g from public.games where id = _id for update;
  if not found or not public.is_chat_member(_g.chat_id) then
    raise exception 'Игра не найдена' using errcode = 'P0001';
  end if;
  if not (_me = any(public.jarr_uuid(_g.state -> 'players'))) then
    raise exception 'Вы не участвуете в этой игре' using errcode = 'P0001';
  end if;
  if _g.status <> 'playing' or _g.turn is null then return _g; end if;
  if _g.turn = _me then
    raise exception 'Сейчас ваш ход' using errcode = 'P0001';
  end if;
  if _g.updated_at > now() - interval '90 seconds' then
    raise exception 'Игрок ещё может сходить: подождите' using errcode = 'P0001';
  end if;
  return public.party_remove(_id, _g.turn);
end $$;

-- Ход в карточной игре. Варианты:
--   {"act":"play","cards":["R5","B5"],"color":"G","target":"<id>"}  — положить карту или несколько с одним числом
--   {"act":"draw"}  — взять карту из колоды (если она подходит, ею можно сходить, иначе ход переходит)
--   {"act":"pass"}  — пропустить ход после взятой карты
create or replace function public.party_move(_id uuid, _move jsonb)
returns public.games language plpgsql security definer set search_path = public as $$
declare
  _me       uuid := auth.uid();
  _g        public.games;
  _pl       uuid[];
  _n        int;
  _i        int;
  _cnt      int[];
  _dir      int;
  _top      text;
  _color    text;
  _drew     boolean;
  _drewcard text;
  _act      text;
  _hand     text[];
  _tmp      text[];
  _cards    text[];
  _c        text;
  _last     text;
  _face     text;
  _newcolor text;
  _target   uuid;
  _ti       int;
  _steps    int := 1;
  _vi       int;
  _vh       text[];
  _got      text[];
  _nxt      int;
  _extra    int := 0;
  _state    jsonb;
begin
  if _me is null then raise exception 'not authenticated'; end if;
  select * into _g from public.games where id = _id for update;
  if not found or not public.is_chat_member(_g.chat_id) then
    raise exception 'Игра не найдена' using errcode = 'P0001';
  end if;
  _pl := public.jarr_uuid(_g.state -> 'players');
  _n := cardinality(_pl);
  _i := array_position(_pl, _me);
  if _i is null then raise exception 'Вы не участвуете в этой игре' using errcode = 'P0001'; end if;
  if _g.kind = 'quiz' then return public.quiz_move(_id, _move); end if;
  if _g.kind = 'mafia' then return public.mafia_move(_id, _move); end if;
  if _g.kind = 'react' then return public.react_move(_id, _move); end if;
  if _g.kind = 'race' then return public.race_move(_id, _move); end if;
  if _g.kind = 'pool' then return public.pool_move(_id, _move); end if;
  if _g.kind = 'story' then return public.story_move(_id, _move); end if;
  if _g.kind = 'durak' then return public.durak_move(_id, _move); end if;
  if _g.status = 'waiting' then raise exception 'Игра ещё не началась' using errcode = 'P0001'; end if;
  if _g.status <> 'playing' then raise exception 'Игра уже закончилась' using errcode = 'P0001'; end if;
  if _g.turn is distinct from _me then raise exception 'Сейчас не ваш ход' using errcode = 'P0001'; end if;
  if _g.kind <> 'cards' then raise exception 'Эта игра скоро появится' using errcode = 'P0001'; end if;
  if _move is null or jsonb_typeof(_move) <> 'object' then
    raise exception 'Некорректный ход' using errcode = 'P0001';
  end if;

  _cnt := public.jarr_int(_g.state -> 'cnt');
  _dir := (_g.state ->> 'dir')::int;
  _top := _g.state ->> 'top';
  _color := _g.state ->> 'color';
  _drew := coalesce((_g.state ->> 'drew')::boolean, false);
  _hand := coalesce(public.uno_hand(_g.id, _me), '{}'::text[]);
  _drewcard := (select data ->> 'drew' from public.game_private where game_id = _g.id and who = _me::text);
  _act := _move ->> 'act';

  -- ── взять карту ──
  if _act = 'draw' then
    if _drew then
      raise exception 'Вы уже взяли карту: сходите ею или пропустите ход' using errcode = 'P0001';
    end if;
    _got := public.uno_take(_g.id, 1);
    _nxt := ((_i - 1 + _dir) % _n + _n) % _n + 1;
    if cardinality(_got) = 0 then   -- карт больше нет нигде: ход просто переходит дальше
      update public.games
         set turn = _pl[_nxt], move_no = move_no + 1, updated_at = now(),
             state = _g.state || jsonb_build_object('last', jsonb_build_object('by', _me, 'act', 'draw', 'n', 0))
       where id = _id returning * into _g;
      return _g;
    end if;
    _hand := _hand || _got;
    _cnt[_i] := _cnt[_i] + 1;
    if public.uno_can(_top, _color, _got[1]) then
      perform public.uno_put(_g.id, _me, _hand, _got[1]);
      _drew := true;
      _nxt := _i;
    else
      perform public.uno_put(_g.id, _me, _hand, null);
      _drew := false;
    end if;
    update public.games
       set turn = _pl[_nxt], move_no = move_no + 1, updated_at = now(),
           state = _g.state || jsonb_build_object('cnt', to_jsonb(_cnt), 'deckn', public.uno_deckn(_g.id), 'drew', _drew,
                                                   'last', jsonb_build_object('by', _me, 'act', 'draw', 'n', 1))
     where id = _id returning * into _g;
    return _g;
  end if;

  -- ── пропустить ход после взятой карты ──
  if _act = 'pass' then
    if not _drew then
      raise exception 'Пропустить ход можно только после взятой карты' using errcode = 'P0001';
    end if;
    _nxt := ((_i - 1 + _dir) % _n + _n) % _n + 1;
    perform public.uno_put(_g.id, _me, _hand, null);
    update public.games
       set turn = _pl[_nxt], move_no = move_no + 1, updated_at = now(),
           state = _g.state || jsonb_build_object('drew', false, 'last', jsonb_build_object('by', _me, 'act', 'pass'))
     where id = _id returning * into _g;
    return _g;
  end if;

  if _act is distinct from 'play' then
    raise exception 'Некорректный ход' using errcode = 'P0001';
  end if;

  -- ── положить карту (или несколько) ──
  _cards := public.jarr_text(_move -> 'cards');
  if cardinality(_cards) < 1 or cardinality(_cards) > 4 then
    raise exception 'Некорректный ход' using errcode = 'P0001';
  end if;
  _tmp := _hand;
  foreach _c in array _cards loop
    if _c !~ '^([RYGB][0-9SVD]|W[WFX])$' then
      raise exception 'Некорректный ход' using errcode = 'P0001';
    end if;
    if array_position(_tmp, _c) is null then
      raise exception 'У вас нет такой карты' using errcode = 'P0001';
    end if;
    _tmp := public.arr_remove_one(_tmp, _c);
  end loop;
  if _drew and (cardinality(_cards) <> 1 or _cards[1] is distinct from _drewcard) then
    raise exception 'После взятой карты можно сходить только ею' using errcode = 'P0001';
  end if;
  if not public.uno_can(_top, _color, _cards[1]) then
    raise exception 'Эту карту сейчас нельзя положить' using errcode = 'P0001';
  end if;
  if cardinality(_cards) > 1 then
    foreach _c in array _cards loop
      if right(_c, 1) !~ '^[0-9]$' or right(_c, 1) <> right(_cards[1], 1) then
        raise exception 'Вместе можно класть только карты с одним и тем же числом' using errcode = 'P0001';
      end if;
    end loop;
  end if;
  _last := _cards[cardinality(_cards)];
  _face := right(_last, 1);
  _newcolor := left(_last, 1);
  if _newcolor = 'W' then
    _newcolor := upper(coalesce(_move ->> 'color', ''));
    if _newcolor not in ('R', 'Y', 'G', 'B') then
      raise exception 'Выберите цвет' using errcode = 'P0001';
    end if;
  end if;
  if _face = 'X' then
    if cardinality(_tmp) = 0 then
      raise exception 'Карту «Обмен» нельзя класть последней' using errcode = 'P0001';
    end if;
    begin
      _target := (_move ->> 'target')::uuid;
    exception when others then
      _target := null;
    end;
    _ti := array_position(_pl, _target);
    if _ti is null or _ti = _i then
      raise exception 'Выберите, с кем поменяться картами' using errcode = 'P0001';
    end if;
  end if;

  _hand := _tmp;
  -- прежняя верхняя карта и все карты комбо, кроме последней, уходят в сброс
  update public.game_private
     set data = jsonb_set(data, '{discard}',
                  to_jsonb(public.jarr_text(data -> 'discard') || _top || _cards[1:cardinality(_cards) - 1]))
   where game_id = _g.id and who = 'deck';

  if _face = 'S' then
    _steps := 2;
  elsif _face = 'V' then
    if _n = 2 then _steps := 2; else _dir := -_dir; end if;
  elsif _face in ('D', 'F') then
    _vi := ((_i - 1 + _dir) % _n + _n) % _n + 1;
    _extra := case when _face = 'D' then 2 else 4 end;
    _got := public.uno_take(_g.id, _extra);
    _vh := coalesce(public.uno_hand(_g.id, _pl[_vi]), '{}'::text[]) || _got;
    perform public.uno_put(_g.id, _pl[_vi], _vh, null);
    _cnt[_vi] := cardinality(_vh);
    _steps := 2;
  elsif _face = 'X' then
    _vh := coalesce(public.uno_hand(_g.id, _target), '{}'::text[]);
    perform public.uno_put(_g.id, _target, _hand, null);
    _cnt[_ti] := cardinality(_hand);
    _hand := _vh;
  end if;
  _cnt[_i] := cardinality(_hand);
  perform public.uno_put(_g.id, _me, _hand, null);
  _nxt := ((_i - 1 + _dir * _steps) % _n + _n) % _n + 1;

  _state := _g.state || jsonb_build_object(
    'cnt', to_jsonb(_cnt), 'dir', _dir, 'top', _last, 'color', _newcolor,
    'deckn', public.uno_deckn(_g.id), 'drew', false,
    'last', jsonb_build_object('by', _me, 'act', 'play', 'cards', to_jsonb(_cards), 'color', _newcolor,
                               'target', _target, 'extra', _extra));
  if cardinality(_hand) = 0 then
    update public.games
       set status = 'finished', result = 'win', winner = _me, turn = null,
           state = _state || jsonb_build_object('why', 'empty'), move_no = move_no + 1, updated_at = now()
     where id = _id returning * into _g;
  else
    update public.games
       set turn = _pl[_nxt], state = _state, move_no = move_no + 1, updated_at = now()
     where id = _id returning * into _g;
  end if;
  return _g;
end $$;

-- ─────────────────── Викторина ──────────────────────────────────────────────
-- До 6 игроков отвечают на 10 вопросов. Вопрос открыт для всех сразу, на ответ 20 секунд.
-- Верный ответ даёт 100 очков и до 50 за скорость; скорость считает сервер, а не телефон.
-- Какой вариант верный, знает только сервер (он лежит в game_private, строка 'deck'),
-- и показывает его всем, когда ответили все или вышло время.
--   state.ph  = 'ask'  — вопрос открыт; 'show' — показан верный ответ, ждём следующий вопрос
--   state.t0  — когда открыт вопрос (миллисекунды сервера), state.secs — сколько секунд на ответ
--   state.got — кто уже ответил; state.scores — очки по порядку игроков; state.nxt — когда следующий вопрос

create table if not exists public.quiz_questions (
  id  serial primary key,
  cat text not null,
  q   text not null unique,
  a   text[] not null check (cardinality(a) = 4)   -- первым записан верный ответ, при показе варианты перемешиваются
);
alter table public.quiz_questions enable row level security;
revoke all on public.quiz_questions from anon, authenticated;   -- читает только сервер

create or replace function public.quiz_ms() returns bigint language sql volatile as $$
  select floor(extract(epoch from clock_timestamp()) * 1000)::bigint;
$$;

-- Открыть вопрос номер _n: перемешать варианты и запомнить, какой из них верный.
create or replace function public.quiz_ask(_gid uuid, _n int)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  _deck jsonb;
  _qid  int;
  _row  public.quiz_questions;
  _perm int[];
  _opts text[] := '{}';
  _c    int := 0;
  _k    int;
begin
  select data into _deck from public.game_private where game_id = _gid and who = 'deck';
  _qid := (_deck -> 'qs' ->> (_n - 1))::int;
  select * into _row from public.quiz_questions where id = _qid;
  _perm := array(select i from generate_series(1, 4) i order by random());
  for _k in 1..4 loop
    _opts := _opts || _row.a[_perm[_k]];
    if _perm[_k] = 1 then _c := _k - 1; end if;
  end loop;
  update public.game_private
     set data = data || jsonb_build_object('c', _c, 'picks', '{}'::jsonb)
   where game_id = _gid and who = 'deck';
  return jsonb_build_object('t', _row.q, 'o', to_jsonb(_opts), 'k', _row.cat);
end $$;

-- Начало игры: выбрать 10 вопросов (не те, что были в последних играх этого чата) и открыть первый.
create or replace function public.quiz_begin(_id uuid)
returns public.games language plpgsql security definer set search_path = public as $$
declare
  _g      public.games;
  _pl     uuid[];
  _used   int[];
  _qs     int[];
  _scores int[] := '{}';
  _k      int;
  _q      jsonb;
begin
  select * into _g from public.games where id = _id for update;
  if not found then raise exception 'Игра не найдена' using errcode = 'P0001'; end if;
  _pl := public.jarr_uuid(_g.state -> 'players');
  select coalesce(array_agg(distinct x::int), '{}'::int[]) into _used from (
    select jsonb_array_elements_text(p.data -> 'qs') x
      from public.game_private p
     where p.who = 'deck'
       and p.game_id in (select id from public.games
                          where chat_id = _g.chat_id and kind = 'quiz' and id <> _g.id
                          order by created_at desc limit 5)
  ) u;
  _qs := array(select id from public.quiz_questions where id <> all (_used) order by random() limit 10);
  if cardinality(_qs) < 10 then
    _qs := array(select id from public.quiz_questions order by random() limit 10);
  end if;
  if cardinality(_qs) < 3 then raise exception 'Вопросы пока не загружены' using errcode = 'P0001'; end if;
  insert into public.game_private (game_id, who, data)
  values (_id, 'deck', jsonb_build_object('qs', to_jsonb(_qs), 'c', 0, 'picks', '{}'::jsonb))
  on conflict (game_id, who) do update set data = excluded.data;
  _q := public.quiz_ask(_id, 1);
  for _k in 1..cardinality(_pl) loop _scores := _scores || 0; end loop;
  update public.games
     set status = 'playing', turn = null, move_no = move_no + 1, updated_at = now(),
         state = state || jsonb_build_object('qn', 1, 'total', cardinality(_qs), 'secs', 20, 't0', public.quiz_ms(),
                                              'ph', 'ask', 'q', _q, 'scores', to_jsonb(_scores), 'got', '[]'::jsonb)
   where id = _id returning * into _g;
  return _g;
end $$;

-- Подвести итог вопроса: начислить очки, показать верный ответ. После последнего вопроса игра заканчивается.
create or replace function public.quiz_resolve(_id uuid)
returns public.games language plpgsql security definer set search_path = public as $$
declare
  _g      public.games;
  _pl     uuid[];
  _scores int[];
  _deck   jsonb;
  _c      int;
  _picks  jsonb;
  _secs   int;
  _k      int;
  _pk     jsonb;
  _gain   int;
  _gains  jsonb := '{}'::jsonb;
  _pickj  jsonb := '{}'::jsonb;
  _state  jsonb;
  _best   int;
  _tops   int;
begin
  select * into _g from public.games where id = _id for update;
  if not found or _g.status <> 'playing' or _g.state ->> 'ph' <> 'ask' then return _g; end if;
  _pl := public.jarr_uuid(_g.state -> 'players');
  _scores := public.jarr_int(_g.state -> 'scores');
  select data into _deck from public.game_private where game_id = _id and who = 'deck';
  _c := (_deck ->> 'c')::int;
  _picks := coalesce(_deck -> 'picks', '{}'::jsonb);
  _secs := (_g.state ->> 'secs')::int;
  for _k in 1..cardinality(_pl) loop
    _pk := _picks -> (_pl[_k]::text);
    _gain := 0;
    if _pk is not null then
      _pickj := _pickj || jsonb_build_object(_pl[_k]::text, (_pk ->> 'i')::int);
      if (_pk ->> 'i')::int = _c then
        _gain := 100 + round(50 * greatest(0, 1 - (_pk ->> 'ms')::numeric / (_secs * 1000)))::int;
      end if;
    end if;
    _scores[_k] := _scores[_k] + _gain;
    _gains := _gains || jsonb_build_object(_pl[_k]::text, _gain);
  end loop;
  _state := _g.state || jsonb_build_object(
    'ph', 'show', 'scores', to_jsonb(_scores), 'nxt', public.quiz_ms() + 4500,
    'show', jsonb_build_object('c', _c, 'picks', _pickj, 'gain', _gains));
  if (_g.state ->> 'qn')::int >= (_g.state ->> 'total')::int then
    select max(x) into _best from unnest(_scores) x;
    select count(*) into _tops from unnest(_scores) x where x = _best;
    update public.games
       set status = 'finished', turn = null, move_no = move_no + 1, updated_at = now(), state = _state,
           result = case when _tops > 1 then 'draw' else 'win' end,
           winner = case when _tops > 1 then null else _pl[array_position(_scores, _best)] end
     where id = _id returning * into _g;
  else
    update public.games set state = _state, move_no = move_no + 1, updated_at = now()
     where id = _id returning * into _g;
  end if;
  return _g;
end $$;

-- Если время вышло или пора показывать следующий вопрос, сделать это. Вызывать может любой игрок: сервер сам решает, пора ли.
create or replace function public.quiz_advance(_id uuid)
returns public.games language plpgsql security definer set search_path = public as $$
declare
  _g   public.games;
  _now bigint := public.quiz_ms();
  _n   int;
  _q   jsonb;
begin
  select * into _g from public.games where id = _id for update;
  if not found or _g.status <> 'playing' then return _g; end if;
  if _g.state ->> 'ph' = 'ask'
     and _now >= (_g.state ->> 't0')::bigint + (_g.state ->> 'secs')::int * 1000 + 1500 then   -- полторы секунды на дорогу ответа
    return public.quiz_resolve(_id);
  elsif _g.state ->> 'ph' = 'show' and _now >= (_g.state ->> 'nxt')::bigint then
    _n := (_g.state ->> 'qn')::int + 1;
    _q := public.quiz_ask(_id, _n);
    update public.games
       set move_no = move_no + 1, updated_at = now(),
           state = (state - 'show' - 'nxt') || jsonb_build_object('qn', _n, 't0', public.quiz_ms(), 'ph', 'ask', 'q', _q, 'got', '[]'::jsonb)
     where id = _id returning * into _g;
  end if;
  return _g;
end $$;

-- Действия игрока в викторине:
--   {"act":"answer","i":2}  — выбрать вариант (0–3)
--   {"act":"tick"}          — проверить, не пора ли подвести итог (телефоны шлют это, когда выходит время)
create or replace function public.quiz_move(_id uuid, _move jsonb)
returns public.games language plpgsql security definer set search_path = public as $$
declare
  _me  uuid := auth.uid();
  _g   public.games;
  _act text;
  _i   int;
  _got uuid[];
  _ms  bigint;
begin
  if _me is null then raise exception 'not authenticated'; end if;
  select * into _g from public.games where id = _id for update;
  if not found or not public.is_chat_member(_g.chat_id) then
    raise exception 'Игра не найдена' using errcode = 'P0001';
  end if;
  if not (_me = any(public.jarr_uuid(_g.state -> 'players'))) then
    raise exception 'Вы не участвуете в этой игре' using errcode = 'P0001';
  end if;
  if _g.status = 'waiting' then raise exception 'Игра ещё не началась' using errcode = 'P0001'; end if;
  if _g.status <> 'playing' then return _g; end if;
  _act := coalesce(_move ->> 'act', '');
  if _act not in ('answer', 'tick') then
    raise exception 'Неизвестное действие' using errcode = 'P0001';
  end if;
  _g := public.quiz_advance(_id);
  if _act = 'tick' or _g.status <> 'playing' then return _g; end if;

  if coalesce(_move ->> 'i', '') !~ '^[0-3]$' then
    raise exception 'Выберите вариант ответа' using errcode = 'P0001';
  end if;
  _i := (_move ->> 'i')::int;
  if _g.state ->> 'ph' <> 'ask' then return _g; end if;   -- опоздали: итог вопроса уже подведён
  _got := public.jarr_uuid(_g.state -> 'got');
  if _me = any(_got) then return _g; end if;               -- повторное нажатие
  _ms := least(public.quiz_ms() - (_g.state ->> 't0')::bigint, (_g.state ->> 'secs')::int * 1000);
  update public.game_private
     set data = jsonb_set(data, array['picks', _me::text], jsonb_build_object('i', _i, 'ms', greatest(_ms, 0)), true)
   where game_id = _id and who = 'deck';
  update public.games
     set state = state || jsonb_build_object('got', to_jsonb(_got || _me)), move_no = move_no + 1, updated_at = now()
   where id = _id returning * into _g;
  if cardinality(_got) + 1 >= cardinality(public.jarr_uuid(_g.state -> 'players')) then
    return public.quiz_resolve(_id);
  end if;
  return _g;
end $$;

-- Игрок вышел или исключён: убрать его из таблицы очков. Остался один — он побеждает.
create or replace function public.quiz_remove(_id uuid, _uid uuid)
returns public.games language plpgsql security definer set search_path = public as $$
declare
  _g      public.games;
  _pl     uuid[];
  _pl2    uuid[];
  _i      int;
  _scores int[];
  _got    uuid[];
  _state  jsonb;
begin
  select * into _g from public.games where id = _id for update;
  if not found then return null; end if;
  _pl := public.jarr_uuid(_g.state -> 'players');
  _i := array_position(_pl, _uid);
  if _i is null then return _g; end if;
  _pl2 := _pl[1:_i - 1] || _pl[_i + 1:];
  _scores := public.jarr_int(_g.state -> 'scores');
  _scores := _scores[1:_i - 1] || _scores[_i + 1:];
  _got := array_remove(public.jarr_uuid(_g.state -> 'got'), _uid);
  update public.game_private set data = jsonb_set(data, '{picks}', coalesce(data -> 'picks', '{}'::jsonb) - (_uid::text))
   where game_id = _id and who = 'deck';
  _state := _g.state || jsonb_build_object('players', to_jsonb(_pl2), 'scores', to_jsonb(_scores), 'got', to_jsonb(_got));
  if cardinality(_pl2) < 2 then
    update public.games
       set status = 'finished', result = 'resign', winner = _pl2[1], turn = null,
           state = _state || jsonb_build_object('why', 'left'), move_no = move_no + 1, updated_at = now()
     where id = _id returning * into _g;
    return _g;
  end if;
  update public.games set state = _state, move_no = move_no + 1, updated_at = now()
   where id = _id returning * into _g;
  if _g.state ->> 'ph' = 'ask' and cardinality(_got) >= cardinality(_pl2) then
    return public.quiz_resolve(_id);
  end if;
  return _g;
end $$;

revoke all on function public.quiz_ms(), public.quiz_ask(uuid, int), public.quiz_begin(uuid), public.quiz_resolve(uuid),
  public.quiz_advance(uuid), public.quiz_move(uuid, jsonb), public.quiz_remove(uuid, uuid) from public, anon, authenticated;

-- ─────────────────── Мафия ──────────────────────────────────────────────────
-- От 5 до 12 игроков в групповом чате. Роли раздаёт сервер, каждый видит только свою (game_private).
-- Роли: мафия (1–3 человека), доктор, шериф, остальные — мирные.
--   state.ph  = 'night' — ночь: мафия выбирает жертву, доктор — кого спасти, шериф — кого проверить
--               'dawn'  — утро: показываем, кто погиб ночью
--               'day'   — день: все живые голосуют, кого исключить (обсуждение идёт в самом чате)
--               'dusk'  — вечер: показываем итог голосования
--               'end'   — игра окончена: роли всех открыты (state.roles), победитель в state.win
--   state.rn  — номер круга; state.t0 и state.secs — когда началась фаза и сколько она длится; state.nxt — когда кончится показ
--   state.dead — выбывшие (погибли, исключены или вышли), state.rev — их роли (открываются, когда игрок выбыл)
--   state.got — кто уже проголосовал днём; state.idle — сколько фаз подряд никто ничего не делал (три — и игра закончится ничьёй)
-- Тайное лежит в game_private. У игрока: роль, напарники (у мафии), его выбор и то, что он узнал (у шерифа).
-- В строке 'deck': кто какую роль носит, ночные выборы и голоса. Её не читает никто, кроме сервера.

create or replace function public.mafia_alive(_g public.games) returns uuid[] language sql stable as $$
  select coalesce(array(select p from unnest(public.jarr_uuid(_g.state -> 'players')) p
                         where p <> all (public.jarr_uuid(_g.state -> 'dead'))), '{}'::uuid[]);
$$;

-- Кто победил среди живых: 'town', 'mafia' или пусто, если игра продолжается.
create or replace function public.mafia_win(_alive uuid[], _roles jsonb) returns text language plpgsql immutable as $$
declare _m int; _t int := cardinality(_alive);
begin
  select count(*) into _m from unnest(_alive) p where _roles ->> p::text = 'mafia';
  if _m = 0 then return 'town'; end if;
  if _m * 2 >= _t then return 'mafia'; end if;    -- мафии не меньше, чем остальных
  return null;
end $$;

create or replace function public.mafia_finish(_id uuid, _win text, _state jsonb)
returns public.games language plpgsql security definer set search_path = public as $$
declare _g public.games; _roles jsonb;
begin
  select data -> 'roles' into _roles from public.game_private where game_id = _id and who = 'deck';
  update public.games
     set status = 'finished', result = case when _win = 'draw' then 'draw' else 'win' end, winner = null, turn = null,
         state = (_state - 'fresh' - 'nxt') || jsonb_build_object('ph', 'end', 'win', _win, 'roles', _roles),
         move_no = move_no + 1, updated_at = now()
   where id = _id returning * into _g;
  return _g;
end $$;

-- Раздать роли и начать первую ночь.
create or replace function public.mafia_begin(_id uuid)
returns public.games language plpgsql security definer set search_path = public as $$
declare
  _g     public.games;
  _pl    uuid[];
  _n     int;
  _m     int;
  _roles text[];
  _mates uuid[] := '{}';
  _map   jsonb := '{}'::jsonb;
  _k     int;
begin
  select * into _g from public.games where id = _id for update;
  if not found then raise exception 'Игра не найдена' using errcode = 'P0001'; end if;
  _pl := public.jarr_uuid(_g.state -> 'players');
  _n := cardinality(_pl);
  if _n < 5 then raise exception 'Для мафии нужно не меньше пяти игроков' using errcode = 'P0001'; end if;
  _m := case when _n <= 6 then 1 when _n <= 9 then 2 else 3 end;
  _roles := public.arr_shuffle(array_fill('mafia'::text, array[_m]) || array['doctor', 'sheriff'] || array_fill('town'::text, array[_n - _m - 2]));
  for _k in 1.._n loop
    if _roles[_k] = 'mafia' then _mates := _mates || _pl[_k]; end if;
    _map := _map || jsonb_build_object(_pl[_k]::text, _roles[_k]);
  end loop;
  for _k in 1.._n loop
    insert into public.game_private (game_id, who, data)
    values (_id, _pl[_k]::text, jsonb_build_object(
      'role', _roles[_k],
      'mates', case when _roles[_k] = 'mafia' then to_jsonb(_mates) else '[]'::jsonb end,
      'mp', '{}'::jsonb, 'checks', '{}'::jsonb, 'last', null, 'act', 0, 'pick', null))
    on conflict (game_id, who) do update set data = excluded.data;
  end loop;
  insert into public.game_private (game_id, who, data)
  values (_id, 'deck', jsonb_build_object('roles', _map, 'm', '{}'::jsonb, 'd', null, 's', null, 'v', '{}'::jsonb))
  on conflict (game_id, who) do update set data = excluded.data;
  update public.games
     set status = 'playing', turn = null, move_no = move_no + 1, updated_at = now(),
         state = state || jsonb_build_object('ph', 'night', 'rn', 1, 't0', public.quiz_ms(), 'secs', 45,
                                              'dead', '[]'::jsonb, 'rev', '{}'::jsonb, 'got', '[]'::jsonb, 'idle', 0,
                                              'mafia', _m, 'fresh', true, 'm0', move_no + 1)
   where id = _id returning * into _g;
  return _g;
end $$;

-- Конец ночи: мафия убивает, если доктор не спас; наступает утро.
create or replace function public.mafia_night_resolve(_id uuid)
returns public.games language plpgsql security definer set search_path = public as $$
declare
  _g     public.games;
  _deck  jsonb;
  _roles jsonb;
  _alive uuid[];
  _kill  uuid;
  _heal  text;
  _acted boolean;
  _idle  int;
  _dead  jsonb;
  _rev   jsonb;
  _state jsonb;
  _win   text;
begin
  select * into _g from public.games where id = _id for update;
  if not found or _g.status <> 'playing' or _g.state ->> 'ph' <> 'night' then return _g; end if;
  select data into _deck from public.game_private where game_id = _id and who = 'deck';
  _roles := _deck -> 'roles';
  _alive := public.mafia_alive(_g);
  -- жертва: за кого проголосовало больше мафиози; при равенстве выбираем случайного из лидеров
  select x.t into _kill from (
    select v.value::uuid as t, count(*) as c
      from jsonb_each_text(coalesce(_deck -> 'm', '{}'::jsonb)) v
     where v.key::uuid = any (_alive) and _roles ->> v.key = 'mafia' and v.value::uuid = any (_alive)
     group by 1
     order by c desc, random() limit 1
  ) x;
  _heal := _deck ->> 'd';
  _acted := coalesce(_deck -> 'm', '{}'::jsonb) <> '{}'::jsonb or _heal is not null or (_deck ->> 's') is not null;
  if _kill is not null and _heal is not null and _kill::text = _heal then _kill := null; end if;   -- доктор спас
  -- доктор помнит, кого лечил: две ночи подряд одного и того же нельзя
  update public.game_private set data = jsonb_set(data, '{last}', coalesce(to_jsonb(_heal), 'null'::jsonb))
   where game_id = _id and who <> 'deck' and data ->> 'role' = 'doctor';
  update public.game_private set data = jsonb_set(data, '{mp}', '{}'::jsonb)
   where game_id = _id and who <> 'deck';
  update public.game_private set data = data || jsonb_build_object('m', '{}'::jsonb, 'd', null, 's', null)
   where game_id = _id and who = 'deck';

  _dead := coalesce(_g.state -> 'dead', '[]'::jsonb);
  _rev := coalesce(_g.state -> 'rev', '{}'::jsonb);
  if _kill is not null then
    _dead := _dead || to_jsonb(_kill::text);
    _rev := _rev || jsonb_build_object(_kill::text, _roles ->> _kill::text);
    _alive := array_remove(_alive, _kill);
  end if;
  _idle := case when _acted then 0 else coalesce((_g.state ->> 'idle')::int, 0) + 1 end;
  _state := (_g.state - 'fresh') || jsonb_build_object('dead', _dead, 'rev', _rev, 'idle', _idle, 'ph', 'dawn',
              'nxt', public.quiz_ms() + 6000, 'night', jsonb_build_object('out', _kill));
  _win := public.mafia_win(_alive, _roles);
  if _win is null and _idle >= 3 then _win := 'draw'; end if;
  if _win is not null then return public.mafia_finish(_id, _win, _state); end if;
  update public.games set state = _state, move_no = move_no + 1, updated_at = now()
   where id = _id returning * into _g;
  return _g;
end $$;

-- Конец дня: исключаем того, за кого проголосовало больше всех (при равенстве или «пропуске» не исключаем никого).
create or replace function public.mafia_day_resolve(_id uuid)
returns public.games language plpgsql security definer set search_path = public as $$
declare
  _g     public.games;
  _deck  jsonb;
  _roles jsonb;
  _alive uuid[];
  _votes jsonb;
  _out   uuid;
  _top   int;
  _ties  int;
  _skip  int;
  _idle  int;
  _dead  jsonb;
  _rev   jsonb;
  _state jsonb;
  _win   text;
begin
  select * into _g from public.games where id = _id for update;
  if not found or _g.status <> 'playing' or _g.state ->> 'ph' <> 'day' then return _g; end if;
  select data into _deck from public.game_private where game_id = _id and who = 'deck';
  _roles := _deck -> 'roles';
  _alive := public.mafia_alive(_g);
  -- в счёт идут только голоса живых за живых (или «пропуск»)
  select coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb) into _votes
    from jsonb_each_text(coalesce(_deck -> 'v', '{}'::jsonb)) e
   where e.key::uuid = any (_alive)
     and case when e.value = 'skip' then true else e.value::uuid = any (_alive) end;
  select count(*) into _skip from jsonb_each_text(_votes) e where e.value = 'skip';
  with t as (select e.value::uuid as tgt, count(*) as c from jsonb_each_text(_votes) e where e.value <> 'skip' group by 1)
  select (select tgt from t order by c desc limit 1), (select max(c) from t), (select count(*) from t where c = (select max(c) from t))
    into _out, _top, _ties;
  if _top is null or _ties > 1 or coalesce(_skip, 0) >= _top then _out := null; end if;

  _dead := coalesce(_g.state -> 'dead', '[]'::jsonb);
  _rev := coalesce(_g.state -> 'rev', '{}'::jsonb);
  if _out is not null then
    _dead := _dead || to_jsonb(_out::text);
    _rev := _rev || jsonb_build_object(_out::text, _roles ->> _out::text);
    _alive := array_remove(_alive, _out);
  end if;
  _idle := case when _votes <> '{}'::jsonb then 0 else coalesce((_g.state ->> 'idle')::int, 0) + 1 end;
  update public.game_private set data = data || jsonb_build_object('v', '{}'::jsonb) where game_id = _id and who = 'deck';
  _state := _g.state || jsonb_build_object('dead', _dead, 'rev', _rev, 'idle', _idle, 'ph', 'dusk',
              'nxt', public.quiz_ms() + 7000, 'day', jsonb_build_object('out', _out, 'votes', _votes));
  _win := public.mafia_win(_alive, _roles);
  if _win is null and _idle >= 3 then _win := 'draw'; end if;
  if _win is not null then return public.mafia_finish(_id, _win, _state); end if;
  update public.games set state = _state, move_no = move_no + 1, updated_at = now()
   where id = _id returning * into _g;
  return _g;
end $$;

-- Время: если фаза закончилась, перейти к следующей. Вызывать может любой игрок, сервер сам решает, пора ли.
create or replace function public.mafia_advance(_id uuid)
returns public.games language plpgsql security definer set search_path = public as $$
declare
  _g   public.games;
  _now bigint := public.quiz_ms();
  _ph  text;
begin
  select * into _g from public.games where id = _id for update;
  if not found or _g.status <> 'playing' then return _g; end if;
  _ph := _g.state ->> 'ph';
  if _ph = 'night' and _now >= (_g.state ->> 't0')::bigint + (_g.state ->> 'secs')::int * 1000 + 1500 then
    return public.mafia_night_resolve(_id);
  elsif _ph = 'day' and _now >= (_g.state ->> 't0')::bigint + (_g.state ->> 'secs')::int * 1000 + 1500 then
    return public.mafia_day_resolve(_id);
  elsif _ph = 'dawn' and _now >= (_g.state ->> 'nxt')::bigint then
    update public.games
       set move_no = move_no + 1, updated_at = now(),
           state = (state - 'nxt') || jsonb_build_object('ph', 'day', 't0', _now, 'secs', 120, 'got', '[]'::jsonb)
     where id = _id returning * into _g;
  elsif _ph = 'dusk' and _now >= (_g.state ->> 'nxt')::bigint then
    update public.games
       set move_no = move_no + 1, updated_at = now(),
           state = (state - 'nxt' - 'day' - 'night') || jsonb_build_object('ph', 'night', 'rn', (state ->> 'rn')::int + 1, 't0', _now, 'secs', 45, 'got', '[]'::jsonb)
     where id = _id returning * into _g;
  end if;
  return _g;
end $$;

-- Все, кому нужно, уже сделали ход? Тогда фаза заканчивается сразу, не дожидаясь времени.
create or replace function public.mafia_progress(_id uuid)
returns public.games language plpgsql security definer set search_path = public as $$
declare
  _g     public.games;
  _deck  jsonb;
  _roles jsonb;
  _alive uuid[];
  _ph    text;
  _p     uuid;
  _r     text;
begin
  select * into _g from public.games where id = _id for update;
  if not found or _g.status <> 'playing' then return _g; end if;
  _ph := _g.state ->> 'ph';
  select data into _deck from public.game_private where game_id = _id and who = 'deck';
  _roles := _deck -> 'roles';
  _alive := public.mafia_alive(_g);
  if _ph = 'night' then
    foreach _p in array _alive loop
      _r := _roles ->> _p::text;
      if _r = 'mafia' and not jsonb_exists(coalesce(_deck -> 'm', '{}'::jsonb), _p::text) then return _g; end if;
      if _r = 'doctor' and (_deck ->> 'd') is null then return _g; end if;
      if _r = 'sheriff' and (_deck ->> 's') is null then return _g; end if;
    end loop;
    return public.mafia_night_resolve(_id);
  elsif _ph = 'day' then
    foreach _p in array _alive loop
      if not jsonb_exists(coalesce(_deck -> 'v', '{}'::jsonb), _p::text) then return _g; end if;
    end loop;
    return public.mafia_day_resolve(_id);
  end if;
  return _g;
end $$;

-- Действия игрока в мафии:
--   {"act":"night","target":"<id>"}        — ночью: мафия выбирает жертву, доктор — кого лечить, шериф — кого проверить
--   {"act":"vote","target":"<id>|skip"}    — днём: голос за исключение или «пропустить»
--   {"act":"tick"}                          — проверить, не пора ли перейти к следующей фазе
create or replace function public.mafia_move(_id uuid, _move jsonb)
returns public.games language plpgsql security definer set search_path = public as $$
declare
  _me    uuid := auth.uid();
  _g     public.games;
  _act   text;
  _deck  jsonb;
  _alive uuid[];
  _role  text;
  _tg    text;
  _t     uuid;
  _last  text;
  _rn    int;
begin
  if _me is null then raise exception 'not authenticated'; end if;
  select * into _g from public.games where id = _id for update;
  if not found or not public.is_chat_member(_g.chat_id) then
    raise exception 'Игра не найдена' using errcode = 'P0001';
  end if;
  if not (_me = any(public.jarr_uuid(_g.state -> 'players'))) then
    raise exception 'Вы не участвуете в этой игре' using errcode = 'P0001';
  end if;
  if _g.status = 'waiting' then raise exception 'Игра ещё не началась' using errcode = 'P0001'; end if;
  if _g.status <> 'playing' then return _g; end if;
  _act := coalesce(_move ->> 'act', '');
  if _act not in ('night', 'vote', 'tick') then
    raise exception 'Неизвестное действие' using errcode = 'P0001';
  end if;
  _g := public.mafia_advance(_id);
  if _act = 'tick' or _g.status <> 'playing' then return _g; end if;

  _alive := public.mafia_alive(_g);
  if _me <> all (_alive) then raise exception 'Вы выбыли из игры: теперь вы наблюдаете' using errcode = 'P0001'; end if;
  select data into _deck from public.game_private where game_id = _id and who = 'deck';
  _role := _deck -> 'roles' ->> _me::text;
  _tg := _move ->> 'target';
  _rn := (_g.state ->> 'rn')::int;

  if _act = 'night' then
    if _g.state ->> 'ph' <> 'night' then return _g; end if;                 -- опоздали: ночь уже кончилась
    if _role not in ('mafia', 'doctor', 'sheriff') then
      raise exception 'Ночью вам делать нечего: просто ждите утра' using errcode = 'P0001';
    end if;
    if _tg is null or _tg !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'Выберите игрока' using errcode = 'P0001';
    end if;
    _t := _tg::uuid;
    if _t <> all (_alive) then raise exception 'Этот игрок уже выбыл' using errcode = 'P0001'; end if;
    if _role = 'mafia' then
      if jsonb_exists(coalesce(_deck -> 'm', '{}'::jsonb), _me::text) then return _g; end if;   -- выбор уже сделан
      if _deck -> 'roles' ->> _tg = 'mafia' then raise exception 'Своих выбирать нельзя' using errcode = 'P0001'; end if;
      update public.game_private set data = jsonb_set(data, array['m', _me::text], to_jsonb(_tg), true)
       where game_id = _id and who = 'deck';
      -- напарники видят выбор друг друга
      update public.game_private set data = jsonb_set(data, '{mp}', (select d.data -> 'm' from public.game_private d where d.game_id = _id and d.who = 'deck'))
       where game_id = _id and who <> 'deck' and data ->> 'role' = 'mafia';
    elsif _role = 'doctor' then
      if (_deck ->> 'd') is not null then return _g; end if;
      select data ->> 'last' into _last from public.game_private where game_id = _id and who = _me::text;
      if _last = _tg then raise exception 'Одного и того же два раза подряд лечить нельзя' using errcode = 'P0001'; end if;
      update public.game_private set data = data || jsonb_build_object('d', _tg) where game_id = _id and who = 'deck';
    else   -- шериф
      if (_deck ->> 's') is not null then return _g; end if;
      if _t = _me then raise exception 'Себя проверять не нужно' using errcode = 'P0001'; end if;
      update public.game_private set data = data || jsonb_build_object('s', _tg) where game_id = _id and who = 'deck';
      update public.game_private
         set data = jsonb_set(data, array['checks', _tg], to_jsonb(_deck -> 'roles' ->> _tg = 'mafia'), true)
       where game_id = _id and who = _me::text;
    end if;
    update public.game_private set data = data || jsonb_build_object('act', _rn, 'pick', _tg)
     where game_id = _id and who = _me::text;
    update public.games set move_no = move_no + 1, updated_at = now() where id = _id;   -- чтобы у напарников обновился выбор
    return public.mafia_progress(_id);
  end if;

  -- голосование
  if _g.state ->> 'ph' <> 'day' then return _g; end if;                     -- опоздали или ещё не день
  if jsonb_exists(coalesce(_deck -> 'v', '{}'::jsonb), _me::text) then return _g;   -- голос уже отдан
  end if;
  if _tg is null then raise exception 'Выберите игрока или нажмите «Пропустить»' using errcode = 'P0001'; end if;
  if _tg <> 'skip' then
    if _tg !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'Выберите игрока' using errcode = 'P0001';
    end if;
    _t := _tg::uuid;
    if _t <> all (_alive) then raise exception 'Этот игрок уже выбыл' using errcode = 'P0001'; end if;
    if _t = _me then raise exception 'За себя голосовать нельзя' using errcode = 'P0001'; end if;
  end if;
  update public.game_private set data = jsonb_set(data, array['v', _me::text], to_jsonb(_tg), true)
   where game_id = _id and who = 'deck';
  update public.games
     set state = state || jsonb_build_object('got', to_jsonb(public.jarr_uuid(state -> 'got') || _me)), move_no = move_no + 1, updated_at = now()
   where id = _id;
  return public.mafia_progress(_id);
end $$;

-- Игрок вышел из игры: он выбывает, его роль открывается. Если из-за этого кто-то победил, игра заканчивается.
create or replace function public.mafia_remove(_id uuid, _uid uuid)
returns public.games language plpgsql security definer set search_path = public as $$
declare
  _g     public.games;
  _deck  jsonb;
  _roles jsonb;
  _alive uuid[];
  _state jsonb;
  _win   text;
begin
  select * into _g from public.games where id = _id for update;
  if not found then return null; end if;
  if _g.status <> 'playing' then return _g; end if;
  if _uid <> all (public.jarr_uuid(_g.state -> 'players')) then return _g; end if;
  if _uid = any (public.jarr_uuid(_g.state -> 'dead')) then return _g; end if;   -- уже выбыл: остаётся зрителем
  select data into _deck from public.game_private where game_id = _id and who = 'deck';
  _roles := _deck -> 'roles';
  -- его ночные выборы и голос не считаются
  update public.game_private
     set data = (data || jsonb_build_object('m', coalesce(data -> 'm', '{}'::jsonb) - (_uid::text), 'v', coalesce(data -> 'v', '{}'::jsonb) - (_uid::text)))
                || case when data ->> 'd' is not null and _roles ->> _uid::text = 'doctor' then jsonb_build_object('d', null) else '{}'::jsonb end
                || case when data ->> 's' is not null and _roles ->> _uid::text = 'sheriff' then jsonb_build_object('s', null) else '{}'::jsonb end
   where game_id = _id and who = 'deck';
  _alive := array_remove(public.mafia_alive(_g), _uid);
  _state := _g.state || jsonb_build_object(
    'dead', coalesce(_g.state -> 'dead', '[]'::jsonb) || to_jsonb(_uid::text),
    'rev', coalesce(_g.state -> 'rev', '{}'::jsonb) || jsonb_build_object(_uid::text, _roles ->> _uid::text),
    'left', coalesce(_g.state -> 'left', '[]'::jsonb) || to_jsonb(_uid::text),
    'got', to_jsonb(array_remove(public.jarr_uuid(_g.state -> 'got'), _uid)));
  _win := public.mafia_win(_alive, _roles);
  if _win is not null then return public.mafia_finish(_id, _win, _state); end if;
  update public.games set state = _state, move_no = move_no + 1, updated_at = now()
   where id = _id returning * into _g;
  return public.mafia_progress(_id);
end $$;

revoke all on function public.mafia_alive(public.games), public.mafia_win(uuid[], jsonb), public.mafia_finish(uuid, text, jsonb),
  public.mafia_begin(uuid), public.mafia_night_resolve(uuid), public.mafia_day_resolve(uuid), public.mafia_advance(uuid),
  public.mafia_progress(uuid), public.mafia_move(uuid, jsonb), public.mafia_remove(uuid, uuid) from public, anon, authenticated;

-- ─────────────────── Реакция ─────────────────────────────────────────────────
-- От 2 до 6 игроков, 5 раундов. В каждом раунде экран сначала «красный», потом в заранее выбранный сервером момент
-- (state.go, время сервера в миллисекундах) становится зелёным. Кто нажал раньше этого момента, тот сфальстартил.
-- Время реакции считает сервер: момент, когда нажатие дошло до него, минус go. Телефон время не присылает, подделать нечего.
-- Очки раунда: сколько соперников вы опередили (кто нажал медленнее или не нажал вовсе). Фальстарт: минус одно очко.
--   state.ph  = 'wait' — идёт раунд; 'show' — результаты раунда; потом либо следующий раунд, либо конец игры
--   state.rn / state.total — номер раунда и сколько их всего; state.go — когда загорится зелёный; state.win — сколько мс даётся на нажатие
--   state.got — кто уже нажал; state.scores и state.bests (лучшее время каждого, 0 — не было) идут в том же порядке, что state.players
-- Само нажатие лежит в game_private ('deck', picks), пока раунд не закончится.

-- Время нажатия. На сервере это момент, когда запрос пришёл (до ожидания блокировки строки), поэтому очерёдность в одну
-- миллисекунду не зависит от того, кто успел захватить игру первым. Для проверок можно подменить настройкой nova.react_now.
create or replace function public.react_ms() returns bigint language sql volatile as $$
  select coalesce(nullif(current_setting('nova.react_now', true), '')::bigint,
                  floor(extract(epoch from statement_timestamp()) * 1000)::bigint);
$$;

-- Начало игры: нули в очках и первый раунд.
create or replace function public.react_begin(_id uuid)
returns public.games language plpgsql security definer set search_path = public as $$
declare
  _g      public.games;
  _n      int;
  _zeros  int[] := '{}';
  _k      int;
  _t0     bigint := public.quiz_ms();
begin
  select * into _g from public.games where id = _id for update;
  if not found then raise exception 'Игра не найдена' using errcode = 'P0001'; end if;
  _n := cardinality(public.jarr_uuid(_g.state -> 'players'));
  for _k in 1.._n loop _zeros := _zeros || 0; end loop;
  insert into public.game_private (game_id, who, data)
  values (_id, 'deck', jsonb_build_object('picks', '{}'::jsonb))
  on conflict (game_id, who) do update set data = excluded.data;
  update public.games
     set status = 'playing', turn = null, move_no = move_no + 1, updated_at = now(),
         state = state || jsonb_build_object('rn', 1, 'total', 5, 'ph', 'wait', 't0', _t0,
                                              'go', _t0 + 2000 + floor(random() * 3500)::bigint, 'win', 3000,
                                              'scores', to_jsonb(_zeros), 'bests', to_jsonb(_zeros), 'got', '[]'::jsonb,
                                              'm0', move_no + 1)
   where id = _id returning * into _g;
  return _g;
end $$;

-- Подвести итог раунда. После пятого раунда игра заканчивается.
create or replace function public.react_resolve(_id uuid)
returns public.games language plpgsql security definer set search_path = public as $$
declare
  _g      public.games;
  _pl     uuid[];
  _n      int;
  _scores int[];
  _bests  int[];
  _picks  jsonb;
  _pk     jsonb;
  _ms     int[] := '{}';
  _fs     boolean[] := '{}';
  _gain   int;
  _gains  jsonb := '{}'::jsonb;
  _msj    jsonb := '{}'::jsonb;
  _fsj    jsonb := '[]'::jsonb;
  _k      int;
  _j      int;
  _state  jsonb;
  _best   int;
  _tops   int;
begin
  select * into _g from public.games where id = _id for update;
  if not found or _g.status <> 'playing' or _g.state ->> 'ph' <> 'wait' then return _g; end if;
  _pl := public.jarr_uuid(_g.state -> 'players');
  _n := cardinality(_pl);
  _scores := public.jarr_int(_g.state -> 'scores');
  _bests := public.jarr_int(_g.state -> 'bests');
  select data -> 'picks' into _picks from public.game_private where game_id = _id and who = 'deck';
  _picks := coalesce(_picks, '{}'::jsonb);
  for _k in 1.._n loop
    _pk := _picks -> (_pl[_k]::text);
    _fs[_k] := coalesce((_pk ->> 'fs')::boolean, false);
    _ms[_k] := case when _pk is not null and not _fs[_k] then (_pk ->> 'ms')::int else null end;
  end loop;
  for _k in 1.._n loop
    _gain := 0;
    if _fs[_k] then
      _gain := -1;
      _fsj := _fsj || to_jsonb(_pl[_k]::text);
    elsif _ms[_k] is not null then
      select count(*) into _gain from generate_series(1, _n) j where j <> _k and (_ms[j] is null or _ms[j] > _ms[_k]);
      _msj := _msj || jsonb_build_object(_pl[_k]::text, _ms[_k]);
      if _bests[_k] = 0 or _ms[_k] < _bests[_k] then _bests[_k] := greatest(_ms[_k], 1); end if;
    end if;
    _scores[_k] := greatest(0, _scores[_k] + _gain);
    _gains := _gains || jsonb_build_object(_pl[_k]::text, _gain);
  end loop;
  _state := _g.state || jsonb_build_object('ph', 'show', 'scores', to_jsonb(_scores), 'bests', to_jsonb(_bests),
              'nxt', public.quiz_ms() + 3800, 'show', jsonb_build_object('ms', _msj, 'fs', _fsj, 'gain', _gains));
  update public.game_private set data = data || jsonb_build_object('picks', '{}'::jsonb) where game_id = _id and who = 'deck';
  if (_g.state ->> 'rn')::int >= (_g.state ->> 'total')::int then
    select max(x) into _best from unnest(_scores) x;
    select count(*) into _tops from unnest(_scores) x where x = _best;
    update public.games
       set status = 'finished', turn = null, move_no = move_no + 1, updated_at = now(), state = _state,
           result = case when _tops > 1 then 'draw' else 'win' end,
           winner = case when _tops > 1 then null else _pl[array_position(_scores, _best)] end
     where id = _id returning * into _g;
  else
    update public.games set state = _state, move_no = move_no + 1, updated_at = now()
     where id = _id returning * into _g;
  end if;
  return _g;
end $$;

-- Если раунд закончился по времени или пора начинать следующий, сделать это. Вызывать может любой игрок, сервер сам решает.
create or replace function public.react_advance(_id uuid)
returns public.games language plpgsql security definer set search_path = public as $$
declare
  _g   public.games;
  _now bigint := public.quiz_ms();
begin
  select * into _g from public.games where id = _id for update;
  if not found or _g.status <> 'playing' then return _g; end if;
  if _g.state ->> 'ph' = 'wait'
     and _now >= (_g.state ->> 'go')::bigint + (_g.state ->> 'win')::int + 1500 then   -- полторы секунды на дорогу нажатия
    return public.react_resolve(_id);
  elsif _g.state ->> 'ph' = 'show' and _now >= (_g.state ->> 'nxt')::bigint then
    update public.games
       set move_no = move_no + 1, updated_at = now(),
           state = (state - 'show' - 'nxt') || jsonb_build_object(
             'rn', (state ->> 'rn')::int + 1, 'ph', 'wait', 't0', _now,
             'go', _now + 2000 + floor(random() * 3500)::bigint, 'got', '[]'::jsonb)
     where id = _id returning * into _g;
  end if;
  return _g;
end $$;

-- Действия игрока:
--   {"act":"tap"}   — нажать на экран
--   {"act":"tick"}  — проверить, не пора ли подвести итог раунда
create or replace function public.react_move(_id uuid, _move jsonb)
returns public.games language plpgsql security definer set search_path = public as $$
declare
  _me   uuid := auth.uid();
  _t    bigint := public.react_ms();    -- момент нажатия: берём сразу, до всяких ожиданий
  _g    public.games;
  _act  text;
  _got  uuid[];
  _ms   bigint;
  _fs   boolean;
begin
  if _me is null then raise exception 'not authenticated'; end if;
  select * into _g from public.games where id = _id for update;
  if not found or not public.is_chat_member(_g.chat_id) then
    raise exception 'Игра не найдена' using errcode = 'P0001';
  end if;
  if not (_me = any(public.jarr_uuid(_g.state -> 'players'))) then
    raise exception 'Вы не участвуете в этой игре' using errcode = 'P0001';
  end if;
  if _g.status = 'waiting' then raise exception 'Игра ещё не началась' using errcode = 'P0001'; end if;
  if _g.status <> 'playing' then return _g; end if;
  _act := coalesce(_move ->> 'act', '');
  if _act not in ('tap', 'tick') then
    raise exception 'Неизвестное действие' using errcode = 'P0001';
  end if;
  if _g.state ->> 'ph' = 'wait' and _act = 'tap' then
    _got := public.jarr_uuid(_g.state -> 'got');
    if _me = any(_got) then return _g; end if;                       -- повторное нажатие
    _ms := _t - (_g.state ->> 'go')::bigint;
    if _ms > (_g.state ->> 'win')::int then
      return public.react_advance(_id);                              -- опоздал: раунд уже закончился
    end if;
    _fs := _ms < 80;                                                 -- раньше сигнала, или быстрее, чем способен человек
    update public.game_private
       set data = jsonb_set(data, array['picks', _me::text], jsonb_build_object('ms', greatest(_ms, 0), 'fs', _fs), true)
     where game_id = _id and who = 'deck';
    update public.games
       set state = state || jsonb_build_object('got', to_jsonb(_got || _me)), move_no = move_no + 1, updated_at = now()
     where id = _id returning * into _g;
    if cardinality(_got) + 1 >= cardinality(public.jarr_uuid(_g.state -> 'players')) then
      return public.react_resolve(_id);
    end if;
    return _g;
  end if;
  return public.react_advance(_id);
end $$;

-- Игрок вышел или исключён: убрать его из таблицы очков. Остался один — он побеждает.
create or replace function public.react_remove(_id uuid, _uid uuid)
returns public.games language plpgsql security definer set search_path = public as $$
declare
  _g      public.games;
  _pl     uuid[];
  _pl2    uuid[];
  _i      int;
  _scores int[];
  _bests  int[];
  _got    uuid[];
  _state  jsonb;
begin
  select * into _g from public.games where id = _id for update;
  if not found then return null; end if;
  _pl := public.jarr_uuid(_g.state -> 'players');
  _i := array_position(_pl, _uid);
  if _i is null then return _g; end if;
  _pl2 := _pl[1:_i - 1] || _pl[_i + 1:];
  _scores := public.jarr_int(_g.state -> 'scores');
  _scores := _scores[1:_i - 1] || _scores[_i + 1:];
  _bests := public.jarr_int(_g.state -> 'bests');
  _bests := _bests[1:_i - 1] || _bests[_i + 1:];
  _got := array_remove(public.jarr_uuid(_g.state -> 'got'), _uid);
  update public.game_private set data = jsonb_set(data, '{picks}', coalesce(data -> 'picks', '{}'::jsonb) - (_uid::text))
   where game_id = _id and who = 'deck';
  _state := _g.state || jsonb_build_object('players', to_jsonb(_pl2), 'scores', to_jsonb(_scores), 'bests', to_jsonb(_bests), 'got', to_jsonb(_got));
  if cardinality(_pl2) < 2 then
    update public.games
       set status = 'finished', result = 'resign', winner = _pl2[1], turn = null,
           state = _state || jsonb_build_object('why', 'left'), move_no = move_no + 1, updated_at = now()
     where id = _id returning * into _g;
    return _g;
  end if;
  update public.games set state = _state, move_no = move_no + 1, updated_at = now()
   where id = _id returning * into _g;
  if _g.state ->> 'ph' = 'wait' and cardinality(_got) >= cardinality(_pl2) then
    return public.react_resolve(_id);
  end if;
  return _g;
end $$;

revoke all on function public.react_ms(), public.react_begin(uuid), public.react_resolve(uuid), public.react_advance(uuid),
  public.react_move(uuid, jsonb), public.react_remove(uuid, uuid) from public, anon, authenticated;

-- ─────────────────── Гонки ───────────────────────────────────────────────────
-- От 2 до 6 игроков. Трасса в 40 клеток. В каждом заезде все одновременно выбирают передачу, а сервер бросает кубик риска:
--   1-я: всегда +3 клетки;  2-я: +5, но в одном случае из пяти занос (+1);  3-я: +8, но в 45 % случаев вылет (0).
-- Один раз за гонку можно включить нитро: +3 клетки к удачному заезду (при заносе или вылете нитро сгорает впустую).
-- Выбор остаётся тайной до конца заезда (лежит в game_private). Кто первым доехал до 40, тот и победил; если несколько
-- человек доехали в одном заезде, побеждает тот, кто уехал дальше (при равенстве ничья). Заездов не больше 20.
--   state.ph  = 'pick' (выбор) или 'show' (итог заезда);  state.rn / total — номер заезда и предел;  state.len — длина трассы
--   state.pos и state.nit (1 — нитро есть, 0 — потрачено) идут в том же порядке, что и state.players;  state.got — кто уже выбрал

create or replace function public.race_begin(_id uuid)
returns public.games language plpgsql security definer set search_path = public as $$
declare
  _g     public.games;
  _n     int;
  _zeros int[] := '{}';
  _ones  int[] := '{}';
  _k     int;
begin
  select * into _g from public.games where id = _id for update;
  if not found then raise exception 'Игра не найдена' using errcode = 'P0001'; end if;
  _n := cardinality(public.jarr_uuid(_g.state -> 'players'));
  for _k in 1.._n loop _zeros := _zeros || 0; _ones := _ones || 1; end loop;
  insert into public.game_private (game_id, who, data)
  values (_id, 'deck', jsonb_build_object('picks', '{}'::jsonb))
  on conflict (game_id, who) do update set data = excluded.data;
  update public.games
     set status = 'playing', turn = null, move_no = move_no + 1, updated_at = now(),
         state = state || jsonb_build_object('rn', 1, 'total', 20, 'len', 40, 'ph', 'pick', 't0', public.quiz_ms(), 'secs', 12,
                                              'pos', to_jsonb(_zeros), 'nit', to_jsonb(_ones), 'got', '[]'::jsonb, 'm0', move_no + 1)
   where id = _id returning * into _g;
  return _g;
end $$;

create or replace function public.race_resolve(_id uuid)
returns public.games language plpgsql security definer set search_path = public as $$
declare
  _g     public.games;
  _pl    uuid[];
  _n     int;
  _pos   int[];
  _nit   int[];
  _picks jsonb;
  _pk    jsonb;
  _k     int;
  _gear  int;
  _use   boolean;
  _d     int;
  _ev    text;
  _r     double precision;
  _gj    jsonb := '{}'::jsonb;
  _dj    jsonb := '{}'::jsonb;
  _ej    jsonb := '{}'::jsonb;
  _nj    jsonb := '[]'::jsonb;
  _len   int;
  _best  int;
  _tops  int;
  _state jsonb;
begin
  select * into _g from public.games where id = _id for update;
  if not found or _g.status <> 'playing' or _g.state ->> 'ph' <> 'pick' then return _g; end if;
  _pl := public.jarr_uuid(_g.state -> 'players');
  _n := cardinality(_pl);
  _pos := public.jarr_int(_g.state -> 'pos');
  _nit := public.jarr_int(_g.state -> 'nit');
  _len := (_g.state ->> 'len')::int;
  select data -> 'picks' into _picks from public.game_private where game_id = _id and who = 'deck';
  _picks := coalesce(_picks, '{}'::jsonb);
  for _k in 1.._n loop
    _pk := _picks -> (_pl[_k]::text);
    _gear := coalesce((_pk ->> 'g')::int, 1);
    _use := coalesce((_pk ->> 'n')::boolean, false) and _nit[_k] = 1;
    _r := random();
    if _gear = 3 then
      if _r < 0.55 then _d := 8; _ev := 'ok'; else _d := 0; _ev := 'crash'; end if;
    elsif _gear = 2 then
      if _r < 0.8 then _d := 5; _ev := 'ok'; else _d := 1; _ev := 'slip'; end if;
    else
      _d := 3; _ev := 'ok';
    end if;
    if _use then
      _nit[_k] := 0;
      _nj := _nj || to_jsonb(_pl[_k]::text);
      if _ev = 'ok' then _d := _d + 3; end if;
    end if;
    _pos[_k] := _pos[_k] + _d;
    _gj := _gj || jsonb_build_object(_pl[_k]::text, case when _pk is null then 0 else _gear end);
    _dj := _dj || jsonb_build_object(_pl[_k]::text, _d);
    _ej := _ej || jsonb_build_object(_pl[_k]::text, case when _pk is null then 'idle' else _ev end);
  end loop;
  _state := _g.state || jsonb_build_object('ph', 'show', 'pos', to_jsonb(_pos), 'nit', to_jsonb(_nit), 'nxt', public.quiz_ms() + 4500,
              'show', jsonb_build_object('g', _gj, 'd', _dj, 'ev', _ej, 'n', _nj));
  update public.game_private set data = data || jsonb_build_object('picks', '{}'::jsonb) where game_id = _id and who = 'deck';
  select max(x) into _best from unnest(_pos) x;
  if _best >= _len or (_g.state ->> 'rn')::int >= (_g.state ->> 'total')::int then
    select count(*) into _tops from unnest(_pos) x where x = _best;
    update public.games
       set status = 'finished', turn = null, move_no = move_no + 1, updated_at = now(), state = _state,
           result = case when _tops > 1 then 'draw' else 'win' end,
           winner = case when _tops > 1 then null else _pl[array_position(_pos, _best)] end
     where id = _id returning * into _g;
  else
    update public.games set state = _state, move_no = move_no + 1, updated_at = now()
     where id = _id returning * into _g;
  end if;
  return _g;
end $$;

create or replace function public.race_advance(_id uuid)
returns public.games language plpgsql security definer set search_path = public as $$
declare
  _g   public.games;
  _now bigint := public.quiz_ms();
begin
  select * into _g from public.games where id = _id for update;
  if not found or _g.status <> 'playing' then return _g; end if;
  if _g.state ->> 'ph' = 'pick'
     and _now >= (_g.state ->> 't0')::bigint + (_g.state ->> 'secs')::int * 1000 + 1500 then
    return public.race_resolve(_id);
  elsif _g.state ->> 'ph' = 'show' and _now >= (_g.state ->> 'nxt')::bigint then
    update public.games
       set move_no = move_no + 1, updated_at = now(),
           state = (state - 'show' - 'nxt') || jsonb_build_object('rn', (state ->> 'rn')::int + 1, 'ph', 'pick', 't0', _now, 'got', '[]'::jsonb)
     where id = _id returning * into _g;
  end if;
  return _g;
end $$;

-- Действия: {"act":"pick","g":1..3,"n":true|false} — выбрать передачу (и нитро), {"act":"tick"} — проверить время.
create or replace function public.race_move(_id uuid, _move jsonb)
returns public.games language plpgsql security definer set search_path = public as $$
declare
  _me   uuid := auth.uid();
  _g    public.games;
  _act  text;
  _got  uuid[];
  _gear int;
  _nit  boolean;
  _pl   uuid[];
  _i    int;
begin
  if _me is null then raise exception 'not authenticated'; end if;
  select * into _g from public.games where id = _id for update;
  if not found or not public.is_chat_member(_g.chat_id) then
    raise exception 'Игра не найдена' using errcode = 'P0001';
  end if;
  _pl := public.jarr_uuid(_g.state -> 'players');
  _i := array_position(_pl, _me);
  if _i is null then raise exception 'Вы не участвуете в этой игре' using errcode = 'P0001'; end if;
  if _g.status = 'waiting' then raise exception 'Игра ещё не началась' using errcode = 'P0001'; end if;
  if _g.status <> 'playing' then return _g; end if;
  _act := coalesce(_move ->> 'act', '');
  if _act not in ('pick', 'tick') then
    raise exception 'Неизвестное действие' using errcode = 'P0001';
  end if;
  _g := public.race_advance(_id);
  if _act = 'tick' or _g.status <> 'playing' then return _g; end if;
  if coalesce(_move ->> 'g', '') !~ '^[1-3]$' then
    raise exception 'Выберите передачу' using errcode = 'P0001';
  end if;
  _gear := (_move ->> 'g')::int;
  _nit := coalesce(_move ->> 'n', 'false') = 'true';
  if _g.state ->> 'ph' <> 'pick' then return _g; end if;      -- опоздали: заезд уже закончился
  _got := public.jarr_uuid(_g.state -> 'got');
  if _me = any(_got) then return _g; end if;                  -- повторное нажатие
  if _nit and (public.jarr_int(_g.state -> 'nit'))[_i] <> 1 then
    raise exception 'Нитро уже потрачено' using errcode = 'P0001';
  end if;
  update public.game_private
     set data = jsonb_set(data, array['picks', _me::text], jsonb_build_object('g', _gear, 'n', _nit), true)
   where game_id = _id and who = 'deck';
  update public.games
     set state = state || jsonb_build_object('got', to_jsonb(_got || _me)), move_no = move_no + 1, updated_at = now()
   where id = _id returning * into _g;
  if cardinality(_got) + 1 >= cardinality(public.jarr_uuid(_g.state -> 'players')) then
    return public.race_resolve(_id);
  end if;
  return _g;
end $$;

create or replace function public.race_remove(_id uuid, _uid uuid)
returns public.games language plpgsql security definer set search_path = public as $$
declare
  _g     public.games;
  _pl    uuid[];
  _pl2   uuid[];
  _i     int;
  _pos   int[];
  _nit   int[];
  _got   uuid[];
  _state jsonb;
begin
  select * into _g from public.games where id = _id for update;
  if not found then return null; end if;
  _pl := public.jarr_uuid(_g.state -> 'players');
  _i := array_position(_pl, _uid);
  if _i is null then return _g; end if;
  _pl2 := _pl[1:_i - 1] || _pl[_i + 1:];
  _pos := public.jarr_int(_g.state -> 'pos');
  _pos := _pos[1:_i - 1] || _pos[_i + 1:];
  _nit := public.jarr_int(_g.state -> 'nit');
  _nit := _nit[1:_i - 1] || _nit[_i + 1:];
  _got := array_remove(public.jarr_uuid(_g.state -> 'got'), _uid);
  update public.game_private set data = jsonb_set(data, '{picks}', coalesce(data -> 'picks', '{}'::jsonb) - (_uid::text))
   where game_id = _id and who = 'deck';
  _state := _g.state || jsonb_build_object('players', to_jsonb(_pl2), 'pos', to_jsonb(_pos), 'nit', to_jsonb(_nit), 'got', to_jsonb(_got));
  if cardinality(_pl2) < 2 then
    update public.games
       set status = 'finished', result = 'resign', winner = _pl2[1], turn = null,
           state = _state || jsonb_build_object('why', 'left'), move_no = move_no + 1, updated_at = now()
     where id = _id returning * into _g;
    return _g;
  end if;
  update public.games set state = _state, move_no = move_no + 1, updated_at = now()
   where id = _id returning * into _g;
  if _g.state ->> 'ph' = 'pick' and cardinality(_got) >= cardinality(_pl2) then
    return public.race_resolve(_id);
  end if;
  return _g;
end $$;

revoke all on function public.race_begin(uuid), public.race_resolve(uuid), public.race_advance(uuid),
  public.race_move(uuid, jsonb), public.race_remove(uuid, uuid) from public, anon, authenticated;

-- ─────────────────── Бильярд ─────────────────────────────────────────────────
-- Для двоих, по очереди. Стол 2000 × 1000, шар диаметром 72. Белый шар (0) и семь цветных (1–7).
-- Удар считает телефон того, кто бьёт (физика у него в приложении), а сервер проверяет итог: чей ход, нет ли лишних шаров,
-- все ли шары лежат на столе и не друг на друге. Честность самого расчёта на доверии: играют знакомые люди.
-- За каждый забитый цветной шар одно очко и право бить ещё раз; если белый улетел в лузу — штраф одно очко и ход к сопернику.
-- Игра кончается, когда цветные шары закончились или сыграно 70 ударов; побеждает тот, у кого больше очков.
--   state.balls — шары на столе: [[номер, x, y], …];  state.scores — очки в порядке state.players;  state.shots — сколько ударов сыграно
--   state.last  — последний удар: кто бил, направление и сила, расстановка до удара (чтобы соперник увидел, как это было), забитые шары

create or replace function public.pool_begin(_id uuid)
returns public.games language plpgsql security definer set search_path = public as $$
declare
  _g     public.games;
  _pl    uuid[];
  _nums  int[] := array(select i from generate_series(1, 7) i order by random());
  _dx    int[] := array[0, 66, 66, 132, 132, 132, 198];
  _dy    int[] := array[0, -37, 37, -74, 0, 74, -37];
  _balls jsonb := jsonb_build_array(jsonb_build_array(0, 500, 500));
  _k     int;
begin
  select * into _g from public.games where id = _id for update;
  if not found then raise exception 'Игра не найдена' using errcode = 'P0001'; end if;
  _pl := public.jarr_uuid(_g.state -> 'players');
  for _k in 1..7 loop
    _balls := _balls || jsonb_build_array(jsonb_build_array(_nums[_k], 1300 + _dx[_k], 500 + _dy[_k]));
  end loop;
  update public.games
     set status = 'playing', turn = _pl[1], move_no = move_no + 1, updated_at = now(),
         state = state || jsonb_build_object('balls', _balls, 'scores', jsonb_build_array(0, 0), 'shots', 0, 'last', null, 'm0', move_no + 1)
   where id = _id returning * into _g;
  return _g;
end $$;

-- Действие: {"act":"shot","a":<угол в тысячных радиана>,"p":<сила 1–1000>,"res":[[номер,x,y],…]} — удар и расстановка после него.
create or replace function public.pool_move(_id uuid, _move jsonb)
returns public.games language plpgsql security definer set search_path = public as $$
declare
  _me    uuid := auth.uid();
  _g     public.games;
  _pl    uuid[];
  _i     int;
  _a     numeric;
  _p     numeric;
  _res   jsonb;
  _e     jsonb;
  _ids   int[] := '{}';
  _xs    int[] := '{}';
  _ys    int[] := '{}';
  _from  int[];
  _k     int;
  _j     int;
  _cnt   int;
  _pk    int[] := '{}';
  _scratch boolean;
  _gain  int;
  _scores int[];
  _next  uuid;
  _balls jsonb := '[]'::jsonb;
  _cx    int := 500;
  _cy    int := 500;
  _cand  int[] := array[500,500, 500,400, 500,600, 400,500, 600,500, 300,500, 500,300, 500,700, 700,500, 250,300];
  _left  int;
  _state jsonb;
  _done  boolean := false;
  _best  int;
  _tops  int;
begin
  if _me is null then raise exception 'not authenticated'; end if;
  select * into _g from public.games where id = _id for update;
  if not found or not public.is_chat_member(_g.chat_id) then
    raise exception 'Игра не найдена' using errcode = 'P0001';
  end if;
  _pl := public.jarr_uuid(_g.state -> 'players');
  _i := array_position(_pl, _me);
  if _i is null then raise exception 'Вы не участвуете в этой игре' using errcode = 'P0001'; end if;
  if _g.status = 'waiting' then raise exception 'Игра ещё не началась' using errcode = 'P0001'; end if;
  if _g.status <> 'playing' then return _g; end if;
  if coalesce(_move ->> 'act', '') <> 'shot' then raise exception 'Неизвестное действие' using errcode = 'P0001'; end if;
  if _g.turn is distinct from _me then raise exception 'Сейчас не ваш ход' using errcode = 'P0001'; end if;
  if coalesce(_move ->> 'a', '') !~ '^-?[0-9]{1,5}(\.[0-9]+)?$' or coalesce(_move ->> 'p', '') !~ '^[0-9]{1,4}(\.[0-9]+)?$' then
    raise exception 'Некорректный удар' using errcode = 'P0001';
  end if;
  _a := (_move ->> 'a')::numeric;
  _p := (_move ->> 'p')::numeric;
  if _a < -7000 or _a > 7000 or _p < 1 or _p > 1000 then raise exception 'Некорректный удар' using errcode = 'P0001'; end if;
  _res := _move -> 'res';
  if _res is null or jsonb_typeof(_res) <> 'array' or jsonb_array_length(_res) > 8 then
    raise exception 'Некорректная расстановка' using errcode = 'P0001';
  end if;
  for _e in select * from jsonb_array_elements(_res) loop
    if jsonb_typeof(_e) <> 'array' or jsonb_array_length(_e) <> 3
       or coalesce(_e ->> 0, '') !~ '^[0-7]$' or coalesce(_e ->> 1, '') !~ '^[0-9]{1,4}$' or coalesce(_e ->> 2, '') !~ '^[0-9]{1,4}$' then
      raise exception 'Некорректная расстановка' using errcode = 'P0001';
    end if;
    _ids := _ids || (_e ->> 0)::int;
    _xs := _xs || (_e ->> 1)::int;
    _ys := _ys || (_e ->> 2)::int;
  end loop;
  select array_agg((b ->> 0)::int) into _from from jsonb_array_elements(_g.state -> 'balls') b;
  for _k in 1..coalesce(cardinality(_ids), 0) loop
    if _ids[_k] <> all (_from) then raise exception 'Шар не на столе' using errcode = 'P0001'; end if;
    if _xs[_k] < 26 or _xs[_k] > 1974 or _ys[_k] < 26 or _ys[_k] > 974 then raise exception 'Шар вне стола' using errcode = 'P0001'; end if;
    for _j in _k + 1..cardinality(_ids) loop
      if _ids[_j] = _ids[_k] then raise exception 'Некорректная расстановка' using errcode = 'P0001'; end if;
      if (_xs[_k] - _xs[_j]) ^ 2 + (_ys[_k] - _ys[_j]) ^ 2 < 3600 then raise exception 'Шары наложились друг на друга' using errcode = 'P0001'; end if;
    end loop;
  end loop;
  _scratch := 0 <> all (_ids);
  select array_agg(x) into _pk from unnest(_from) x where x <> 0 and x <> all (_ids);
  _pk := coalesce(_pk, '{}'::int[]);
  if cardinality(_pk) > 4 then raise exception 'Слишком много шаров за один удар' using errcode = 'P0001'; end if;
  for _k in 1..cardinality(_ids) loop
    _balls := _balls || jsonb_build_array(jsonb_build_array(_ids[_k], _xs[_k], _ys[_k]));
  end loop;
  if _scratch then   -- белый в лузе: он возвращается на стартовое поле (или рядом, если там занято)
    for _k in 0..(cardinality(_cand) / 2 - 1) loop
      _cx := _cand[_k * 2 + 1]; _cy := _cand[_k * 2 + 2];
      if not exists (select 1 from generate_subscripts(_ids, 1) s where (_xs[s] - _cx) ^ 2 + (_ys[s] - _cy) ^ 2 < 5184) then exit; end if;
    end loop;
    _balls := jsonb_build_array(jsonb_build_array(0, _cx, _cy)) || _balls;
  end if;
  _gain := cardinality(_pk) - case when _scratch then 1 else 0 end;
  _scores := public.jarr_int(_g.state -> 'scores');
  _scores[_i] := greatest(0, _scores[_i] + _gain);
  select count(*) into _left from unnest(_ids) x where x <> 0;
  _cnt := (_g.state ->> 'shots')::int + 1;
  _next := case when cardinality(_pk) > 0 and not _scratch then _me else _pl[3 - _i] end;
  _state := _g.state || jsonb_build_object('balls', _balls, 'scores', to_jsonb(_scores), 'shots', _cnt,
              'last', jsonb_build_object('by', _me, 'a', _a, 'p', _p, 'from', _g.state -> 'balls', 'pk', to_jsonb(_pk), 'sc', _scratch));
  if _left = 0 or _cnt >= 70 then
    select max(x) into _best from unnest(_scores) x;
    select count(*) into _tops from unnest(_scores) x where x = _best;
    update public.games
       set status = 'finished', turn = null, move_no = move_no + 1, updated_at = now(), state = _state,
           result = case when _tops > 1 then 'draw' else 'win' end,
           winner = case when _tops > 1 then null else _pl[array_position(_scores, _best)] end
     where id = _id returning * into _g;
  else
    update public.games set turn = _next, state = _state, move_no = move_no + 1, updated_at = now()
     where id = _id returning * into _g;
  end if;
  return _g;
end $$;

-- Игрок вышел или исключён за долгое молчание: победа достаётся сопернику.
create or replace function public.pool_remove(_id uuid, _uid uuid)
returns public.games language plpgsql security definer set search_path = public as $$
declare
  _g  public.games;
  _pl uuid[];
begin
  select * into _g from public.games where id = _id for update;
  if not found then return null; end if;
  _pl := public.jarr_uuid(_g.state -> 'players');
  if _uid <> all (_pl) or _g.status <> 'playing' then return _g; end if;
  update public.games
     set status = 'finished', result = 'resign', winner = case when _pl[1] = _uid then _pl[2] else _pl[1] end, turn = null,
         state = state || jsonb_build_object('why', 'left'), move_no = move_no + 1, updated_at = now()
   where id = _id returning * into _g;
  return _g;
end $$;

revoke all on function public.pool_begin(uuid), public.pool_move(uuid, jsonb), public.pool_remove(uuid, uuid)
  from public, anon, authenticated;

-- ─────────────────── Кооперативное приключение ───────────────────────────────
-- От 2 до 6 игроков, общая история. В каждой сцене команда голосует, что делать: решает большинство
-- (при равенстве голосов выбирает случай, если никто не проголосовал, тоже). Выбор может иметь запасной исход:
-- с некоторой вероятностью вместо обычного случится другой. У команды общее здоровье: сцены могут отнимать его и возвращать.
-- Здоровье кончилось или история дошла до плохой концовки: проиграли все вместе. Дошли до хорошей: выиграли все вместе.
-- Сюжеты лежат в story_defs, клиенты их не видят: телефон получает только текст текущей сцены и варианты.
--   state.ph = 'vote' (голосование), 'show' (что вышло из выбора) или 'end' (концовка);  state.scene = {t, o:[варианты]}
--   state.votes — кто за какой вариант проголосовал (видно всем: так удобнее договариваться);  state.hp / hpmax — здоровье команды
--   state.show = {pick, r, hp, alt} — итог последнего выбора;  state.outcome = 'win' или 'lose' в конце

create table if not exists public.story_defs (
  id    text primary key,
  title text not null,
  nodes jsonb not null
);
alter table public.story_defs enable row level security;
revoke all on public.story_defs from anon, authenticated;   -- читает только сервер

-- Загрузить сцену: её текст и подписи вариантов.
create or replace function public.story_scene(_sid text, _node text) returns jsonb language sql stable as $$
  select jsonb_build_object('t', n ->> 't', 'o', coalesce((select jsonb_agg(o ->> 't') from jsonb_array_elements(n -> 'o') o), '[]'::jsonb))
    from (select nodes -> _node as n from public.story_defs where id = _sid) s;
$$;

create or replace function public.story_begin(_id uuid)
returns public.games language plpgsql security definer set search_path = public as $$
declare
  _g    public.games;
  _sid  text;
  _last text;
  _def  public.story_defs;
begin
  select * into _g from public.games where id = _id for update;
  if not found then raise exception 'Игра не найдена' using errcode = 'P0001'; end if;
  -- не повторяем сюжет прошлой игры в этом чате, если есть из чего выбирать
  select p.data ->> 'sid' into _last
    from public.game_private p join public.games g on g.id = p.game_id
   where p.who = 'deck' and g.chat_id = _g.chat_id and g.kind = 'story' and g.id <> _g.id
   order by g.created_at desc limit 1;
  select * into _def from public.story_defs where id is distinct from _last order by random() limit 1;
  if not found then select * into _def from public.story_defs order by random() limit 1; end if;
  if not found then raise exception 'Сюжеты пока не загружены' using errcode = 'P0001'; end if;
  insert into public.game_private (game_id, who, data)
  values (_id, 'deck', jsonb_build_object('sid', _def.id, 'node', 'start'))
  on conflict (game_id, who) do update set data = excluded.data;
  update public.games
     set status = 'playing', turn = null, move_no = move_no + 1, updated_at = now(),
         state = state || jsonb_build_object('title', _def.title, 'hp', 8, 'hpmax', 8, 'rn', 1, 'ph', 'vote', 't0', public.quiz_ms(), 'secs', 45,
                                              'scene', public.story_scene(_def.id, 'start'), 'votes', '{}'::jsonb, 'got', '[]'::jsonb, 'm0', move_no + 1)
   where id = _id returning * into _g;
  return _g;
end $$;

-- Подвести итог голосования: выбрать вариант, применить последствия и перейти к следующей сцене или концовке.
create or replace function public.story_resolve(_id uuid)
returns public.games language plpgsql security definer set search_path = public as $$
declare
  _g     public.games;
  _deck  jsonb;
  _nodes jsonb;
  _node  jsonb;
  _opts  jsonb;
  _cnt   int;
  _pl    uuid[];
  _votes jsonb;
  _tally int[];
  _k     int;
  _v     text;
  _top   int;
  _pick  int;
  _opt   jsonb;
  _alt   boolean := false;
  _hp    int;
  _dhp   int;
  _next  text;
  _r     text;
  _nn    jsonb;
  _state jsonb;
begin
  select * into _g from public.games where id = _id for update;
  if not found or _g.status <> 'playing' or _g.state ->> 'ph' <> 'vote' then return _g; end if;
  select data into _deck from public.game_private where game_id = _id and who = 'deck';
  select nodes into _nodes from public.story_defs where id = _deck ->> 'sid';
  _node := _nodes -> (_deck ->> 'node');
  _opts := _node -> 'o';
  _cnt := jsonb_array_length(_opts);
  _pl := public.jarr_uuid(_g.state -> 'players');
  _votes := coalesce(_g.state -> 'votes', '{}'::jsonb);
  _tally := array_fill(0, array[_cnt]);
  for _k in 1..cardinality(_pl) loop
    _v := _votes ->> (_pl[_k]::text);
    if _v ~ '^[0-9]+$' and _v::int < _cnt then _tally[_v::int + 1] := _tally[_v::int + 1] + 1; end if;
  end loop;
  select max(x) into _top from unnest(_tally) x;
  if _top > 0 then
    select i - 1 into _pick from generate_subscripts(_tally, 1) i where _tally[i] = _top order by random() limit 1;
  else
    _pick := floor(random() * _cnt)::int;
  end if;
  _opt := _opts -> _pick;
  if jsonb_exists(_opt, 'x') and random() < coalesce((_opt -> 'x' ->> 'p')::numeric, 0) then _opt := _opt -> 'x'; _alt := true; end if;
  _dhp := coalesce((_opt ->> 'hp')::int, 0);
  _hp := least((_g.state ->> 'hpmax')::int, (_g.state ->> 'hp')::int + _dhp);
  _next := _opt ->> 'n';
  _r := _opt ->> 'r';
  _nn := case when _next is null then null else _nodes -> _next end;
  _state := _g.state || jsonb_build_object('hp', greatest(_hp, 0), 'show', jsonb_build_object('pick', _pick, 'r', _r, 'hp', _dhp, 'alt', _alt, 'tally', to_jsonb(_tally)));
  -- конец истории: здоровье кончилось, сюжет дошёл до концовки или сцен слишком много
  if _hp <= 0 or _nn is null or jsonb_exists(_nn, 'end') or (_g.state ->> 'rn')::int >= 14 then
    declare _win boolean := _hp > 0 and _nn is not null and (_nn ->> 'end') = 'win';
    begin
      _state := _state || jsonb_build_object('ph', 'end', 'outcome', case when _win then 'win' else 'lose' end,
        'scene', jsonb_build_object('t',
          case when _hp <= 0 then 'Силы команды иссякли. Вы больше не можете идти дальше, и история заканчивается здесь.'
               when _nn is null or not (jsonb_exists(_nn, 'end')) then 'Время вышло: вы не успели довести дело до конца.'
               else _nn ->> 't' end,
          'o', '[]'::jsonb));
      update public.games
         set status = 'finished', turn = null, move_no = move_no + 1, updated_at = now(), state = _state,
             result = case when _win then 'win' else 'draw' end, winner = null
       where id = _id returning * into _g;
    end;
    return _g;
  end if;
  update public.game_private set data = data || jsonb_build_object('node', _next) where game_id = _id and who = 'deck';
  _state := _state || jsonb_build_object('ph', 'show', 'nxt', public.quiz_ms() + 6500);
  update public.games set state = _state, move_no = move_no + 1, updated_at = now()
   where id = _id returning * into _g;
  return _g;
end $$;

create or replace function public.story_advance(_id uuid)
returns public.games language plpgsql security definer set search_path = public as $$
declare
  _g    public.games;
  _deck jsonb;
  _now  bigint := public.quiz_ms();
begin
  select * into _g from public.games where id = _id for update;
  if not found or _g.status <> 'playing' then return _g; end if;
  if _g.state ->> 'ph' = 'vote'
     and _now >= (_g.state ->> 't0')::bigint + (_g.state ->> 'secs')::int * 1000 + 1500 then
    return public.story_resolve(_id);
  elsif _g.state ->> 'ph' = 'show' and _now >= (_g.state ->> 'nxt')::bigint then
    select data into _deck from public.game_private where game_id = _id and who = 'deck';
    update public.games
       set move_no = move_no + 1, updated_at = now(),
           state = (state - 'show' - 'nxt') || jsonb_build_object(
             'rn', (state ->> 'rn')::int + 1, 'ph', 'vote', 't0', _now,
             'scene', public.story_scene(_deck ->> 'sid', _deck ->> 'node'), 'votes', '{}'::jsonb, 'got', '[]'::jsonb)
     where id = _id returning * into _g;
  end if;
  return _g;
end $$;

-- Действия: {"act":"vote","i":0..} — проголосовать (пока идёт голосование, можно передумать), {"act":"tick"} — проверить время.
create or replace function public.story_move(_id uuid, _move jsonb)
returns public.games language plpgsql security definer set search_path = public as $$
declare
  _me    uuid := auth.uid();
  _g     public.games;
  _act   text;
  _i     int;
  _pl    uuid[];
  _votes jsonb;
  _cnt   int;
begin
  if _me is null then raise exception 'not authenticated'; end if;
  select * into _g from public.games where id = _id for update;
  if not found or not public.is_chat_member(_g.chat_id) then
    raise exception 'Игра не найдена' using errcode = 'P0001';
  end if;
  _pl := public.jarr_uuid(_g.state -> 'players');
  if _me <> all (_pl) then raise exception 'Вы не участвуете в этой игре' using errcode = 'P0001'; end if;
  if _g.status = 'waiting' then raise exception 'Игра ещё не началась' using errcode = 'P0001'; end if;
  if _g.status <> 'playing' then return _g; end if;
  _act := coalesce(_move ->> 'act', '');
  if _act not in ('vote', 'tick') then raise exception 'Неизвестное действие' using errcode = 'P0001'; end if;
  _g := public.story_advance(_id);
  if _act = 'tick' or _g.status <> 'playing' then return _g; end if;
  if _g.state ->> 'ph' <> 'vote' then return _g; end if;          -- опоздали: выбор уже сделан
  _cnt := jsonb_array_length(_g.state -> 'scene' -> 'o');
  if coalesce(_move ->> 'i', '') !~ '^[0-9]{1,2}$' or (_move ->> 'i')::int >= _cnt then
    raise exception 'Выберите вариант' using errcode = 'P0001';
  end if;
  _i := (_move ->> 'i')::int;
  _votes := coalesce(_g.state -> 'votes', '{}'::jsonb) || jsonb_build_object(_me::text, _i);
  update public.games
     set state = state || jsonb_build_object('votes', _votes,
           'got', (select coalesce(jsonb_agg(k), '[]'::jsonb) from jsonb_object_keys(_votes) k)),
         move_no = move_no + 1, updated_at = now()
   where id = _id returning * into _g;
  if (select count(*) from jsonb_object_keys(_votes) k where k::uuid = any (_pl)) >= cardinality(_pl) then
    return public.story_resolve(_id);
  end if;
  return _g;
end $$;

create or replace function public.story_remove(_id uuid, _uid uuid)
returns public.games language plpgsql security definer set search_path = public as $$
declare
  _g     public.games;
  _pl    uuid[];
  _pl2   uuid[];
  _i     int;
  _votes jsonb;
  _state jsonb;
begin
  select * into _g from public.games where id = _id for update;
  if not found then return null; end if;
  _pl := public.jarr_uuid(_g.state -> 'players');
  _i := array_position(_pl, _uid);
  if _i is null then return _g; end if;
  _pl2 := _pl[1:_i - 1] || _pl[_i + 1:];
  _votes := coalesce(_g.state -> 'votes', '{}'::jsonb) - (_uid::text);
  _state := _g.state || jsonb_build_object('players', to_jsonb(_pl2), 'votes', _votes,
              'got', (select coalesce(jsonb_agg(k), '[]'::jsonb) from jsonb_object_keys(_votes) k));
  if cardinality(_pl2) < 2 then
    update public.games
       set status = 'finished', result = 'resign', winner = _pl2[1], turn = null,
           state = _state || jsonb_build_object('why', 'left'), move_no = move_no + 1, updated_at = now()
     where id = _id returning * into _g;
    return _g;
  end if;
  update public.games set state = _state, move_no = move_no + 1, updated_at = now()
   where id = _id returning * into _g;
  if _g.state ->> 'ph' = 'vote' and (select count(*) from jsonb_object_keys(_votes) k where k::uuid = any (_pl2)) >= cardinality(_pl2) then
    return public.story_resolve(_id);
  end if;
  return _g;
end $$;

revoke all on function public.story_scene(text, text), public.story_begin(uuid), public.story_resolve(uuid), public.story_advance(uuid),
  public.story_move(uuid, jsonb), public.story_remove(uuid, uuid) from public, anon, authenticated;

-- Сюжеты. Каждая сцена: t — текст, o — варианты. У варианта: t — подпись, n — следующая сцена, hp — как меняется здоровье,
-- r — что вышло, x — запасной исход {p — вероятность, n, hp, r}. Концовка: end = win или lose. Файл можно запускать повторно.
insert into public.story_defs (id, title, nodes) values
('station', 'Станция «Заря»', $j${
 "start": {"t": "Ваш спасательный корабль «Ласточка» пристыковался к молчащей станции «Заря». Шлюз открыт, в коридорах мигает аварийный свет, а на табло горит надпись: «Реактор: 12 минут».",
  "o": [
   {"t": "Идти по главному коридору", "n": "corr", "r": "Вы идёте вдоль мигающих ламп. Станция гудит, как больной зуб."},
   {"t": "Пролезть техническим туннелем", "n": "tunnel", "r": "В туннеле тесно и жарко, зато никто не помешает."},
   {"t": "Сначала осмотреть шлюз", "n": "lock", "r": "На полу шлюза валяется чья-то сумка."}
  ]},
 "lock": {"t": "В сумке лежит карта станции: реактор обведён красным, а у рубки приписка «журнал смотри обязательно».",
  "o": [
   {"t": "Идти в рубку", "n": "bridge", "r": "Карта выводит вас прямо к рубке."},
   {"t": "Идти сразу к реактору", "n": "reactor", "hp": -1, "r": "Короткий путь идёт через жаркий отсек: вы немного обгорели."}
  ]},
 "corr": {"t": "Коридор раздваивается: налево медотсек, направо рубка. На полу блестят липкие следы.",
  "o": [
   {"t": "В медотсек", "n": "med", "r": "Дверь медотсека открывается со скрипом."},
   {"t": "В рубку", "n": "bridge", "r": "Вы быстро добираетесь до рубки."},
   {"t": "Пойти по следам", "n": "vent", "hp": -1, "r": "Следы оказались едким гелем: пара ожогов."}
  ]},
 "tunnel": {"t": "Туннель выводит в машинный зал. Там гудит что-то большое, а у стены стоит ремонтный робот с почти севшим зарядом.",
  "o": [
   {"t": "Зарядить робота от своего ранца", "n": "reactor", "hp": -1, "r": "Робот оживает и ведёт вас короткой дорогой к реактору. Ранец почти разряжен."},
   {"t": "Идти дальше без него", "n": "reactor", "hp": -2, "r": "Путь перекрыт обвалом, приходится протискиваться: ссадины и усталость.",
    "x": {"p": 0.5, "n": "reactor", "hp": 0, "r": "Вам повезло: дорога оказалась свободной."}}
  ]},
 "med": {"t": "В медотсеке лежит аптечка. На шкафу записка: «Не открывать, там человек!». Из шкафа слышен стук.",
  "o": [
   {"t": "Открыть шкаф", "n": "closet", "r": "Из шкафа вываливается перепуганный техник."},
   {"t": "Взять аптечку и идти дальше", "n": "bridge", "hp": 2, "r": "Аптечка пригодилась: силы вернулись."}
  ]},
 "closet": {"t": "Техник рассказывает: охлаждение реактора отключили вручную, включить его можно только вдвоём: рубильник у рубки и клапан у самого реактора.",
  "o": [
   {"t": "Идти с техником к реактору", "n": "reactor", "r": "Техник знает короткий путь."},
   {"t": "Отправить его на корабль, а самим идти в рубку", "n": "bridge", "r": "Техник уходит, а вы идёте к рубке."}
  ]},
 "vent": {"t": "Следы ведут в вентиляцию. Оттуда выбирается дрон-уборщик и мигает лампочкой: просит идти за ним.",
  "o": [
   {"t": "Идти за дроном", "n": "bridge", "r": "Дрон приводит вас к рубке запасным ходом."},
   {"t": "Не доверять и пойти самим", "n": "reactor", "hp": -1, "r": "Вы теряетесь в вентиляции и вылезаете у реактора. Измотаны."}
  ]},
 "bridge": {"t": "В рубке мигает красная кнопка «Экстренный сброс», а на столе раскрыт журнал станции.",
  "o": [
   {"t": "Нажать экстренный сброс", "n": "lose1", "r": "Сброс срабатывает, но совсем не так, как вы ждали."},
   {"t": "Прочитать журнал", "n": "log", "r": "В журнале много нужного."},
   {"t": "Бежать к реактору", "n": "reactor", "r": "Времени мало, и вы бежите."}
  ]},
 "log": {"t": "В журнале сказано: охлаждение отключили вручную, чтобы скрыть утечку. Нужны два человека: один у рубильника, другой у клапана.",
  "o": [
   {"t": "Разделиться: одни у рубильника, другие у клапана", "n": "win1", "hp": -1, "r": "Вы отлично синхронизируетесь."},
   {"t": "Идти всем вместе к клапану", "n": "reactor", "r": "Вы приходите к реактору, но рубильник остался без присмотра."}
  ]},
 "reactor": {"t": "У реактора шкала температуры зашкаливает. Рядом два рычага: красный «Охлаждение» и синий «Аварийный останов».",
  "o": [
   {"t": "Красный: включить охлаждение", "n": "win1", "r": "Реактор шипит и успокаивается.",
    "x": {"p": 0.4, "n": "lose1", "hp": -3, "r": "Охлаждение включилось неверно: давление растёт."}},
   {"t": "Синий: аварийный останов", "n": "win2", "hp": -1, "r": "Реактор гаснет, станция остаётся без питания."}
  ]},
 "win1": {"end": "win", "t": "Реактор остыл, свет в коридорах стал ровным. Экипаж станции выходит из укрытия и благодарит вас: «Заря» спасена, а «Ласточка» уходит домой с почётным грузом."},
 "win2": {"end": "win", "t": "Реактор заглушён, станцию придётся списать, но все люди живы. «Ласточка» уходит с полным трюмом спасённых."},
 "lose1": {"end": "lose", "t": "Реактор вспыхивает. «Ласточка» успевает отстыковаться, но станцию уже не спасти. Вы возвращаетесь с пустыми руками."}
}$j$::jsonb),
('forest', 'Лес Хмурых Огней', $j${
 "start": {"t": "Вы — отряд проводников на краю Леса Хмурых Огней. Три дня назад здесь пропал купеческий караван. Тропа заросла, а между деревьями плавают блуждающие огни. С чего начнём?",
  "o": [
   {"t": "Идти вдоль ручья", "n": "stream", "r": "Ручей журчит, и огни держатся от вас подальше."},
   {"t": "Свернуть на старую просеку", "n": "clearing", "r": "Просека поросла мхом, под ногами хрустят шишки."},
   {"t": "Заглянуть к лесной ведьме", "n": "witch", "r": "Дым из её трубы виден издалека."}
  ]},
 "stream": {"t": "У ручья стоит брошенная повозка, а следы копыт ведут за бревно, перекинутое через воду.",
  "o": [
   {"t": "Перейти по бревну", "n": "mill", "hp": -2, "r": "Бревно скользкое: вы падаете в воду, но выбираетесь.",
    "x": {"p": 0.5, "n": "mill", "hp": 0, "r": "Вы перебираетесь сухими и даже не вспотели."}},
   {"t": "Искать брод ниже по течению", "n": "mill", "hp": -1, "r": "Брод глубокий: вы промокли и замёрзли."}
  ]},
 "clearing": {"t": "На просеке стоит каменный идол с тремя глазницами. В одной блестит красный камень.",
  "o": [
   {"t": "Взять камень", "n": "camp", "r": "Камень тёплый и словно подсказывает дорогу.",
    "x": {"p": 0.5, "n": "camp", "hp": -2, "r": "Идол вздрагивает, и из его пасти вырывается ледяной ветер."}},
   {"t": "Обойти идол стороной", "n": "mill", "r": "Вы обходите идол: тени от него тянутся следом."}
  ]},
 "witch": {"t": "Ведьма щурится: «Хочешь тропу, расскажи правду или отдай блестящее».",
  "o": [
   {"t": "Рассказать правду о походе", "n": "camp", "hp": 1, "r": "Ведьма кивает, наливает вам тёплого отвара и показывает направление."},
   {"t": "Отдать серебряную монету", "n": "mill", "r": "Ведьма прячет монету и машет рукой в сторону мельницы."},
   {"t": "Попытаться обмануть", "n": "bog", "hp": -2, "r": "Ведьма всё поняла и отправляет вас прямиком в болото.",
    "x": {"p": 0.4, "n": "camp", "hp": 0, "r": "Ведьма не заметила обмана и показала тропу."}}
  ]},
 "mill": {"t": "У заброшенной мельницы горят окна. Внутри кто-то тихо поёт.",
  "o": [
   {"t": "Войти через дверь", "n": "camp", "r": "Внутри старик-мельник. Он угощает вас хлебом и показывает путь к лагерю каравана."},
   {"t": "Подкрасться к окну", "n": "camp", "r": "Вы видите мельника и тихо уходите дальше.",
    "x": {"p": 0.5, "n": "camp", "hp": -2, "r": "Залаяла собака, и вам пришлось бежать, получив пару укусов."}}
  ]},
 "bog": {"t": "Болото вздыхает: из тумана выплывают огни и манят вглубь.",
  "o": [
   {"t": "Идти за огнями", "n": "lost", "r": "Огни ведут вас всё дальше и дальше."},
   {"t": "Вернуться и обойти болото", "n": "mill", "hp": -1, "r": "Обход долгий и грязный."}
  ]},
 "lost": {"t": "Вы кружите по болоту, и огни гаснут один за другим. Холодает.",
  "o": [
   {"t": "Звать на помощь", "n": "camp", "hp": -2, "r": "Ваш крик услышали, но и не только друзья."},
   {"t": "Идти по звёздам", "n": "camp", "hp": -1, "r": "Звёзды выводят вас к лагерю, вы продрогли."}
  ]},
 "camp": {"t": "Вы находите лагерь каравана. Люди спят зачарованным сном, а у костра сидит Хозяин Огней: огромная сова с огненными глазами.",
  "o": [
   {"t": "Заговорить с совой", "n": "gate", "r": "Сова поворачивает голову и внимательно вас разглядывает."},
   {"t": "Тихо разбудить людей", "n": "gate", "hp": -1, "r": "Люди не просыпаются, а сова недовольно щёлкает клювом."}
  ]},
 "gate": {"t": "Сова произносит: «Тропа вернётся, если вы скажете три слова правды или заберёте у меня огонь».",
  "o": [
   {"t": "Сказать три слова правды", "n": "win1", "r": "Слова прозвучали, и чары рассеялись.",
    "x": {"p": 0.2, "n": "lose3", "hp": -1, "r": "Слова не прозвучали как надо, и сова теряет терпение."}},
   {"t": "Забрать огонь из костра", "n": "win2", "r": "Огонь вспыхивает в ваших руках, но слушается.",
    "x": {"p": 0.5, "n": "lose2", "hp": -4, "r": "Огонь обжигает руки и вырывается на свободу."}},
   {"t": "Уйти ни с чем", "n": "lose3", "r": "Вы разворачиваетесь и уходите."}
  ]},
 "win1": {"end": "win", "t": "Слова правды рассеяли чары. Люди проснулись, огни погасли, а тропа вернулась. Караван идёт домой, а вы идёте впереди."},
 "win2": {"end": "win", "t": "Вы унесли огонь из костра. Чары спали, люди проснулись, но лес навсегда запомнил вас."},
 "lose2": {"end": "lose", "t": "Огонь вырвался из рук, и лес вспыхнул. Часть каравана удаётся спасти, но вы едва уносите ноги."},
 "lose3": {"end": "lose", "t": "Вы ушли ни с чем. Чары остались, а тропа исчезла навсегда."}
}$j$::jsonb)
on conflict (id) do update set title = excluded.title, nodes = excluded.nodes;

-- Вопросы. Первым записан верный ответ. Файл можно запускать повторно: вопросы обновятся, а не удвоятся.
insert into public.quiz_questions (cat, q, a) values
  ('География', 'Какая река самая длинная в Европе?', array['Волга', 'Дунай', 'Днепр', 'Рейн']),
  ('География', 'Какой океан самый большой по площади?', array['Тихий', 'Атлантический', 'Индийский', 'Северный Ледовитый']),
  ('География', 'Какой город — столица Австралии?', array['Канберра', 'Сидней', 'Мельбурн', 'Брисбен']),
  ('География', 'Как называется самая высокая гора мира?', array['Эверест', 'К2', 'Эльбрус', 'Монблан']),
  ('География', 'Какое озеро самое глубокое в мире?', array['Байкал', 'Танганьика', 'Иссык-Куль', 'Виктория']),
  ('География', 'Какая страна самая большая по площади?', array['Россия', 'Канада', 'Китай', 'США']),
  ('География', 'Какой город — столица Японии?', array['Токио', 'Киото', 'Осака', 'Нагоя']),
  ('География', 'Какой пролив разделяет Европу и Африку?', array['Гибралтарский', 'Босфор', 'Ла-Манш', 'Магелланов']),
  ('География', 'Какая самая большая жаркая пустыня в мире?', array['Сахара', 'Гоби', 'Каракумы', 'Калахари']),
  ('География', 'Какое море самое солёное?', array['Мёртвое', 'Красное', 'Чёрное', 'Балтийское']),
  ('География', 'Какой город — столица Канады?', array['Оттава', 'Торонто', 'Монреаль', 'Ванкувер']),
  ('География', 'В каком городе протекает река Сена?', array['В Париже', 'В Лондоне', 'В Риме', 'В Берлине']),
  ('География', 'Какая страна по форме похожа на сапог?', array['Италия', 'Греция', 'Испания', 'Португалия']),
  ('География', 'Какой остров самый большой в мире?', array['Гренландия', 'Мадагаскар', 'Борнео', 'Новая Гвинея']),
  ('География', 'Какой город — столица Бразилии?', array['Бразилиа', 'Рио-де-Жанейро', 'Сан-Паулу', 'Буэнос-Айрес']),
  ('География', 'Какой город называют «Вечным городом»?', array['Рим', 'Афины', 'Париж', 'Стамбул']),
  ('География', 'На каком материке находится пустыня Атакама?', array['В Южной Америке', 'В Африке', 'В Азии', 'В Австралии']),
  ('География', 'Какая гора самая высокая в Африке?', array['Килиманджаро', 'Гора Кения', 'Монблан', 'Аконкагуа']),
  ('География', 'Какая страна известна своими фьордами?', array['Норвегия', 'Египет', 'Индия', 'Монголия']),
  ('География', 'Какой океан омывает Африку с запада?', array['Атлантический', 'Тихий', 'Индийский', 'Северный Ледовитый']),
  ('География', 'Какой город — столица Турции?', array['Анкара', 'Стамбул', 'Измир', 'Анталья']),
  ('География', 'Какая страна самая маленькая в мире?', array['Ватикан', 'Монако', 'Мальта', 'Лихтенштейн']),
  ('География', 'На какой реке стоит Лондон?', array['На Темзе', 'На Сене', 'На Рейне', 'На Эльбе']),
  ('География', 'Какой материк самый холодный?', array['Антарктида', 'Северная Америка', 'Евразия', 'Австралия']),
  ('География', 'Какой город — столица Египта?', array['Каир', 'Александрия', 'Луксор', 'Асуан']),
  ('География', 'В какой стране находится Тадж-Махал?', array['В Индии', 'В Пакистане', 'В Турции', 'В Иране']),
  ('География', 'Какой город — столица Казахстана?', array['Астана', 'Алматы', 'Шымкент', 'Караганда']),
  ('География', 'Какая река протекает через Каир?', array['Нил', 'Тигр', 'Евфрат', 'Амазонка']),
  ('География', 'Какую страну называют «Страной восходящего солнца»?', array['Японию', 'Китай', 'Корею', 'Таиланд']),
  ('Кыргызстан', 'Какой город — столица Кыргызстана?', array['Бишкек', 'Ош', 'Каракол', 'Нарын']),
  ('Кыргызстан', 'Какое озеро самое большое в Кыргызстане?', array['Иссык-Куль', 'Сон-Куль', 'Чатыр-Куль', 'Кара-Куль']),
  ('Кыргызстан', 'Какая вершина самая высокая в Кыргызстане?', array['Пик Победы', 'Хан-Тенгри', 'Эльбрус', 'Монблан']),
  ('Кыргызстан', 'Как называется великий кыргызский эпос?', array['Манас', 'Алпамыш', 'Джангар', 'Гильгамеш']),
  ('Кыргызстан', 'Как называется конная игра с тушей козла?', array['Кок-бору', 'Тогуз коргоол', 'Ордо', 'Асык']),
  ('Кыргызстан', 'Как называется традиционный кыргызский войлочный головной убор?', array['Ак-калпак', 'Феска', 'Сомбреро', 'Ушанка']),
  ('Кыргызстан', 'Какой напиток делают из кобыльего молока?', array['Кумыс (кымыз)', 'Айран', 'Максым', 'Кефир']),
  ('Кыргызстан', 'Как называется главная площадь Бишкека?', array['Ала-Тоо', 'Красная', 'Дворцовая', 'Тяньаньмэнь']),
  ('Кыргызстан', 'Что изображено внутри солнца на флаге Кыргызстана?', array['Тундук (верх юрты)', 'Звезда', 'Полумесяц', 'Орёл']),
  ('Кыргызстан', 'Сколько лучей у солнца на флаге Кыргызстана?', array['40', '32', '24', '48']),
  ('Кыргызстан', 'Какой город называют южной столицей Кыргызстана?', array['Ош', 'Джалал-Абад', 'Токмок', 'Баткен']),
  ('Кыргызстан', 'Какие горы занимают большую часть Кыргызстана?', array['Тянь-Шань', 'Альпы', 'Анды', 'Кордильеры']),
  ('Кыргызстан', 'Что означает название «Иссык-Куль»?', array['Горячее озеро', 'Синее озеро', 'Солёное озеро', 'Большое озеро']),
  ('Кыргызстан', 'Какой праздник встречают 21 марта как Новый год и приход весны?', array['Нооруз', 'Курман айт', 'Масленица', 'Сабантуй']),
  ('Кыргызстан', 'Какой город — центр Иссык-Кульской области?', array['Каракол', 'Чолпон-Ата', 'Балыкчы', 'Токмок']),
  ('Кыргызстан', 'Какое произведение написал Чингиз Айтматов?', array['«Джамиля»', '«Тихий Дон»', '«Мастер и Маргарита»', '«Война и мир»']),
  ('Кыргызстан', 'Сколько областей в Кыргызстане?', array['7', '5', '9', '12']),
  ('Кыргызстан', 'Какое блюдо называют «пять пальцев»?', array['Бешбармак', 'Лагман', 'Плов', 'Манты']),
  ('Кыргызстан', 'Какой кыргызский музыкальный инструмент трёхструнный?', array['Комуз', 'Балалайка', 'Домбра', 'Гусли']),
  ('Кыргызстан', 'Какое высокогорное озеро известно летними пастбищами и юртами?', array['Сон-Куль', 'Иссык-Куль', 'Байкал', 'Севан']),
  ('Кыргызстан', 'Как называется денежная единица Кыргызстана?', array['Сом', 'Тенге', 'Сум', 'Рубль']),
  ('Кыргызстан', 'Какого числа Кыргызстан отмечает День независимости?', array['31 августа', '9 мая', '1 января', '21 марта']),
  ('Кыргызстан', 'Какая река, сливаясь с Карадарьей, образует Сырдарью?', array['Нарын', 'Чу', 'Талас', 'Амударья']),
  ('Кыргызстан', 'Как называется старинный караван-сарай на Шёлковом пути в Нарынской области?', array['Таш-Рабат', 'Бурана', 'Сары-Челек', 'Манас-Ата']),
  ('Кыргызстан', 'В каком городе находится священная гора Сулайман-Тоо?', array['В Оше', 'В Бишкеке', 'В Караколе', 'В Таласе']),
  ('Кыргызстан', 'Какая древняя башня-минарет стоит недалеко от Токмока?', array['Бурана', 'Таш-Рабат', 'Манас-Ата', 'Шахи-Зинда']),
  ('Наука', 'Какая планета самая большая в Солнечной системе?', array['Юпитер', 'Сатурн', 'Нептун', 'Земля']),
  ('Наука', 'Какой газ необходим человеку для дыхания?', array['Кислород', 'Азот', 'Гелий', 'Водород']),
  ('Наука', 'Сколько костей у взрослого человека?', array['206', '150', '300', '412']),
  ('Наука', 'Какой химический символ у золота?', array['Au', 'Ag', 'Fe', 'Go']),
  ('Наука', 'Какая планета ближе всего к Солнцу?', array['Меркурий', 'Венера', 'Марс', 'Земля']),
  ('Наука', 'Какова примерная скорость света?', array['300 000 км/с', '30 000 км/с', '3 000 000 км/с', '300 км/с']),
  ('Наука', 'Какой орган самый большой у человека?', array['Кожа', 'Печень', 'Лёгкие', 'Кишечник']),
  ('Наука', 'Какую планету называют «красной планетой»?', array['Марс', 'Венера', 'Юпитер', 'Меркурий']),
  ('Наука', 'Сколько планет в Солнечной системе?', array['8', '7', '9', '10']),
  ('Наука', 'Как называется наука о насекомых?', array['Энтомология', 'Орнитология', 'Ихтиология', 'Герпетология']),
  ('Наука', 'Какой газ преобладает в атмосфере Земли?', array['Азот', 'Кислород', 'Углекислый газ', 'Аргон']),
  ('Наука', 'Кто открыл закон всемирного тяготения?', array['Исаак Ньютон', 'Галилео Галилей', 'Альберт Эйнштейн', 'Никола Тесла']),
  ('Наука', 'В каких единицах измеряют силу электрического тока?', array['В амперах', 'В вольтах', 'В ваттах', 'В омах']),
  ('Наука', 'Какое вещество самое твёрдое в природе?', array['Алмаз', 'Золото', 'Железо', 'Кварц']),
  ('Наука', 'Как называется ближайшая к Земле звезда?', array['Солнце', 'Сириус', 'Проксима Центавра', 'Полярная звезда']),
  ('Наука', 'Сколько зубов у взрослого человека, считая зубы мудрости?', array['32', '28', '30', '36']),
  ('Наука', 'Какая кислота содержится в желудочном соке?', array['Соляная', 'Серная', 'Азотная', 'Уксусная']),
  ('Наука', 'Как называется процесс, при котором растения создают питательные вещества на свету?', array['Фотосинтез', 'Дыхание', 'Брожение', 'Испарение']),
  ('Наука', 'Сколько секунд в одном часе?', array['3600', '360', '6000', '1200']),
  ('Наука', 'При какой температуре по Цельсию кипит вода при нормальном давлении?', array['100 °C', '90 °C', '110 °C', '80 °C']),
  ('Наука', 'Какой самый лёгкий газ?', array['Водород', 'Гелий', 'Кислород', 'Азот']),
  ('Наука', 'Какая планета вращается, словно «лёжа на боку»?', array['Уран', 'Земля', 'Марс', 'Юпитер']),
  ('Наука', 'Какой витамин образуется в коже под действием солнца?', array['Витамин D', 'Витамин C', 'Витамин A', 'Витамин B12']),
  ('Наука', 'Сколько цветов в радуге?', array['7', '5', '6', '9']),
  ('Наука', 'Из какого химического элемента состоит алмаз?', array['Из углерода', 'Из кремния', 'Из кальция', 'Из железа']),
  ('Наука', 'Какой металл жидкий при комнатной температуре?', array['Ртуть', 'Свинец', 'Олово', 'Цинк']),
  ('Наука', 'Какая наука изучает растения?', array['Ботаника', 'Зоология', 'Геология', 'Астрономия']),
  ('Наука', 'На какой планете находится Большое красное пятно?', array['На Юпитере', 'На Марсе', 'На Сатурне', 'На Венере']),
  ('Наука', 'У какой планеты самые заметные кольца?', array['У Сатурна', 'У Марса', 'У Меркурия', 'У Венеры']),
  ('Природа', 'Какое наземное животное самое быстрое?', array['Гепард', 'Лев', 'Антилопа', 'Лошадь']),
  ('Природа', 'Сколько ног у паука?', array['8', '6', '10', '12']),
  ('Природа', 'Какая птица самая крупная в мире?', array['Страус', 'Альбатрос', 'Кондор', 'Эму']),
  ('Природа', 'Какое млекопитающее умеет по-настоящему летать?', array['Летучая мышь', 'Белка-летяга', 'Сумчатая летяга', 'Дельфин']),
  ('Природа', 'Какое животное самое большое на Земле?', array['Синий кит', 'Слон', 'Кашалот', 'Жираф']),
  ('Природа', 'Кто из этих существ не насекомое?', array['Паук', 'Муравей', 'Пчела', 'Комар']),
  ('Природа', 'Какое животное самое высокое?', array['Жираф', 'Слон', 'Верблюд', 'Страус']),
  ('Природа', 'Какое из этих млекопитающих откладывает яйца?', array['Утконос', 'Кролик', 'Дельфин', 'Летучая мышь']),
  ('Природа', 'Сколько сердец у осьминога?', array['Три', 'Одно', 'Два', 'Восемь']),
  ('Природа', 'Какая из кошек самая крупная?', array['Тигр', 'Лев', 'Ягуар', 'Леопард']),
  ('Природа', 'Сколько ног у насекомых?', array['6', '4', '8', '10']),
  ('Природа', 'Какое животное называют «кораблём пустыни»?', array['Верблюд', 'Лошадь', 'Осёл', 'Як']),
  ('Природа', 'Как называется детёныш лошади?', array['Жеребёнок', 'Телёнок', 'Ягнёнок', 'Козлёнок']),
  ('Природа', 'Какая птица не летает и живёт в Антарктиде?', array['Пингвин', 'Альбатрос', 'Чайка', 'Полярная сова']),
  ('Технологии', 'Кто основал компанию Microsoft вместе с Полом Алленом?', array['Билл Гейтс', 'Стив Джобс', 'Марк Цукерберг', 'Илон Маск']),
  ('Технологии', 'Как называется операционная система Google для смартфонов?', array['Android', 'iOS', 'Windows', 'Linux']),
  ('Технологии', 'Сколько бит в одном байте?', array['8', '4', '16', '10']),
  ('Технологии', 'Кто создал Всемирную паутину (World Wide Web)?', array['Тим Бернерс-Ли', 'Билл Гейтс', 'Линус Торвальдс', 'Стив Возняк']),
  ('Технологии', 'Какая компания выпустила первый iPhone?', array['Apple', 'Samsung', 'Nokia', 'Google']),
  ('Технологии', 'На каком языке разметки создают веб-страницы?', array['HTML', 'Python', 'SQL', 'C++']),
  ('Технологии', 'В каком году вышел первый iPhone?', array['2007', '2003', '2010', '2012']),
  ('Технологии', 'Как расшифровывается CPU?', array['Центральный процессор', 'Жёсткий диск', 'Оперативная память', 'Видеокарта']),
  ('Технологии', 'Кто основал Facebook?', array['Марк Цукерберг', 'Джек Дорси', 'Илон Маск', 'Ларри Пейдж']),
  ('Технологии', 'Что означает буква «S» в слове HTTPS?', array['Secure — защищённый', 'Speed — скорость', 'Server — сервер', 'Social — социальный']),
  ('Технологии', 'Какой язык программирования назван в честь британской комедийной труппы?', array['Python', 'Java', 'Ruby', 'Swift']),
  ('Технологии', 'Какой компании принадлежит YouTube?', array['Google', 'Apple', 'Meta', 'Microsoft']),
  ('Технологии', 'Что такое пиксель?', array['Наименьшая точка изображения', 'Вид компьютерного вируса', 'Тип процессора', 'Часть клавиатуры']),
  ('История', 'В каком году началась Вторая мировая война?', array['1939', '1914', '1941', '1945']),
  ('История', 'В каком году Юрий Гагарин полетел в космос?', array['1961', '1957', '1969', '1975']),
  ('История', 'Кто первым ступил на поверхность Луны?', array['Нил Армстронг', 'Базз Олдрин', 'Юрий Гагарин', 'Джон Гленн']),
  ('История', 'Кто в 1492 году пересёк Атлантику и открыл Америку для европейцев?', array['Христофор Колумб', 'Фернан Магеллан', 'Васко да Гама', 'Джеймс Кук']),
  ('История', 'Какая империя построила Колизей?', array['Римская', 'Греческая', 'Византийская', 'Персидская']),
  ('История', 'Какая страна подарила США Статую Свободы?', array['Франция', 'Англия', 'Испания', 'Италия']),
  ('История', 'Кто был первым президентом США?', array['Джордж Вашингтон', 'Авраам Линкольн', 'Томас Джефферсон', 'Бенджамин Франклин']),
  ('История', 'Кто основал Монгольскую империю?', array['Чингисхан', 'Тамерлан', 'Аттила', 'Батый']),
  ('История', 'В каком году пала Берлинская стена?', array['1989', '1961', '1991', '1945']),
  ('История', 'Какой город был столицей Российской империи до 1918 года?', array['Санкт-Петербург', 'Москва', 'Киев', 'Новгород']),
  ('История', 'Как назывался древний торговый путь между Китаем и Европой через Центральную Азию?', array['Великий шёлковый путь', 'Янтарный путь', 'Королевская дорога', 'Путь из варяг в греки']),
  ('История', 'Какая цивилизация построила пирамиды в Гизе?', array['Древний Египет', 'Майя', 'Древний Рим', 'Шумеры']),
  ('История', 'В каком году распался СССР?', array['1991', '1985', '1989', '1993']),
  ('История', 'В память о ком построен Тадж-Махал?', array['О жене правителя', 'О матери правителя', 'О сыне правителя', 'О победе в войне']),
  ('История', 'Какая война длилась с 1337 по 1453 год?', array['Столетняя', 'Тридцатилетняя', 'Семилетняя', 'Война роз']),
  ('История', 'Кто изобрёл книгопечатание в Европе в XV веке?', array['Иоганн Гутенберг', 'Леонардо да Винчи', 'Исаак Ньютон', 'Галилео Галилей']),
  ('История', 'Как звали первую в мире женщину-космонавта?', array['Валентина Терешкова', 'Светлана Савицкая', 'Елена Кондакова', 'Салли Райд']),
  ('История', 'Какой город засыпал пеплом вулкан Везувий в 79 году?', array['Помпеи', 'Рим', 'Афины', 'Карфаген']),
  ('История', 'Какой царь основал Санкт-Петербург?', array['Пётр I', 'Иван Грозный', 'Николай II', 'Александр I']),
  ('История', 'Кто создал теорию относительности?', array['Альберт Эйнштейн', 'Исаак Ньютон', 'Нильс Бор', 'Мария Кюри']),
  ('История', 'В каком году прошли первые Олимпийские игры современности?', array['1896', '1900', '1888', '1912']),
  ('История', 'Кто был первым императором Рима?', array['Октавиан Август', 'Юлий Цезарь', 'Нерон', 'Траян']),
  ('История', 'Какой народ построил город Мачу-Пикчу?', array['Инки', 'Майя', 'Ацтеки', 'Египтяне']),
  ('История', 'Кто командовал русской армией в Бородинском сражении?', array['Михаил Кутузов', 'Александр Суворов', 'Пётр Багратион', 'Михаил Барклай-де-Толли']),
  ('История', 'Кто основал династию Великих Моголов в Индии?', array['Бабур', 'Акбар', 'Шах-Джахан', 'Тамерлан']),
  ('История', 'Какой завоеватель сделал своей столицей Самарканд в XIV веке?', array['Тамерлан (Амир Темур)', 'Чингисхан', 'Александр Македонский', 'Хубилай']),
  ('Культура', 'Кто написал роман в стихах «Евгений Онегин»?', array['Александр Пушкин', 'Михаил Лермонтов', 'Николай Гоголь', 'Лев Толстой']),
  ('Культура', 'Сколько струн у классической гитары?', array['6', '4', '7', '12']),
  ('Культура', 'Кто написал трагедию «Ромео и Джульетта»?', array['Уильям Шекспир', 'Чарльз Диккенс', 'Данте Алигьери', 'Мольер']),
  ('Культура', 'Кто написал «Золотой ключик, или Приключения Буратино»?', array['Алексей Толстой', 'Корней Чуковский', 'Эдуард Успенский', 'Николай Носов']),
  ('Культура', 'Кто написал музыку к балету «Лебединое озеро»?', array['Пётр Чайковский', 'Сергей Прокофьев', 'Михаил Глинка', 'Сергей Рахманинов']),
  ('Культура', 'Сколько клавиш у стандартного фортепиано?', array['88', '76', '66', '100']),
  ('Культура', 'Как называется японское искусство складывания бумаги?', array['Оригами', 'Икебана', 'Бонсай', 'Каллиграфия']),
  ('Культура', 'Кто нарисовал картину «Звёздная ночь»?', array['Винсент Ван Гог', 'Клод Моне', 'Пабло Пикассо', 'Сальвадор Дали']),
  ('Культура', 'В каком городе находится музей Лувр?', array['В Париже', 'В Лондоне', 'В Риме', 'В Мадриде']),
  ('Культура', 'Какую сказку написал Ганс Христиан Андерсен?', array['«Снежная королева»', '«Золушка»', '«Красная Шапочка»', '«Спящая красавица»']),
  ('Культура', 'Кто автор книг о Гарри Поттере?', array['Дж. К. Роулинг', 'Дж. Р. Р. Толкин', 'К. С. Льюис', 'Роальд Даль']),
  ('Культура', 'Из какой страны группа The Beatles?', array['Из Великобритании', 'Из США', 'Из Ирландии', 'Из Австралии']),
  ('Культура', 'Сколько нот в музыкальной гамме?', array['7', '5', '8', '12']),
  ('Культура', 'Кто написал роман «Преступление и наказание»?', array['Фёдор Достоевский', 'Лев Толстой', 'Иван Тургенев', 'Антон Чехов']),
  ('Культура', 'Какой танец родом из Аргентины?', array['Танго', 'Вальс', 'Самба', 'Фламенко']),
  ('Культура', 'Кто автор «Алисы в Стране чудес»?', array['Льюис Кэрролл', 'Эдгар По', 'Марк Твен', 'Джонатан Свифт']),
  ('Культура', 'Кто написал роман «Мастер и Маргарита»?', array['Михаил Булгаков', 'Борис Пастернак', 'Александр Солженицын', 'Максим Горький']),
  ('Культура', 'Какое животное эмблема Всемирного фонда дикой природы (WWF)?', array['Панда', 'Тигр', 'Слон', 'Кит']),
  ('Культура', 'В каком городе находится Эрмитаж?', array['В Санкт-Петербурге', 'В Москве', 'В Казани', 'В Киеве']),
  ('Культура', 'Кто написал «Маленького принца»?', array['Антуан де Сент-Экзюпери', 'Жюль Верн', 'Виктор Гюго', 'Александр Дюма']),
  ('Культура', 'Как называется человек, который управляет оркестром?', array['Дирижёр', 'Режиссёр', 'Композитор', 'Солист']),
  ('Культура', 'Какой цвет получится при смешении синего и жёлтого?', array['Зелёный', 'Оранжевый', 'Фиолетовый', 'Коричневый']),
  ('Культура', 'Кто написал «Войну и мир»?', array['Лев Толстой', 'Фёдор Достоевский', 'Иван Бунин', 'Николай Гоголь']),
  ('Культура', 'Какую картину написал Леонардо да Винчи?', array['«Мона Лиза»', '«Девушка с жемчужной серёжкой»', '«Крик»', '«Герника»']),
  ('Спорт', 'Сколько игроков одной команды одновременно на футбольном поле?', array['11', '9', '10', '12']),
  ('Спорт', 'Сколько колец на олимпийском флаге?', array['5', '4', '6', '7']),
  ('Спорт', 'В каком виде спорта используют ракетку и волан?', array['В бадминтоне', 'В теннисе', 'В сквоше', 'В настольном теннисе']),
  ('Спорт', 'В какой стране зародились Олимпийские игры?', array['В Древней Греции', 'В Древнем Риме', 'В Египте', 'В Китае']),
  ('Спорт', 'Сколько минут длится основное время футбольного матча?', array['90', '60', '80', '120']),
  ('Спорт', 'Какая страна родина дзюдо?', array['Япония', 'Китай', 'Корея', 'Монголия']),
  ('Спорт', 'Сколько фигур у каждого игрока в начале шахматной партии?', array['16', '12', '8', '20']),
  ('Спорт', 'Как называется ход, при котором король и ладья меняются местами?', array['Рокировка', 'Гамбит', 'Цугцванг', 'Эндшпиль']),
  ('Спорт', 'Сколько клеток на шахматной доске?', array['64', '48', '72', '100']),
  ('Спорт', 'Какая шахматная фигура ходит буквой «Г»?', array['Конь', 'Слон', 'Ладья', 'Ферзь']),
  ('Спорт', 'Какова длина марафонской дистанции?', array['42 км 195 м', '40 км', '45 км 100 м', '36 км 195 м']),
  ('Спорт', 'В каком виде спорта выступают на брусьях и перекладине?', array['В гимнастике', 'В борьбе', 'В фехтовании', 'В плавании']),
  ('Спорт', 'Сколько игроков одной команды одновременно на баскетбольной площадке?', array['5', '6', '7', '4']),
  ('Спорт', 'В каком виде спорта играют шайбой?', array['В хоккее', 'В гольфе', 'В боулинге', 'В водном поло']),
  ('Разное', 'Сколько месяцев в году имеют 28 дней?', array['Все 12', 'Один', 'Два', 'Шесть']),
  ('Разное', 'Какой фрукт основа гуакамоле?', array['Авокадо', 'Манго', 'Банан', 'Лайм']),
  ('Разное', 'Из чего делают тофу?', array['Из сои', 'Из риса', 'Из пшеницы', 'Из кукурузы']),
  ('Разное', 'Какая страна родина пиццы?', array['Италия', 'Франция', 'Греция', 'США']),
  ('Разное', 'Какого цвета «чёрный ящик» самолёта?', array['Оранжевого', 'Чёрного', 'Красного', 'Белого']),
  ('Разное', 'В какой стране впервые стали пить чай?', array['В Китае', 'В Индии', 'В Японии', 'В Англии']),
  ('Разное', 'Сколько литров в одном кубическом метре?', array['1000', '100', '10 000', '10']),
  ('Разное', 'Сколько дней в високосном году?', array['366', '365', '364', '367']),
  ('Разное', 'Какой праздник отмечают 8 марта?', array['Международный женский день', 'День учителя', 'День Победы', 'День матери']),
  ('Математика', 'Чему приблизительно равно число π?', array['3,14', '2,71', '1,62', '3,41']),
  ('Математика', 'Сколько градусов в прямом угле?', array['90', '45', '180', '60']),
  ('Математика', 'Чему равен квадратный корень из 144?', array['12', '14', '11', '24']),
  ('Математика', 'Сколько сторон у восьмиугольника?', array['8', '6', '7', '10']),
  ('Математика', 'Сколько будет 7 × 8?', array['56', '54', '49', '63']),
  ('Математика', 'Какое из чисел простое?', array['17', '15', '21', '27']),
  ('Математика', 'Чему равна сумма углов треугольника?', array['180°', '90°', '360°', '270°']),
  ('Математика', 'Сколько нулей в числе «миллион»?', array['6', '5', '7', '9']),
  ('Математика', 'Сколько минут в сутках?', array['1440', '1200', '1600', '2400']),
  ('Математика', 'Чему равно 2 в десятой степени?', array['1024', '512', '2048', '1000']),
  ('Математика', 'Сколько штук в дюжине?', array['12', '10', '20', '100']),
  ('Математика', 'Сколько граней у куба?', array['6', '4', '8', '12'])
on conflict (q) do update set cat = excluded.cat, a = excluded.a;

-- Внутренние помощники закрыты от всех; действия игроков открыты только вошедшим.
revoke all on function public.ttt_line(text)           from public, anon, authenticated;
revoke all on function public.game_initial_state(text) from public, anon, authenticated;
revoke all on function public.bs_check_fleet(jsonb)    from public, anon, authenticated;
revoke all on function public.chess_attacked(text, int, boolean)                    from public, anon, authenticated;
revoke all on function public.chess_apply_board(text, int, int, text, int)          from public, anon, authenticated;
revoke all on function public.chess_safe(text, int, int, boolean, int)              from public, anon, authenticated;
revoke all on function public.chess_step(text, text, int, int, int, text)           from public, anon, authenticated;
revoke all on function public.chess_moves(text, boolean, text, int)                 from public, anon, authenticated;
revoke all on function public.chess_dead(text)                                      from public, anon, authenticated;
revoke all on function public.chess_start_board()                                   from public, anon, authenticated;
revoke all on function public.bs_reveal(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.game_create(uuid, text)  from public, anon;
revoke all on function public.game_join(uuid)          from public, anon;
revoke all on function public.game_move(uuid, jsonb)   from public, anon;
revoke all on function public.game_place(uuid, jsonb)  from public, anon;
revoke all on function public.game_resign(uuid)        from public, anon;
revoke all on function public.game_cancel(uuid)        from public, anon;
revoke all on function public.game_draw(uuid, text)  from public, anon;
revoke all on function public.party_min(text), public.party_max(text), public.jarr_text(jsonb), public.jarr_int(jsonb), public.jarr_uuid(jsonb),
  public.arr_shuffle(text[]), public.arr_remove_one(text[], text), public.uno_deck(), public.uno_can(text, text, text),
  public.uno_hand(uuid, uuid), public.uno_put(uuid, uuid, text[], text), public.uno_deckn(uuid), public.uno_take(uuid, int),
  public.party_begin(uuid), public.party_join(uuid), public.party_remove(uuid, uuid), public.party_leave(uuid), public.party_move(uuid, jsonb)
  from public, anon, authenticated;
revoke all on function public.party_start(uuid) from public, anon;
revoke all on function public.party_kick(uuid)  from public, anon;
grant execute on function public.party_start(uuid) to authenticated;
grant execute on function public.party_kick(uuid)  to authenticated;
grant execute on function public.game_create(uuid, text) to authenticated;
grant execute on function public.game_join(uuid)         to authenticated;
grant execute on function public.game_move(uuid, jsonb)  to authenticated;
grant execute on function public.game_place(uuid, jsonb) to authenticated;
grant execute on function public.game_resign(uuid)       to authenticated;
grant execute on function public.game_cancel(uuid)       to authenticated;
grant execute on function public.game_draw(uuid, text) to authenticated;


-- ═══════════════════════════════════════════════════════════════════════════
-- ДУРАК (подкидной, 2–6 игроков, колода 36 карт)
-- ═══════════════════════════════════════════════════════════════════════════
-- Карта — две буквы: масть S♠ H♥ D♦ C♣ и достоинство 6 7 8 9 T(десять) J Q K A. Козырь — масть последней карты колоды.
-- Круг: нападающий кладёт карту, защитник бьёт её старшей картой той же масти или козырем (козырь бьётся только старшим
-- козырем) либо берёт. Подкидывать можно карты, достоинство которых уже есть на столе, но не больше шести карт и не больше,
-- чем у защитника на руке. Отбился: «бито», карты уходят, защитник ходит следующим. Взял: ход переходит дальше.
-- После круга все добирают до шести (сначала нападающие, защитник последним). Дураком становится тот, кто остался с картами.
-- Состояние в games.state: players, cnt (карт у каждого), deckn, trump (масть), tcard, att, def, tbl [{a, d}], taking,
-- passed, out (кто вышел, по порядку), disc (сколько карт в бите), rnd, last, fool, why.

create or replace function public.durak_deck() returns text[] language sql immutable as $$
  select array_agg(s || r) from unnest(array['S','H','D','C']) s, unnest(array['6','7','8','9','T','J','Q','K','A']) r;
$$;

create or replace function public.durak_rank(_c text) returns int language sql immutable as $$
  select position(right(_c, 1) in '6789TJQKA');
$$;

-- Бьёт ли карта _d карту _a при козыре _t.
create or replace function public.durak_beats(_a text, _d text, _t text) returns boolean language sql immutable as $$
  select case when left(_d, 1) = left(_a, 1) then public.durak_rank(_d) > public.durak_rank(_a)
              else left(_d, 1) = _t and left(_a, 1) <> _t end;
$$;

-- Номер следующего по кругу игрока после места _from, который ещё не вышел.
create or replace function public.durak_next(_pl uuid[], _out uuid[], _from int) returns int language plpgsql immutable as $$
declare _n int := cardinality(_pl); _k int; _i int;
begin
  if _from is null or _n = 0 then return null; end if;
  for _k in 1.._n loop
    _i := ((_from - 1 + _k) % _n) + 1;
    if not (_pl[_i] = any (_out)) then return _i; end if;
  end loop;
  return null;
end $$;

-- Сколько карт у каждого игрока (в порядке списка игроков).
create or replace function public.durak_cnt(_gid uuid, _pl uuid[]) returns int[]
language sql stable security definer set search_path = public as $$
  select coalesce(array(
    select coalesce((select jsonb_array_length(p.data -> 'hand') from public.game_private p where p.game_id = _gid and p.who = t.u::text), 0)
      from unnest(_pl) with ordinality t(u, i) order by t.i), '{}'::int[]);
$$;

-- Взять карты сверху колоды (колода не перемешивается: карты в бите больше не возвращаются).
create or replace function public.durak_draw(_gid uuid, _n int) returns text[]
language plpgsql security definer set search_path = public as $$
declare _d text[]; _k int; _out text[];
begin
  select public.jarr_text(data -> 'draw') into _d from public.game_private where game_id = _gid and who = 'deck' for update;
  if _d is null or _n <= 0 then return '{}'::text[]; end if;
  _k := least(_n, cardinality(_d));
  _out := _d[1:_k];
  _d := _d[_k + 1:];
  update public.game_private set data = jsonb_build_object('draw', to_jsonb(_d)) where game_id = _gid and who = 'deck';
  return coalesce(_out, '{}'::text[]);
end $$;

-- Кто следующим может подкинуть: по кругу от нападающего, кроме защитника, вышедших и тех, кто уже сказал «хватит».
-- Подходит только тот, у кого есть карта с достоинством, которое уже лежит на столе. Если таких нет, возвращает пусто.
create or replace function public.durak_next_attacker(_gid uuid, _pl uuid[], _out uuid[], _att uuid, _def uuid, _passed uuid[], _tbl jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  _n     int := cardinality(_pl);
  _ai    int := coalesce(array_position(_pl, _att), 1);
  _k     int;
  _u     uuid;
  _hand  text[];
  _ranks text;
begin
  select coalesce(string_agg(distinct x, ''), '') into _ranks from (
    select right(e ->> 'a', 1) as x from jsonb_array_elements(_tbl) e
    union all
    select right(e ->> 'd', 1) from jsonb_array_elements(_tbl) e where e ->> 'd' is not null) t;
  for _k in 0.._n - 1 loop
    _u := _pl[((_ai - 1 + _k) % _n) + 1];
    continue when _u = _def or _u = any (_out) or _u = any (_passed);
    _hand := coalesce(public.uno_hand(_gid, _u), '{}'::text[]);
    if exists (select 1 from unnest(_hand) h where position(right(h, 1) in _ranks) > 0) then return _u; end if;
  end loop;
  return null;
end $$;

-- Конец круга: добор карт, выход игроков без карт, проверка конца игры, переход хода.
--   _first — кто добирает первым, _def — защитник (добирает последним, если не брал), _next — кто нападает дальше.
create or replace function public.durak_advance(_id uuid, _first uuid, _def uuid, _took boolean, _next uuid, _last jsonb)
returns public.games language plpgsql security definer set search_path = public as $$
declare
  _g     public.games;
  _pl    uuid[];
  _n     int;
  _out   uuid[];
  _order uuid[] := '{}';
  _k     int;
  _fi    int;
  _u     uuid;
  _hand  text[];
  _need  int;
  _cnt   int[];
  _deckn int;
  _live  int;
  _fool  uuid;
  _att   uuid;
  _def2  uuid;
  _ai    int;
begin
  select * into _g from public.games where id = _id for update;
  _pl := public.jarr_uuid(_g.state -> 'players');
  _n := cardinality(_pl);
  _out := public.jarr_uuid(_g.state -> 'out');
  _fi := coalesce(array_position(_pl, _first), array_position(_pl, _next), 1);

  for _k in 0.._n - 1 loop
    _u := _pl[((_fi - 1 + _k) % _n) + 1];
    if _u is distinct from _def and not (_u = any (_out)) then _order := _order || _u; end if;
  end loop;
  if not _took and _def is not null and _def = any (_pl) and not (_def = any (_out)) then _order := _order || _def; end if;
  foreach _u in array _order loop
    _hand := coalesce(public.uno_hand(_id, _u), '{}'::text[]);
    _need := 6 - cardinality(_hand);
    if _need > 0 then
      perform public.uno_put(_id, _u, _hand || public.durak_draw(_id, _need), null);
    end if;
  end loop;

  _deckn := coalesce(public.uno_deckn(_id), 0);
  _cnt := public.durak_cnt(_id, _pl);
  if _deckn = 0 then   -- колоды нет: кто остался без карт, тот вышел
    foreach _u in array _order loop
      if _cnt[array_position(_pl, _u)] = 0 and not (_u = any (_out)) then _out := _out || _u; end if;
    end loop;
  end if;

  select count(*) into _live from unnest(_pl) p where not (p = any (_out));
  if _live <= 1 then
    select p into _fool from unnest(_pl) p where not (p = any (_out)) limit 1;
    update public.games
       set status = 'finished', turn = null, move_no = move_no + 1, updated_at = now(),
           result = case when _fool is null then 'draw' else 'win' end,
           winner = case when _fool is null then null else _out[1] end,
           state = _g.state || jsonb_build_object('out', to_jsonb(_out), 'cnt', to_jsonb(_cnt), 'deckn', _deckn, 'tbl', '[]'::jsonb,
                     'taking', false, 'passed', '[]'::jsonb, 'att', null, 'def', null, 'fool', _fool, 'why', 'done',
                     'last', coalesce(_last, 'null'::jsonb))
     where id = _id returning * into _g;
    return _g;
  end if;

  -- кто нападает дальше: назначенный игрок, а если он вышел, то следующий за ним
  _ai := coalesce(array_position(_pl, _next), _fi);
  if _next is not null and _next = any (_pl) and not (_next = any (_out)) then
    _att := _next;
  else
    _att := _pl[public.durak_next(_pl, _out, _ai)];
  end if;
  _def2 := _pl[public.durak_next(_pl, _out, array_position(_pl, _att))];

  update public.games
     set turn = _att, move_no = move_no + 1, updated_at = now(),
         state = _g.state || jsonb_build_object('out', to_jsonb(_out), 'cnt', to_jsonb(_cnt), 'deckn', _deckn, 'tbl', '[]'::jsonb,
                   'taking', false, 'passed', '[]'::jsonb, 'att', _att, 'def', _def2,
                   'rnd', coalesce((_g.state ->> 'rnd')::int, 1) + 1, 'last', coalesce(_last, 'null'::jsonb))
   where id = _id returning * into _g;
  return _g;
end $$;

-- Круг закончен: защитник отбился (бито) или взял карты.
create or replace function public.durak_resolve(_id uuid, _took boolean)
returns public.games language plpgsql security definer set search_path = public as $$
declare
  _g     public.games;
  _pl    uuid[];
  _out   uuid[];
  _att   uuid;
  _def   uuid;
  _tbl   jsonb;
  _cards text[];
  _next  uuid;
  _num   int;
begin
  select * into _g from public.games where id = _id for update;
  _pl := public.jarr_uuid(_g.state -> 'players');
  _out := public.jarr_uuid(_g.state -> 'out');
  _att := (_g.state ->> 'att')::uuid;
  _def := (_g.state ->> 'def')::uuid;
  _tbl := coalesce(_g.state -> 'tbl', '[]'::jsonb);
  select jsonb_array_length(_tbl) + count(*) filter (where e ->> 'd' is not null) into _num from jsonb_array_elements(_tbl) e;
  if _took then
    select coalesce(array_agg(x), '{}'::text[]) into _cards from (
      select e ->> 'a' as x from jsonb_array_elements(_tbl) e
      union all
      select e ->> 'd' from jsonb_array_elements(_tbl) e where e ->> 'd' is not null) t;
    perform public.uno_put(_id, _def, coalesce(public.uno_hand(_id, _def), '{}'::text[]) || _cards, null);
    _next := _pl[public.durak_next(_pl, _out, array_position(_pl, _def))];
  else
    _next := _def;
    update public.games set state = state || jsonb_build_object('disc', coalesce((state ->> 'disc')::int, 0) + _num) where id = _id;
  end if;
  return public.durak_advance(_id, _att, _def, _took, _next,
           jsonb_build_object('by', _def, 'act', case when _took then 'took' else 'bito' end, 'n', _num));
end $$;

-- Раздать карты и начать. Первым нападает тот, у кого младший козырь (если козырей ни у кого нет, то создатель).
create or replace function public.durak_begin(_id uuid)
returns public.games language plpgsql security definer set search_path = public as $$
declare
  _g    public.games;
  _pl   uuid[];
  _n    int;
  _deck text[];
  _tc   text;
  _k    int;
  _hand text[];
  _c    text;
  _best int := 99;
  _ai   int := 1;
begin
  select * into _g from public.games where id = _id for update;
  if not found then raise exception 'Игра не найдена' using errcode = 'P0001'; end if;
  _pl := public.jarr_uuid(_g.state -> 'players');
  _n := cardinality(_pl);
  _deck := public.arr_shuffle(public.durak_deck());
  _tc := _deck[36];
  for _k in 1.._n loop
    _hand := _deck[(_k - 1) * 6 + 1 : _k * 6];
    perform public.uno_put(_id, _pl[_k], _hand, null);
    foreach _c in array _hand loop
      if left(_c, 1) = left(_tc, 1) and public.durak_rank(_c) < _best then _best := public.durak_rank(_c); _ai := _k; end if;
    end loop;
  end loop;
  insert into public.game_private (game_id, who, data)
  values (_id, 'deck', jsonb_build_object('draw', to_jsonb(coalesce(_deck[_n * 6 + 1:], '{}'::text[]))))
  on conflict (game_id, who) do update set data = excluded.data;
  update public.games
     set status = 'playing', turn = _pl[_ai], move_no = move_no + 1, updated_at = now(),
         state = state || jsonb_build_object('cnt', to_jsonb(public.durak_cnt(_id, _pl)), 'deckn', 36 - _n * 6,
                   'trump', left(_tc, 1), 'tcard', _tc, 'att', _pl[_ai],
                   'def', _pl[public.durak_next(_pl, '{}'::uuid[], _ai)],
                   'tbl', '[]'::jsonb, 'taking', false, 'passed', '[]'::jsonb, 'out', '[]'::jsonb, 'disc', 0, 'rnd', 1,
                   'last', 'null'::jsonb)
   where id = _id returning * into _g;
  return _g;
end $$;

-- Ход в дураке. Варианты:
--   {"act":"play","cards":["H6","D6"]}  — атаковать (первый ход круга: карты одного достоинства) или подкинуть
--   {"act":"beat","i":0,"card":"H9"}   — побить карту на столе под номером i (с нуля)
--   {"act":"take"}                      — защитник берёт все карты со стола
--   {"act":"pass"}                      — нападающий больше не подкидывает («бито», когда все отказались)
create or replace function public.durak_move(_id uuid, _move jsonb)
returns public.games language plpgsql security definer set search_path = public as $$
declare
  _me     uuid := auth.uid();
  _g      public.games;
  _pl     uuid[];
  _out    uuid[];
  _att    uuid;
  _def    uuid;
  _tbl    jsonb;
  _taking boolean;
  _passed uuid[];
  _act    text;
  _trump  text;
  _hand   text[];
  _hand2  text[];
  _cards  text[];
  _c      text;
  _i      int;
  _unc    int;
  _tot    int;
  _defn   int;
  _cap    int;
  _ranks  text;
  _turn   uuid;
  _res    text;
  _last   jsonb;
begin
  if _me is null then raise exception 'not authenticated'; end if;
  select * into _g from public.games where id = _id for update;
  if not found then raise exception 'Игра не найдена' using errcode = 'P0001'; end if;
  if _g.status = 'waiting' then raise exception 'Игра ещё не началась' using errcode = 'P0001'; end if;
  if _g.status <> 'playing' then raise exception 'Игра уже закончилась' using errcode = 'P0001'; end if;
  if _g.turn is distinct from _me then raise exception 'Сейчас не ваш ход' using errcode = 'P0001'; end if;

  _pl := public.jarr_uuid(_g.state -> 'players');
  _out := public.jarr_uuid(_g.state -> 'out');
  _att := (_g.state ->> 'att')::uuid;
  _def := (_g.state ->> 'def')::uuid;
  _tbl := coalesce(_g.state -> 'tbl', '[]'::jsonb);
  _taking := coalesce((_g.state ->> 'taking')::boolean, false);
  _passed := public.jarr_uuid(_g.state -> 'passed');
  _trump := _g.state ->> 'trump';
  _act := _move ->> 'act';
  _hand := coalesce(public.uno_hand(_id, _me), '{}'::text[]);
  _tot := jsonb_array_length(_tbl);
  select count(*) into _unc from jsonb_array_elements(_tbl) e where e ->> 'd' is null;
  _defn := (public.durak_cnt(_id, _pl))[array_position(_pl, _def)];
  select coalesce(string_agg(distinct x, ''), '') into _ranks from (
    select right(e ->> 'a', 1) as x from jsonb_array_elements(_tbl) e
    union all
    select right(e ->> 'd', 1) from jsonb_array_elements(_tbl) e where e ->> 'd' is not null) t;

  if _act = 'play' then
    if _me = _def then raise exception 'Вы отбиваетесь: побейте карту или возьмите' using errcode = 'P0001'; end if;
    _cards := public.jarr_text(_move -> 'cards');
    if cardinality(_cards) = 0 or cardinality(_cards) > 6 then raise exception 'Выберите карты' using errcode = 'P0001'; end if;
    _hand2 := _hand;
    foreach _c in array _cards loop
      if not (_c = any (_hand2)) then raise exception 'У вас нет такой карты' using errcode = 'P0001'; end if;
      _hand2 := public.arr_remove_one(_hand2, _c);
    end loop;
    if _tot = 0 then
      if _me <> _att then raise exception 'Круг начинает нападающий' using errcode = 'P0001'; end if;
      foreach _c in array _cards loop
        if right(_c, 1) <> right(_cards[1], 1) then
          raise exception 'Первой атакой можно положить только карты одного достоинства' using errcode = 'P0001';
        end if;
      end loop;
    else
      foreach _c in array _cards loop
        if position(right(_c, 1) in _ranks) = 0 then
          raise exception 'Подкинуть можно только карту с таким же достоинством, как на столе' using errcode = 'P0001';
        end if;
      end loop;
    end if;
    if _tot + cardinality(_cards) > 6 then raise exception 'На столе не больше шести карт' using errcode = 'P0001'; end if;
    if _unc + cardinality(_cards) > _defn then
      raise exception 'Нельзя подкинуть больше карт, чем у защитника на руке' using errcode = 'P0001';
    end if;
    foreach _c in array _cards loop
      _tbl := _tbl || jsonb_build_array(jsonb_build_object('a', _c));
    end loop;
    perform public.uno_put(_id, _me, _hand2, null);
    _passed := '{}'::uuid[];
    _last := jsonb_build_object('by', _me, 'act', case when _tot = 0 then 'attack' else 'throw' end, 'cards', to_jsonb(_cards));
    if _taking then
      _cap := least(6 - (_tot + cardinality(_cards)), _defn - (_unc + cardinality(_cards)));
      _turn := case when _cap > 0 then public.durak_next_attacker(_id, _pl, _out, _att, _def, _passed, _tbl) end;
      if _turn is null then _res := 'took'; _turn := _me; end if;
    else
      _turn := _def;
    end if;

  elsif _act = 'beat' then
    if _me <> _def then raise exception 'Отбивается защитник' using errcode = 'P0001'; end if;
    if _taking then raise exception 'Вы уже берёте карты' using errcode = 'P0001'; end if;
    _i := case when (_move ->> 'i') ~ '^[0-9]+$' then (_move ->> 'i')::int end;
    if _i is null or _i >= _tot then raise exception 'Выберите карту на столе' using errcode = 'P0001'; end if;
    if (_tbl -> _i) ->> 'd' is not null then raise exception 'Эта карта уже побита' using errcode = 'P0001'; end if;
    _c := _move ->> 'card';
    if _c is null or not (_c = any (_hand)) then raise exception 'У вас нет такой карты' using errcode = 'P0001'; end if;
    if not public.durak_beats((_tbl -> _i) ->> 'a', _c, _trump) then
      raise exception 'Этой картой не побить' using errcode = 'P0001';
    end if;
    _tbl := jsonb_set(_tbl, array[_i::text, 'd'], to_jsonb(_c));
    perform public.uno_put(_id, _me, public.arr_remove_one(_hand, _c), null);
    _unc := _unc - 1;
    _defn := _defn - 1;
    _last := jsonb_build_object('by', _me, 'act', 'beat', 'card', _c, 'i', _i);
    if _unc > 0 then
      _turn := _me;
    else
      _cap := least(6 - _tot, _defn);
      _turn := case when _cap > 0 then public.durak_next_attacker(_id, _pl, _out, _att, _def, '{}'::uuid[], _tbl) end;
      if _turn is null then _res := 'bito'; _turn := _me; end if;
    end if;

  elsif _act = 'take' then
    if _me <> _def then raise exception 'Берёт защитник' using errcode = 'P0001'; end if;
    if _taking or _unc = 0 then raise exception 'Сейчас нельзя взять карты' using errcode = 'P0001'; end if;
    _taking := true;
    _passed := '{}'::uuid[];
    _cap := least(6 - _tot, _defn - _unc);
    _turn := case when _cap > 0 then public.durak_next_attacker(_id, _pl, _out, _att, _def, _passed, _tbl) end;
    if _turn is null then _res := 'took'; _turn := _me; end if;
    _last := jsonb_build_object('by', _me, 'act', 'take');

  elsif _act = 'pass' then
    if _me = _def then raise exception 'Защитник бьёт карты или берёт' using errcode = 'P0001'; end if;
    if _tot = 0 then raise exception 'Сначала нужно атаковать' using errcode = 'P0001'; end if;
    if not _taking and _unc > 0 then raise exception 'Защитник ещё отбивается' using errcode = 'P0001'; end if;
    _passed := _passed || _me;
    _turn := public.durak_next_attacker(_id, _pl, _out, _att, _def, _passed, _tbl);
    if _turn is null then _res := case when _taking then 'took' else 'bito' end; _turn := _me; end if;
    _last := jsonb_build_object('by', _me, 'act', 'pass');

  else
    raise exception 'Неизвестный ход' using errcode = 'P0001';
  end if;

  update public.games
     set turn = _turn, move_no = move_no + 1, updated_at = now(),
         state = state || jsonb_build_object('tbl', _tbl, 'taking', _taking, 'passed', to_jsonb(_passed),
                   'cnt', to_jsonb(public.durak_cnt(_id, _pl)), 'last', _last)
   where id = _id returning * into _g;
  if _res is not null then return public.durak_resolve(_id, _res = 'took'); end if;
  return _g;
end $$;

-- Игрок вышел из игры (сам или за долгое молчание). Круг сбрасывается, карты со стола уходят в бито.
create or replace function public.durak_remove(_id uuid, _uid uuid)
returns public.games language plpgsql security definer set search_path = public as $$
declare
  _g     public.games;
  _pl    uuid[];
  _pl2   uuid[];
  _i     int;
  _out   uuid[];
  _att   uuid;
  _def   uuid;
  _next  uuid;
  _lost  int;
  _state jsonb;
begin
  select * into _g from public.games where id = _id for update;
  if not found then return null; end if;
  _pl := public.jarr_uuid(_g.state -> 'players');
  _i := array_position(_pl, _uid);
  if _i is null then return _g; end if;
  _att := (_g.state ->> 'att')::uuid;
  _def := (_g.state ->> 'def')::uuid;
  _out := public.jarr_uuid(_g.state -> 'out');
  _pl2 := _pl[1:_i - 1] || _pl[_i + 1:];
  _next := case when _uid = _att then _pl[public.durak_next(_pl, _out || _uid, _i)] else _att end;
  _lost := coalesce(cardinality(public.uno_hand(_id, _uid)), 0)
         + coalesce(jsonb_array_length(_g.state -> 'tbl'), 0)
         + coalesce((select count(*) from jsonb_array_elements(coalesce(_g.state -> 'tbl', '[]'::jsonb)) e where e ->> 'd' is not null), 0);
  delete from public.game_private where game_id = _id and who = _uid::text;
  _out := array_remove(_out, _uid);
  _state := _g.state || jsonb_build_object('players', to_jsonb(_pl2), 'out', to_jsonb(_out), 'tbl', '[]'::jsonb, 'taking', false,
              'passed', '[]'::jsonb, 'disc', coalesce((_g.state ->> 'disc')::int, 0) + _lost,
              'cnt', to_jsonb(public.durak_cnt(_id, _pl2)));
  if cardinality(_pl2) < 2 then
    update public.games
       set status = 'finished', result = 'resign', winner = _pl2[1], turn = null,
           state = _state || jsonb_build_object('why', 'left', 'fool', null, 'att', null, 'def', null,
                     'last', jsonb_build_object('by', _uid, 'act', 'left')),
           move_no = move_no + 1, updated_at = now()
     where id = _id returning * into _g;
    return _g;
  end if;
  update public.games set state = _state, move_no = move_no + 1, updated_at = now() where id = _id returning * into _g;
  return public.durak_advance(_id, _next, case when _def = _uid then null else _def end, false, _next,
           jsonb_build_object('by', _uid, 'act', 'left'));
end $$;

revoke all on function public.durak_deck(), public.durak_rank(text), public.durak_beats(text, text, text), public.durak_next(uuid[], uuid[], int),
  public.durak_cnt(uuid, uuid[]), public.durak_draw(uuid, int), public.durak_next_attacker(uuid, uuid[], uuid[], uuid, uuid, uuid[], jsonb),
  public.durak_advance(uuid, uuid, uuid, boolean, uuid, jsonb), public.durak_resolve(uuid, boolean), public.durak_begin(uuid),
  public.durak_move(uuid, jsonb), public.durak_remove(uuid, uuid) from public, anon, authenticated;
