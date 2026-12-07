/** Морской бой: поле 10×10, клетки 0..99 (ряд * 10 + столбец). Флот: 1×4, 2×3, 3×2, 4×1. */
export const SIZE = 10;
export const FLEET = [4, 3, 3, 2, 2, 2, 1, 1, 1, 1];

/** Клетка или любая из соседних (с углами) уже занята? Корабли не должны касаться друг друга. */
const crowded = (taken: boolean[], cell: number): boolean => {
  const r = Math.floor(cell / SIZE);
  const c = cell % SIZE;
  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      const nr = r + dr;
      const nc = c + dc;
      if (nr < 0 || nr >= SIZE || nc < 0 || nc >= SIZE) continue;
      if (taken[nr * SIZE + nc]) return true;
    }
  }
  return false;
};

/** Случайная расстановка по правилам: сначала большие корабли, при неудаче начинаем сначала. */
export const randomFleet = (): number[][] => {
  for (let attempt = 0; attempt < 500; attempt++) {
    const taken: boolean[] = new Array(SIZE * SIZE).fill(false);
    const ships: number[][] = [];
    let ok = true;
    for (const len of FLEET) {
      let placed = false;
      for (let tries = 0; tries < 200 && !placed; tries++) {
        const horiz = Math.random() < 0.5;
        const r = Math.floor(Math.random() * (horiz ? SIZE : SIZE - len + 1));
        const c = Math.floor(Math.random() * (horiz ? SIZE - len + 1 : SIZE));
        const cells = Array.from({ length: len }, (_, k) => (horiz ? r * SIZE + c + k : (r + k) * SIZE + c));
        if (cells.some((cell) => crowded(taken, cell))) continue;
        cells.forEach((cell) => (taken[cell] = true));
        ships.push(cells);
        placed = true;
      }
      if (!placed) {
        ok = false;
        break;
      }
    }
    if (ok) return ships;
  }
  // Практически недостижимо: запасная расстановка, заведомо правильная
  return [[0, 1, 2, 3], [5, 6, 7], [20, 21, 22], [9, 19], [24, 25], [40, 41], [49], [60], [63], [66]];
};

/** Как выглядит последний выстрел для подписи над полем. */
export type LastShot = { by: "h" | "g"; cell: number; res: "miss" | "hit" | "sunk" };

/** Сколько кораблей каждой длины должно стоять: индекс = число палуб. */
export const FLEET_COUNTS: Record<number, number> = { 4: 1, 3: 2, 2: 3, 1: 4 };
export const FLEET_SIZE = FLEET.length;

/** Сколько кораблей каждой длины ещё не поставлено. */
export const remainingShips = (ships: number[][]): Record<number, number> => {
  const left: Record<number, number> = { ...FLEET_COUNTS };
  for (const s of ships) left[s.length] = Math.max(0, (left[s.length] ?? 0) - 1);
  return left;
};

/** Клетки корабля длиной len, начиная с клетки cell, вправо или вниз. Если корабль не помещается, сдвигаем его от края. */
export const shipAt = (len: number, cell: number, horizontal: boolean): number[] => {
  let r = Math.floor(cell / SIZE);
  let c = cell % SIZE;
  if (horizontal) c = Math.min(c, SIZE - len);
  else r = Math.min(r, SIZE - len);
  return Array.from({ length: len }, (_, k) => (horizontal ? r * SIZE + c + k : (r + k) * SIZE + c));
};

/** Можно ли поставить такой корабль: не на другой корабль и не вплотную к нему (даже углом). */
export const canPlaceShip = (ships: number[][], cells: number[]): boolean => {
  const taken: boolean[] = new Array(SIZE * SIZE).fill(false);
  for (const s of ships) for (const cell of s) taken[cell] = true;
  return !cells.some((cell) => crowded(taken, cell));
};

/** Корабль, которому принадлежит клетка (или -1). */
export const shipIndexAt = (ships: number[][], cell: number): number => ships.findIndex((s) => s.includes(cell));

/** Стоит ли корабль горизонтально (однопалубный считаем горизонтальным). */
export const isHorizontal = (ship: number[]): boolean => ship.length < 2 || ship[1] - ship[0] === 1;
