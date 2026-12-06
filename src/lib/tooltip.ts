import { Platform } from "react-native";

/**
 * Подсказки у кнопок (веб, мышь). Появляются через небольшую паузу, не мешают нажатию и пропадают при уходе курсора.
 * Хранилище одно на всё приложение; рисует его TooltipHost.
 */

export interface TipState {
  label: string;
  shortcut?: string;
  /** центр кнопки по горизонтали и её верх/низ в координатах окна */
  cx: number;
  top: number;
  bottom: number;
}

let current: TipState | null = null;
const subs = new Set<() => void>();
let timer: any = null;

const set = (s: TipState | null) => {
  current = s;
  subs.forEach((fn) => fn());
};

export const getTip = () => current;
export const subscribeTip = (fn: () => void) => {
  subs.add(fn);
  return () => {
    subs.delete(fn);
  };
};

/** Подсказки нужны только там, где есть настоящая мышь: на телефоне hover «залипает» после касания. */
const canHover = (): boolean => {
  if (Platform.OS !== "web") return false;
  try {
    return !!(globalThis as any).matchMedia?.("(hover: hover) and (pointer: fine)").matches;
  } catch {
    return false;
  }
};

export const TIP_DELAY_MS = 550;

export const showTipSoon = (e: any, label: string, shortcut?: string) => {
  if (!label || !canHover()) return;
  hideTip();
  const el: any = e?.currentTarget || e?.target;
  const r = el?.getBoundingClientRect?.();
  const cx = r ? r.left + r.width / 2 : e?.clientX;
  if (typeof cx !== "number") return;
  const top = r ? r.top : (e?.clientY ?? 0) - 10;
  const bottom = r ? r.bottom : (e?.clientY ?? 0) + 10;
  timer = setTimeout(() => {
    timer = null;
    set({ label, shortcut, cx, top, bottom });
  }, TIP_DELAY_MS);
};

export const hideTip = () => {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  if (current) set(null);
};
