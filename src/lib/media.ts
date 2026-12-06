/** Фото в истории показывается 5 секунд. */
export const STORY_PHOTO_MS = 5000;
/** Видео в истории — не длиннее 3 минут 30 секунд. */
export const MAX_STORY_VIDEO_SEC = 210;

/** Веб: узнаёт длительность видео в секундах (с округлением вверх), не загружая его целиком. */
export const videoDurationWeb = (uri: string): Promise<number> =>
  new Promise((resolve, reject) => {
    const g: any = globalThis;
    if (!g.document) {
      reject(new Error("Нет доступа к видео"));
      return;
    }
    const v: any = g.document.createElement("video");
    v.preload = "metadata";
    v.onloadedmetadata = () => {
      const d = Number(v.duration);
      v.removeAttribute("src");
      if (!isFinite(d) || d <= 0) reject(new Error("Не удалось определить длину видео"));
      else resolve(Math.ceil(d));
    };
    v.onerror = () => reject(new Error("Не удалось прочитать видео. Попробуйте формат MP4."));
    v.src = uri;
  });

/** 125 → «2:05» */
export const formatMinSec = (sec?: number | null): string => {
  if (sec == null) return "";
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
};
