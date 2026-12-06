import { Platform } from "react-native";

/**
 * «Экономия ресурсов»: упрощаем оформление на слабых телефонах и компьютерах
 * (без размытия, живого фона и бесконечных анимаций). Работает в браузере.
 */

const KEY = "nova.weakDevice";

const isApple = (): boolean => {
  try {
    return /iPhone|iPad|iPod|Macintosh/.test(globalThis.navigator?.userAgent || "");
  } catch {
    return false;
  }
};

/** Явные признаки слабого устройства или просьбы «поменьше эффектов». */
export const looksWeak = (): boolean => {
  if (Platform.OS !== "web") return false;
  try {
    const g: any = globalThis;
    const n: any = g.navigator || {};
    if (g.localStorage?.getItem(KEY) === "1") return true;
    if (n.deviceMemory && n.deviceMemory <= 2) return true;
    // Safari часто занижает число ядер, поэтому на технике Apple это не проверяем
    if (!isApple() && n.hardwareConcurrency && n.hardwareConcurrency <= 2) return true;
    if (n.connection?.saveData) return true;
    if (g.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) return true;
  } catch {}
  return false;
};

export const markWeak = () => {
  try {
    globalThis.localStorage?.setItem(KEY, "1");
  } catch {}
};

export const clearWeak = () => {
  try {
    globalThis.localStorage?.removeItem(KEY);
  } catch {}
};

/**
 * Через несколько секунд после запуска считает кадры. Если экран стабильно рисуется
 * медленнее ~25 кадров в секунду — зовёт onSlow. Возвращает функцию отмены.
 */
export const startFpsProbe = (onSlow: () => void): (() => void) => {
  if (Platform.OS !== "web") return () => {};
  const g: any = globalThis;
  if (typeof g.requestAnimationFrame !== "function") return () => {};

  let cancelled = false;
  let timer: any = null;
  let raf = 0;
  const visible = () => g.document?.visibilityState === "visible";

  const measure = () => {
    if (cancelled) return;
    if (!visible()) {
      timer = setTimeout(measure, 5000);
      return;
    }
    const dts: number[] = [];
    let last = 0;
    const t0 = g.performance?.now?.() ?? Date.now();
    const tick = (now: number) => {
      if (cancelled) return;
      if (last) {
        const dt = now - last;
        if (dt < 400) dts.push(dt); // паузы вкладки не считаем
      }
      last = now;
      if (now - t0 < 3000) {
        raf = g.requestAnimationFrame(tick);
        return;
      }
      if (!visible() || dts.length < 25) return; // вкладку сворачивали — результат не годится
      dts.sort((a, b) => a - b);
      const median = dts[Math.floor(dts.length / 2)];
      if (median > 38) onSlow();
    };
    raf = g.requestAnimationFrame(tick);
  };

  timer = setTimeout(measure, 6000);
  return () => {
    cancelled = true;
    if (timer) clearTimeout(timer);
    if (raf && g.cancelAnimationFrame) g.cancelAnimationFrame(raf);
  };
};
