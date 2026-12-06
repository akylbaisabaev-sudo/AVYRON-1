// Manual formatting: Hermes/Android locale support is inconsistent, so we avoid toLocale*.

const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);

const MONTHS = [
  "января", "февраля", "марта", "апреля", "мая", "июня",
  "июля", "августа", "сентября", "октября", "ноября", "декабря",
];
const WEEKDAYS = ["вс", "пн", "вт", "ср", "чт", "пт", "сб"];

export const toDateSafe = (iso?: string | null) => {
  if (!iso) return null;
  const d = new Date(iso);
  return isNaN(d.getTime()) ? null : d;
};

const toDate = (iso?: string) => {
  if (!iso) return null;
  const d = new Date(iso);
  return isNaN(d.getTime()) ? null : d;
};

export const isSameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

const isYesterday = (d: Date) => {
  const y = new Date();
  y.setDate(y.getDate() - 1);
  return isSameDay(d, y);
};

export const formatClock = (iso?: string) => {
  const d = toDate(iso);
  return d ? `${pad(d.getHours())}:${pad(d.getMinutes())}` : "";
};

export const formatDayLabel = (iso?: string) => {
  const d = toDate(iso);
  if (!d) return "";
  const now = new Date();
  if (isSameDay(d, now)) return "Сегодня";
  if (isYesterday(d)) return "Вчера";
  const base = `${d.getDate()} ${MONTHS[d.getMonth()]}`;
  return d.getFullYear() === now.getFullYear() ? base : `${base} ${d.getFullYear()}`;
};

export const formatListTime = (iso?: string) => {
  const d = toDate(iso);
  if (!d) return "";
  const now = new Date();
  if (isSameDay(d, now)) return formatClock(iso);
  if (isYesterday(d)) return "Вчера";
  const diffDays = (now.getTime() - d.getTime()) / 86400000;
  if (diffDays < 7) return WEEKDAYS[d.getDay()];
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${String(d.getFullYear()).slice(2)}`;
};

export const formatCallTime = (iso?: string) => {
  const d = toDate(iso);
  if (!d) return "";
  const now = new Date();
  if (isSameDay(d, now)) return `Сегодня, ${formatClock(iso)}`;
  if (isYesterday(d)) return `Вчера, ${formatClock(iso)}`;
  return `${d.getDate()} ${MONTHS[d.getMonth()]}, ${formatClock(iso)}`;
};

/** Размер файла человеку: 540 КБ, 2.4 МБ, 1.1 ГБ. */
export const formatFileSize = (bytes?: number): string => {
  if (!bytes || bytes <= 0) return "";
  if (bytes < 1024) return `${bytes} Б`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} КБ`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} МБ`;
  const gb = mb / 1024;
  return `${gb < 10 ? gb.toFixed(1) : Math.round(gb)} ГБ`;
};

/** Скорость передачи: 820 КБ/с, 1.4 МБ/с. Пустая строка, пока скорость неизвестна. */
export const formatSpeed = (bytesPerSec?: number): string => {
  if (!bytesPerSec || bytesPerSec < 1024) return "";
  return `${formatFileSize(Math.round(bytesPerSec))}/с`;
};

export const formatDuration = (sec?: number) => {
  if (!sec) return "";
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m > 0 ? `${m} мин ${s} с` : `${s} с`;
};

export const pluralRu = (n: number, one: string, few: string, many: string) => {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
};

/**
 * «был(а) недавно» из метки времени базы.
 * Если человек скрыл время захода, поле не приходит — тогда расплывчатый текст.
 */
export const formatLastSeen = (iso?: string | null): string => {
  if (!iso) return "был(а) недавно";
  const d = toDateSafe(iso);
  if (!d) return "был(а) недавно";

  const diffMin = Math.floor((Date.now() - d.getTime()) / 60000);
  if (diffMin < 0) return "в сети";
  if (diffMin < 1) return "был(а) только что";
  if (diffMin < 60) return `был(а) ${diffMin} ${pluralRu(diffMin, "минуту", "минуты", "минут")} назад`;

  const now = new Date();
  if (isSameDay(d, now)) {
    const h = Math.floor(diffMin / 60);
    return `был(а) ${h} ${pluralRu(h, "час", "часа", "часов")} назад`;
  }

  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  if (isSameDay(d, yesterday)) return `был(а) вчера в ${formatClock(iso)}`;

  const diffDays = Math.floor(diffMin / 1440);
  if (diffDays < 7) return `был(а) ${diffDays} ${pluralRu(diffDays, "день", "дня", "дней")} назад`;

  return `был(а) ${formatDayLabel(iso)}`;
};

/** До какого момента действует блокировка, человеческим языком. */
export const formatBanUntil = (iso?: string | null): string => {
  if (!iso) return "навсегда";
  const d = toDateSafe(iso);
  if (!d) return "навсегда";
  const left = d.getTime() - Date.now();
  if (left <= 0) return "срок истёк";
  const days = Math.ceil(left / 86400000);
  const hours = Math.ceil(left / 3600000);
  if (left >= 86400000) return `ещё ${days} ${pluralRu(days, "день", "дня", "дней")}`;
  if (left >= 3600000) return `ещё ${hours} ${pluralRu(hours, "час", "часа", "часов")}`;
  const mins = Math.max(1, Math.floor(left / 60000));
  return `ещё ${mins} ${pluralRu(mins, "минуту", "минуты", "минут")}`;
};
