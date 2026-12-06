/**
 * Все звуки AVYRON записаны нотами: [частота Гц, начало с, длительность с, громкость 0…1].
 * В браузере их играет Web Audio (notify.ts), на телефоне нотами строится короткий файл (soundRender.ts, notify.native.ts).
 * Благодаря этому звуки одинаковы везде, а менять их нужно в одном месте.
 */
export type Note = [freq: number, at: number, dur: number, volume?: number];

export type NotifySoundKey = "default" | "aurora" | "crystal" | "nebula" | "pulse" | "stellar" | "none";

export const DEFAULT_VOLUME = 0.07;

/** Звуки новых сообщений (по выбору в настройках чата). «none» — тишина. */
export const MESSAGE_SCORES: Record<Exclude<NotifySoundKey, "none">, Note[]> = {
  default: [
    [880, 0, 0.1],
    [1245, 0.07, 0.14],
  ],
  aurora: [
    [523, 0, 0.15, 0.06],
    [659, 0.12, 0.15, 0.06],
    [784, 0.24, 0.22, 0.05],
  ],
  crystal: [
    [1047, 0, 0.08, 0.07],
    [1319, 0.06, 0.08, 0.07],
    [1568, 0.12, 0.12, 0.05],
    [2093, 0.2, 0.18, 0.03],
  ],
  nebula: [
    [392, 0, 0.25, 0.05],
    [523, 0.18, 0.25, 0.05],
    [659, 0.36, 0.3, 0.04],
  ],
  pulse: [
    [440, 0, 0.06, 0.08],
    [440, 0.12, 0.06, 0.08],
    [880, 0.24, 0.1, 0.06],
  ],
  stellar: [
    [698, 0, 0.12, 0.06],
    [880, 0.1, 0.12, 0.06],
    [1047, 0.2, 0.12, 0.05],
    [1319, 0.3, 0.2, 0.04],
  ],
};

/** Негромкий щелчок на отправку. */
export const SENT_SCORE: Note[] = [[660, 0, 0.07, 0.04]];

/** Входящий звонок: повторяется каждые RING_EVERY_MS. */
export const RING_SCORE: Note[] = [
  [620, 0, 0.32, 0.09],
  [780, 0.36, 0.32, 0.09],
];
export const RING_EVERY_MS = 1800;

/** Гудок на исходящем звонке: тише и реже. */
export const DIAL_SCORE: Note[] = [[440, 0, 0.5, 0.035]];
export const DIAL_EVERY_MS = 2600;
