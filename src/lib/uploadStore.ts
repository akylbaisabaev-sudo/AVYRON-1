import { useSyncExternalStore } from "react";

/**
 * Прогресс отправки сообщения с файлами.
 * Лежит вне React-контекста: проценты меняются много раз в секунду, и перерисовывать из-за них весь чат нельзя.
 * Пузырь сообщения подписывается только на своё сообщение (useUpload).
 */

export interface UploadItem {
  loaded: number;
  total: number;
  done: boolean;
}

export interface UploadState {
  /** сколько всего байт и сколько уже передано по всем файлам сообщения */
  total: number;
  loaded: number;
  /** байт/с, сглаженно; 0 пока неизвестно */
  speed: number;
  /** по каждому вложению (по localId) */
  items: Record<string, UploadItem>;
  /** какой по счёту файл грузится сейчас (с 1) и сколько их всего */
  index: number;
  count: number;
}

const states = new Map<string, UploadState>();
const subs = new Map<string, Set<() => void>>();
const lastNotify = new Map<string, number>();
const timers = new Map<string, any>();
const sample = new Map<string, { t: number; loaded: number }>();

const emit = (id: string) => {
  lastNotify.set(id, Date.now());
  subs.get(id)?.forEach((f) => f());
};

/** Не чаще раза в ~100 мс, но последнее значение не теряем. */
const schedule = (id: string, now = false) => {
  if (now) {
    clearTimeout(timers.get(id));
    timers.delete(id);
    emit(id);
    return;
  }
  if (timers.has(id)) return;
  const wait = Math.max(0, 100 - (Date.now() - (lastNotify.get(id) || 0)));
  timers.set(
    id,
    setTimeout(() => {
      timers.delete(id);
      emit(id);
    }, wait)
  );
};

/** Начинаем отправку: заранее знаем размеры файлов, чтобы общий процент не прыгал. */
export const beginUpload = (id: string, files: { id: string; total: number }[]) => {
  const items: Record<string, UploadItem> = {};
  let total = 0;
  files.forEach((f) => {
    items[f.id] = { loaded: 0, total: f.total, done: false };
    total += f.total;
  });
  states.set(id, { total, loaded: 0, speed: 0, items, index: 1, count: files.length });
  sample.set(id, { t: Date.now(), loaded: 0 });
  schedule(id, true);
};

export const reportProgress = (id: string, attId: string, loaded: number, total?: number) => {
  const s = states.get(id);
  if (!s) return;
  const it = s.items[attId];
  if (!it) return;
  const items = { ...s.items, [attId]: { ...it, loaded: Math.min(loaded, total || it.total || loaded), total: total || it.total } };
  let sum = 0;
  let tot = 0;
  let idx = 0;
  const keys = Object.keys(items);
  keys.forEach((k, i) => {
    sum += items[k].loaded;
    tot += items[k].total;
    if (!items[k].done && !idx) idx = i + 1;
  });
  // скорость — по окну не короче четверти секунды, со сглаживанием
  let speed = s.speed;
  const sm = sample.get(id);
  const now = Date.now();
  if (sm && now - sm.t >= 250) {
    const inst = ((sum - sm.loaded) / (now - sm.t)) * 1000;
    speed = speed ? speed * 0.7 + inst * 0.3 : inst;
    sample.set(id, { t: now, loaded: sum });
  }
  states.set(id, { ...s, items, loaded: sum, total: tot, speed: Math.max(0, speed), index: idx || s.count });
  schedule(id);
};

export const finishItem = (id: string, attId: string) => {
  const s = states.get(id);
  const it = s?.items[attId];
  if (!s || !it) return;
  reportProgress(id, attId, it.total, it.total);
  const cur = states.get(id)!;
  states.set(id, { ...cur, items: { ...cur.items, [attId]: { ...cur.items[attId], loaded: it.total, done: true } } });
  schedule(id, true);
};

export const endUpload = (id: string) => {
  states.delete(id);
  sample.delete(id);
  schedule(id, true);
};

export const getUpload = (id: string): UploadState | undefined => states.get(id);

const subscribe = (id: string, cb: () => void) => {
  let set = subs.get(id);
  if (!set) subs.set(id, (set = new Set()));
  set.add(cb);
  return () => {
    set!.delete(cb);
    if (!set!.size) subs.delete(id);
  };
};

/** Прогресс отправки сообщения; undefined — файлы не грузятся (или уже загружены). */
export const useUpload = (messageId: string): UploadState | undefined =>
  useSyncExternalStore(
    (cb) => subscribe(messageId, cb),
    () => states.get(messageId),
    () => undefined
  );
