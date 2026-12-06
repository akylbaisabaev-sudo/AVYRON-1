/**
 * Физика бильярда. Стол 2000 × 1000, шар диаметром 72. Тот, кто бьёт, считает удар у себя на телефоне и присылает итог,
 * а соперник по тем же числам (расстановка до удара, угол, сила) проигрывает ту же картину как анимацию.
 * Расчёт идёт фиксированными шагами, поэтому у всех получается одно и то же.
 */
export const W = 2000;
export const H = 1000;
export const R = 36;

/** Шар: [номер, x, y]. Номер 0 — белый (биток). */
export type Ball = [number, number, number];

/** Лузы: x, y и радиус захвата центра шара. */
export const POCKETS: [number, number, number][] = [
  [0, 0, 80],
  [W / 2, 0, 64],
  [W, 0, 80],
  [0, H, 80],
  [W / 2, H, 64],
  [W, H, 80],
];

const STEP = 1 / 120; // шаг расчёта, секунд
const EVERY = 2; // в анимацию идёт каждый второй шаг: 60 кадров в секунду
const MAX_STEPS = 1500; // не дольше 12,5 секунды
const MAX_SPEED = 3300; // скорость при полной силе, единиц в секунду
const WALL_KEEP = 0.8; // сколько скорости остаётся после удара о борт
const BALL_KEEP = 0.97; // упругость шаров
const DRAG = 0.9936; // торможение на каждом шаге
const ROLL = 150; // постоянное торможение, единиц в секунду за секунду
const STOP = 9; // медленнее этого шар стоит

export const BALL_COLORS = ["#F5F5F0", "#FACC15", "#3B82F6", "#EF4444", "#8B5CF6", "#F97316", "#22C55E", "#9F1239"];

export interface ShotSim {
  /** номера шаров в порядке кадров */
  ids: number[];
  /** кадры: x и y каждого шара подряд */
  frames: Float32Array[];
  /** номер кадра, в котором шар упал в лузу */
  out: Record<number, number>;
  /** расстановка после удара (целые числа) */
  final: Ball[];
  /** какие цветные шары забиты */
  pocketed: number[];
  /** белый шар упал в лузу */
  scratch: boolean;
}

export function simulateShot(from: Ball[], angleMilli: number, power: number): ShotSim {
  const n = from.length;
  const ids = from.map((b) => b[0]);
  const x = from.map((b) => b[1]);
  const y = from.map((b) => b[2]);
  const vx = new Array<number>(n).fill(0);
  const vy = new Array<number>(n).fill(0);
  const alive = new Array<boolean>(n).fill(true);
  const out: Record<number, number> = {};
  const cue = ids.indexOf(0);
  const a = angleMilli / 1000;
  const v0 = (Math.max(1, Math.min(1000, power)) / 1000) * MAX_SPEED;
  if (cue >= 0) {
    vx[cue] = Math.cos(a) * v0;
    vy[cue] = Math.sin(a) * v0;
  }
  const frames: Float32Array[] = [];
  const snap = () => {
    const f = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      f[i * 2] = x[i];
      f[i * 2 + 1] = y[i];
    }
    frames.push(f);
  };
  snap();

  for (let step = 1; step <= MAX_STEPS; step++) {
    let moving = false;
    for (let i = 0; i < n; i++) {
      if (!alive[i]) continue;
      let sp = Math.hypot(vx[i], vy[i]);
      if (sp > 0) {
        x[i] += vx[i] * STEP;
        y[i] += vy[i] * STEP;
        sp = Math.max(0, sp * DRAG - ROLL * STEP);
        if (sp < STOP) {
          vx[i] = 0;
          vy[i] = 0;
        } else {
          const k = sp / Math.hypot(vx[i], vy[i]);
          vx[i] *= k;
          vy[i] *= k;
          moving = true;
        }
      }
      // борта
      if (x[i] < R) {
        x[i] = R;
        vx[i] = Math.abs(vx[i]) * WALL_KEEP;
      } else if (x[i] > W - R) {
        x[i] = W - R;
        vx[i] = -Math.abs(vx[i]) * WALL_KEEP;
      }
      if (y[i] < R) {
        y[i] = R;
        vy[i] = Math.abs(vy[i]) * WALL_KEEP;
      } else if (y[i] > H - R) {
        y[i] = H - R;
        vy[i] = -Math.abs(vy[i]) * WALL_KEEP;
      }
      // лузы
      for (const [px, py, pr] of POCKETS) {
        if ((x[i] - px) ** 2 + (y[i] - py) ** 2 < pr * pr) {
          alive[i] = false;
          out[ids[i]] = Math.floor(step / EVERY);
          vx[i] = 0;
          vy[i] = 0;
          break;
        }
      }
    }
    // столкновения шаров
    for (let i = 0; i < n; i++) {
      if (!alive[i]) continue;
      for (let j = i + 1; j < n; j++) {
        if (!alive[j]) continue;
        const dx = x[j] - x[i];
        const dy = y[j] - y[i];
        const d2 = dx * dx + dy * dy;
        if (d2 >= 4 * R * R || d2 === 0) continue;
        const d = Math.sqrt(d2);
        const nx = dx / d;
        const ny = dy / d;
        const push = (2 * R - d) / 2;
        x[i] -= nx * push;
        y[i] -= ny * push;
        x[j] += nx * push;
        y[j] += ny * push;
        const rv = (vx[i] - vx[j]) * nx + (vy[i] - vy[j]) * ny;
        if (rv > 0) {
          const imp = (rv * (1 + BALL_KEEP)) / 2;
          vx[i] -= imp * nx;
          vy[i] -= imp * ny;
          vx[j] += imp * nx;
          vy[j] += imp * ny;
          moving = true;
        }
      }
    }
    if (step % EVERY === 0) snap();
    if (!moving) break;
  }
  // последний кадр обязательно: шары стоят там, где остановились
  snap();

  // растащить шары, которые остановились слишком близко друг к другу, и привести к целым числам
  for (let it = 0; it < 12; it++) {
    for (let i = 0; i < n; i++) {
      if (!alive[i]) continue;
      for (let j = i + 1; j < n; j++) {
        if (!alive[j]) continue;
        const dx = x[j] - x[i];
        const dy = y[j] - y[i];
        const d = Math.hypot(dx, dy);
        if (d >= 2 * R || d === 0) continue;
        const push = (2 * R - d) / 2 + 0.01;
        x[i] -= (dx / d) * push;
        y[i] -= (dy / d) * push;
        x[j] += (dx / d) * push;
        y[j] += (dy / d) * push;
      }
      x[i] = Math.max(R, Math.min(W - R, x[i]));
      y[i] = Math.max(R, Math.min(H - R, y[i]));
    }
  }
  const final: Ball[] = [];
  const pocketed: number[] = [];
  let scratch = false;
  for (let i = 0; i < n; i++) {
    if (alive[i]) final.push([ids[i], Math.round(x[i]), Math.round(y[i])]);
    else if (ids[i] === 0) scratch = true;
    else pocketed.push(ids[i]);
  }
  return { ids, frames, out, final, pocketed, scratch };
}
