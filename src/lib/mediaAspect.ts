import { useEffect, useState } from "react";
import { Image } from "react-native";
import type { Attachment } from "../types";
import { getCachedPoster, requestPoster } from "./videoPoster";

/** Пропорции (ширина / высота), которые мы уже узнали по самой картинке или первому кадру видео. */
const learned = new Map<string, number>();
const asking = new Set<string>();

/** Пропорции вложения: из данных сообщения, а если их там нет (старые сообщения) — то, что узнали по файлу. */
export const knownAspect = (a: Attachment): number | undefined => {
  if (a.width && a.height) return a.width / a.height;
  const got = learned.get(a.url);
  if (got) return got;
  const p = a.type === "video" ? getCachedPoster(a.url) : null;
  return p && p.width && p.height ? p.width / p.height : undefined;
};

/**
 * Пропорции для каждого вложения списка. У вложений без размеров (старые сообщения) узнаём их по файлу:
 * иначе высокий скриншот втискивается в шаблонную рамку и обрезается.
 */
export const useAspects = (items: Attachment[]): (number | undefined)[] => {
  const [, bump] = useState(0);
  const key = items.map((a) => `${a.id}:${a.url}`).join("|");
  useEffect(() => {
    let alive = true;
    items.forEach((a) => {
      if (!a.url || knownAspect(a) || asking.has(a.url)) return;
      if (a.type === "image") {
        asking.add(a.url);
        if (typeof globalThis !== "undefined" && (globalThis as any).Image) {
          const img = new (globalThis as any).Image();
          img.onload = () => {
            asking.delete(a.url);
            if (img.naturalWidth && img.naturalHeight) {
              learned.set(a.url, img.naturalWidth / img.naturalHeight);
              if (alive) bump((n) => n + 1);
            }
          };
          img.onerror = () => asking.delete(a.url);
          img.src = a.url;
        } else {
          Image.getSize(
            a.url,
            (w, h) => {
              asking.delete(a.url);
              if (w && h) {
                learned.set(a.url, w / h);
                if (alive) bump((n) => n + 1);
              }
            },
            () => asking.delete(a.url)
          );
        }
      } else if (a.type === "video") {
        asking.add(a.url);
        requestPoster(a.url).then((p) => {
          asking.delete(a.url);
          if (p && alive) bump((n) => n + 1);
        });
      }
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return items.map(knownAspect);
};
