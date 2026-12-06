import { useEffect, useState } from "react";

/** Первый кадр видео в виде картинки: показываем его в ленте, пока видео не запущено. */
export interface VideoPoster {
  uri: string;
  width: number;
  height: number;
}

type ThumbsModule = typeof import("expo-video-thumbnails");

// Модуль подключаем «на лету» и в try: если в этой сборке его нет, лента просто покажет тёмную плитку, а не упадёт.
let mod: ThumbsModule | null | undefined;
const loadModule = (): ThumbsModule | null => {
  if (mod !== undefined) return mod;
  try {
    mod = require("expo-video-thumbnails") as ThumbsModule;
  } catch {
    mod = null;
  }
  return mod;
};

const done = new Map<string, VideoPoster>();
const failedAt = new Map<string, number>();
const waiters = new Map<string, Array<(p: VideoPoster | null) => void>>();
const queue: string[] = [];
let running = 0;
/** Кадры делаем по два за раз: в ленте может быть много видео, а вытаскивать кадр — не бесплатно. */
const MAX_PARALLEL = 2;
const RETRY_AFTER_MS = 60_000;

const pump = () => {
  while (running < MAX_PARALLEL && queue.length > 0) {
    const url = queue.shift()!;
    running += 1;
    (async () => {
      let res: VideoPoster | null = null;
      try {
        const m = loadModule();
        if (m) {
          const r = await m.getThumbnailAsync(url, { time: 150, quality: 0.7 });
          if (r?.uri) res = { uri: r.uri, width: r.width, height: r.height };
        }
      } catch {
        res = null;
      }
      if (res) done.set(url, res);
      else failedAt.set(url, Date.now());
      const list = waiters.get(url) || [];
      waiters.delete(url);
      list.forEach((fn) => fn(res));
      running -= 1;
      pump();
    })();
  }
};

export const getCachedPoster = (url?: string | null): VideoPoster | null => (url ? done.get(url) || null : null);

export const requestPoster = (url: string): Promise<VideoPoster | null> => {
  const hit = done.get(url);
  if (hit) return Promise.resolve(hit);
  const failed = failedAt.get(url);
  if (failed && Date.now() - failed < RETRY_AFTER_MS) return Promise.resolve(null);
  return new Promise((resolve) => {
    const list = waiters.get(url);
    if (list) list.push(resolve);
    else {
      waiters.set(url, [resolve]);
      queue.push(url);
      pump();
    }
  });
};

export const useVideoPoster = (url?: string | null, enabled = true): VideoPoster | null => {
  const [poster, setPoster] = useState<VideoPoster | null>(() => getCachedPoster(url));
  useEffect(() => {
    if (!enabled || !url) return;
    const hit = getCachedPoster(url);
    if (hit) {
      setPoster(hit);
      return;
    }
    let alive = true;
    requestPoster(url).then((p) => {
      if (alive && p) setPoster(p);
    });
    return () => {
      alive = false;
    };
  }, [url, enabled]);
  return poster;
};
