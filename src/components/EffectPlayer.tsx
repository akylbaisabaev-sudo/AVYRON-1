import React, { useEffect, useRef } from "react";
import { Platform } from "react-native";
import { effectUrl } from "../lib/emojiEffects";

/**
 * Проигрыватель эффектов эмодзи (Lottie). Работает в браузере: библиотека лежит рядом с сайтом
 * (/vendor/lottie_light.min.js) и подгружается при первом эффекте, а не при открытии приложения.
 * В приложении для телефона и в старых браузерах эффекты не проигрываются.
 */

export const effectsSupported = (): boolean =>
  Platform.OS === "web" && typeof document !== "undefined" && typeof (globalThis as any).DecompressionStream === "function";

let lottieLoading: Promise<any> | null = null;
const loadLottie = (): Promise<any> => {
  const w = window as any;
  if (w.lottie) return Promise.resolve(w.lottie);
  if (!lottieLoading) {
    lottieLoading = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = "/vendor/lottie_light.min.js";
      s.async = true;
      s.onload = () => (w.lottie ? resolve(w.lottie) : reject(new Error("lottie missing")));
      s.onerror = () => reject(new Error("lottie load failed"));
      document.head.appendChild(s);
    }).catch((e) => {
      lottieLoading = null; // в следующий раз попробуем снова
      throw e;
    });
  }
  return lottieLoading;
};

// Разобранные эффекты держим недолго: каждый занимает сотни килобайт текста
const CACHE_LIMIT = 12;
const dataCache = new Map<string, Promise<string>>();

const gunzipText = async (buf: ArrayBuffer): Promise<string> => {
  const b = new Uint8Array(buf);
  // 1f 8b — признак gzip. Если хостинг уже распаковал файл за нас, читаем как обычный текст.
  if (!(b[0] === 0x1f && b[1] === 0x8b)) return new TextDecoder().decode(b);
  const DS = (globalThis as any).DecompressionStream;
  return new Response(new Blob([buf]).stream().pipeThrough(new DS("gzip"))).text();
};

const loadData = (id: string): Promise<string> => {
  let p = dataCache.get(id);
  if (p) return p;
  p = (async () => {
    const r = await fetch(effectUrl(id));
    if (!r.ok) throw new Error(`effect ${id}: ${r.status}`);
    return gunzipText(await r.arrayBuffer());
  })();
  p.catch(() => dataCache.delete(id));
  dataCache.set(id, p);
  if (dataCache.size > CACHE_LIMIT) dataCache.delete(dataCache.keys().next().value as string);
  return p;
};

interface Props {
  id: string;
  size: number;
  /** анимация закончилась (или её не удалось показать) */
  onDone?: () => void;
}

export const EffectPlayer: React.FC<Props> = ({ id, size, onDone }) => {
  const box = useRef<any>(null);
  const done = useRef(onDone);
  done.current = onDone;

  useEffect(() => {
    if (!effectsSupported()) {
      done.current?.();
      return;
    }
    let cancelled = false;
    let anim: any = null;
    (async () => {
      try {
        const [lottie, json] = await Promise.all([loadLottie(), loadData(id)]);
        if (cancelled || !box.current) return;
        // библиотека дописывает в данные служебные поля, поэтому каждый раз берём свежую копию
        anim = lottie.loadAnimation({
          container: box.current,
          renderer: "svg",
          loop: false,
          autoplay: true,
          animationData: JSON.parse(json),
          rendererSettings: { preserveAspectRatio: "xMidYMid meet" },
        });
        anim.addEventListener("complete", () => done.current?.());
      } catch (e) {
        if (!cancelled) done.current?.();
      }
    })();
    return () => {
      cancelled = true;
      try {
        anim?.destroy();
      } catch {
        /* уже удалена */
      }
    };
  }, [id]);

  if (Platform.OS !== "web") return null;
  return React.createElement("div", { ref: box, style: { width: size, height: size, pointerEvents: "none" } });
};
