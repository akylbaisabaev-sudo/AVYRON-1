import { Platform } from "react-native";
import * as ImagePicker from "expo-image-picker";

/** Одно выбранное, ещё не отправленное вложение. */
export interface PendingAttachment {
  localId: string;
  kind: "image" | "video" | "file" | "voice";
  /** ссылка для предпросмотра (object URL на вебе или file:// на телефоне) */
  uri: string;
  name: string;
  size?: number;
  mime?: string;
  base64?: string | null;
  /** веб: сам File, чтобы загрузить его без повторного чтения */
  file?: Blob | null;
  width?: number;
  height?: number;
  duration?: number;
  /** волна голосового сообщения */
  waveform?: number[];
  /** видео-кружок (kind = "video") */
  round?: boolean;
  /** кадр-превью видео (object URL), пока файл ещё не загружен */
  poster?: string;
}

const MAX_BYTES = 50 * 1024 * 1024; // 50 МБ — лимит бесплатного хранилища
/** Сколько вложений можно отправить одним сообщением (альбом). */
export const MAX_ATTACHMENTS = 10;

export interface Rejected {
  name: string;
  reason: string;
}

export interface PickResult {
  items: PendingAttachment[];
  /** файлы, которые оказались больше лимита — чтобы предупредить человека */
  tooBig: string[];
  /** все отклонённые файлы с причиной (слишком большой, пустой, запрещённый формат) */
  rejected?: Rejected[];
}

const rid = () => `att-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

const kindFromMime = (mime?: string | null): "image" | "video" | "file" => {
  if (!mime) return "file";
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("video/")) return "video";
  return "file";
};

/** Программы, которые запускаются двойным щелчком: пересылать их по чату небезопасно. */
const BLOCKED_EXT = ["exe", "bat", "cmd", "com", "scr", "msi", "vbs", "vbe", "ps1", "pif", "cpl", "lnk", "reg", "dll", "hta"];

const extOf = (name?: string | null) => (name && name.includes(".") ? name.split(".").pop()!.toLowerCase() : "");

/** Можно ли отправить файл. null — можно, иначе причина отказа по-человечески. */
export const checkFile = (name: string, size?: number): string | null => {
  if (size === 0) return "файл пустой";
  if (size && size > MAX_BYTES) return "больше 50 МБ";
  if (BLOCKED_EXT.includes(extOf(name))) return "такой формат отправлять нельзя";
  return null;
};

/** Одной строкой: «a.zip — больше 50 МБ; b.exe — такой формат отправлять нельзя». */
export const rejectedText = (rejected?: Rejected[]): string =>
  (rejected || []).map((r) => `${r.name} — ${r.reason}`).join("; ");

// ───────────────────────────── веб ──────────────────────────────────────────

/** Самая длинная сторона фото в чате. На экране оно занимает ~300 px, так что 1600 — с запасом. */
const MAX_SIDE = 1600;

/**
 * Уменьшает большое фото перед отправкой: снимок с телефона весит 3–8 МБ, а после сжатия —
 * 200–500 КБ. Грузится быстрее и не забивает память на слабых устройствах.
 * Любая неудача — отправляем оригинал как есть.
 */
export const shrinkImage = async (file: Blob & { name?: string }): Promise<{ file: Blob & { name?: string }; width?: number; height?: number; shrunk: boolean }> => {
  const keep = { file, shrunk: false };
  try {
    const type = (file.type || "").toLowerCase();
    if (!["image/jpeg", "image/png", "image/webp"].includes(type)) return keep; // gif/svg/heic не трогаем
    const g: any = globalThis;
    if (typeof g.createImageBitmap !== "function" || !g.document) return keep;

    const bmp = await g.createImageBitmap(file);
    const w0: number = bmp.width;
    const h0: number = bmp.height;
    const scale = Math.min(1, MAX_SIDE / Math.max(w0, h0));
    // уже небольшое — не мучаем
    if (scale === 1 && file.size < 1.2 * 1024 * 1024) {
      bmp.close?.();
      return { file, width: w0, height: h0, shrunk: false };
    }
    const w = Math.max(1, Math.round(w0 * scale));
    const h = Math.max(1, Math.round(h0 * scale));
    const canvas = g.document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      bmp.close?.();
      return keep;
    }
    const outType = type === "image/png" ? "image/png" : "image/jpeg";
    if (outType === "image/jpeg") {
      ctx.fillStyle = "#fff"; // на случай прозрачных участков в webp
      ctx.fillRect(0, 0, w, h);
    }
    ctx.drawImage(bmp, 0, 0, w, h);
    bmp.close?.();
    const blob: Blob | null = await new Promise((res) => canvas.toBlob(res, outType, 0.82));
    canvas.width = canvas.height = 0; // сразу отдаём память
    if (!blob || blob.type !== outType || blob.size >= file.size) return { file, width: w0, height: h0, shrunk: false };

    const base = (file.name || "photo").replace(/\.[^.]+$/, "") || "photo";
    const ext = outType === "image/png" ? "png" : "jpg";
    const out = new g.File([blob], `${base}.${ext}`, { type: outType, lastModified: Date.now() });
    return { file: out, width: w, height: h, shrunk: true };
  } catch {
    return keep;
  }
};

/** Размеры картинки без декодирования в память целиком. */
const imageSize = async (file: Blob): Promise<{ width?: number; height?: number }> => {
  try {
    const g: any = globalThis;
    if (typeof g.createImageBitmap !== "function") return {};
    const bmp = await g.createImageBitmap(file);
    const out = { width: bmp.width as number, height: bmp.height as number };
    bmp.close?.();
    return out;
  } catch {
    return {};
  }
};

/** Длительность, размеры и кадр-превью видео. Любая неудача — просто без превью. */
const videoMeta = (file: Blob): Promise<{ duration?: number; width?: number; height?: number; poster?: string }> =>
  new Promise((resolve) => {
    const g: any = globalThis;
    if (!g.document) return resolve({});
    const url = URL.createObjectURL(file);
    const v: any = g.document.createElement("video");
    v.muted = true;
    v.playsInline = true;
    v.preload = "metadata";
    let done = false;
    const finish = (r: { duration?: number; width?: number; height?: number; poster?: string }) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try {
        v.removeAttribute("src");
        v.load();
      } catch {}
      URL.revokeObjectURL(url);
      resolve(r);
    };
    const timer = setTimeout(() => finish({}), 5000);
    v.onerror = () => finish({});
    v.onloadedmetadata = () => {
      const duration = isFinite(v.duration) ? Math.round(v.duration) : undefined;
      const width = v.videoWidth || undefined;
      const height = v.videoHeight || undefined;
      const grab = () => {
        try {
          const W = 320;
          const H = Math.max(1, Math.round((W * (v.videoHeight || 9)) / (v.videoWidth || 16)));
          const canvas = g.document.createElement("canvas");
          canvas.width = W;
          canvas.height = H;
          canvas.getContext("2d").drawImage(v, 0, 0, W, H);
          canvas.toBlob(
            (b: Blob | null) => finish({ duration, width, height, poster: b ? URL.createObjectURL(b) : undefined }),
            "image/jpeg",
            0.7
          );
        } catch {
          finish({ duration, width, height });
        }
      };
      v.onseeked = grab;
      try {
        v.currentTime = Math.min(0.1, (v.duration || 1) / 2);
      } catch {
        finish({ duration, width, height });
      }
    };
    v.src = url;
  });

/**
 * Превращает выбранные (или перетащенные) файлы в вложения: проверяет размер и формат,
 * читает размеры фото и длительность видео. Оригиналы не трогает — сжатие делается при отправке.
 */
export const filesToPending = async (files: File[]): Promise<PickResult> => {
  const items: PendingAttachment[] = [];
  const tooBig: string[] = [];
  const rejected: Rejected[] = [];
  for (const f of files) {
    const bad = checkFile(f.name, f.size);
    if (bad) {
      rejected.push({ name: f.name, reason: bad });
      if (f.size > MAX_BYTES) tooBig.push(f.name);
      continue;
    }
    const mime = f.type || "application/octet-stream";
    const kind = kindFromMime(mime);
    const att: PendingAttachment = { localId: rid(), kind, uri: URL.createObjectURL(f), name: f.name || "file", size: f.size, mime, file: f };
    if (kind === "image") Object.assign(att, await imageSize(f));
    else if (kind === "video") Object.assign(att, await videoMeta(f));
    items.push(att);
  }
  return { items, tooBig, rejected };
};

const pickWeb = (accept: string, multiple: boolean, capture?: "environment" | "user", compress = false): Promise<PickResult> =>
  new Promise((resolve) => {
    const doc: any = (globalThis as any).document;
    if (!doc) return resolve({ items: [], tooBig: [] });

    const input = doc.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.multiple = multiple;
    if (capture) input.setAttribute("capture", capture);
    input.style.position = "fixed";
    input.style.left = "-9999px";

    let done = false;
    const finish = (res: PickResult) => {
      if (done) return;
      done = true;
      try {
        input.remove();
      } catch {}
      resolve(res);
    };

    input.onchange = async () => {
      const files: File[] = Array.from(input.files || []);
      const res = await filesToPending(files);
      // старым вызывающим (аватарки, истории, обои) фото нужно уменьшить сразу; чат решает это сам при отправке
      if (compress) res.items = await prepareForSend(res.items, true);
      finish(res);
    };
    // если человек закрыл диалог без выбора — ничего не произойдёт, это нормально
    doc.body.appendChild(input);
    input.click();
  });

/**
 * Готовит вложения к отправке.
 * compress = true: фото уменьшаются (быстрее грузятся). false: фото и видео уходят файлами без изменений.
 */
export const prepareForSend = async (items: PendingAttachment[], compress: boolean): Promise<PendingAttachment[]> => {
  const out: PendingAttachment[] = [];
  for (const a of items) {
    if (a.kind === "voice" || a.kind === "file") {
      out.push(a);
      continue;
    }
    if (!compress) {
      out.push({ ...a, kind: "file" });
      continue;
    }
    if (a.kind === "image" && Platform.OS === "web" && a.file) {
      const r = await shrinkImage(a.file as any);
      if (r.shrunk) {
        out.push({ ...a, file: r.file, uri: URL.createObjectURL(r.file), name: (r.file as any).name || a.name, size: r.file.size, mime: r.file.type || a.mime, width: r.width ?? a.width, height: r.height ?? a.height });
        try {
          if (a.uri.startsWith("blob:")) URL.revokeObjectURL(a.uri);
        } catch {}
        continue;
      }
    }
    out.push(a);
  }
  return out;
};

/** Освобождает память, занятую превью (object URL на вебе). */
export const releasePending = (a: PendingAttachment) => {
  if (Platform.OS !== "web") return;
  try {
    if (a.uri?.startsWith("blob:")) URL.revokeObjectURL(a.uri);
    if (a.poster?.startsWith("blob:")) URL.revokeObjectURL(a.poster);
  } catch {}
};

// ─────────────────────────── телефон ────────────────────────────────────────

const pickNativeMedia = async (kind: "image" | "video" | "both"): Promise<PickResult> => {
  const mediaTypes =
    kind === "image" ? (["images"] as const) : kind === "video" ? (["videos"] as const) : (["images", "videos"] as const);
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: mediaTypes as any,
    quality: 0.8,
    allowsMultipleSelection: true,
    videoMaxDuration: 180,
  });
  if (result.canceled || !result.assets?.length) return { items: [], tooBig: [] };

  const items: PendingAttachment[] = [];
  const tooBig: string[] = [];
  const rejected: Rejected[] = [];
  for (const a of result.assets) {
    const bad = checkFile(a.fileName || "file", a.fileSize);
    if (bad) {
      rejected.push({ name: a.fileName || "файл", reason: bad });
      if (a.fileSize && a.fileSize > MAX_BYTES) tooBig.push(a.fileName || "файл");
      continue;
    }
    const isVideo = a.type === "video";
    items.push({
      localId: rid(),
      kind: isVideo ? "video" : "image",
      uri: a.uri,
      name: a.fileName || (isVideo ? "video.mp4" : "photo.jpg"),
      size: a.fileSize,
      mime: a.mimeType || (isVideo ? "video/mp4" : "image/jpeg"),
      width: a.width,
      height: a.height,
      duration: a.duration ? Math.round(a.duration / 1000) : undefined,
    });
  }
  return { items, tooBig, rejected };
};

const pickNativeDocs = async (): Promise<PickResult> => {
  try {
    const DocumentPicker: any = require("expo-document-picker");
    const res = await DocumentPicker.getDocumentAsync({ multiple: true, copyToCacheDirectory: true });
    if (res.canceled || !res.assets?.length) return { items: [], tooBig: [] };
    const items: PendingAttachment[] = [];
    const tooBig: string[] = [];
    const rejected: Rejected[] = [];
    for (const a of res.assets) {
      const bad = checkFile(a.name || "file", a.size);
      if (bad) {
        rejected.push({ name: a.name || "файл", reason: bad });
        if (a.size && a.size > MAX_BYTES) tooBig.push(a.name || "файл");
        continue;
      }
      items.push({
        localId: rid(),
        kind: kindFromMime(a.mimeType),
        uri: a.uri,
        name: a.name || "file",
        size: a.size,
        mime: a.mimeType || "application/octet-stream",
      });
    }
    return { items, tooBig, rejected };
  } catch {
    return { items: [], tooBig: [] };
  }
};

const pickNativeCamera = async (): Promise<PickResult> => {
  try {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) return { items: [], tooBig: [], rejected: [{ name: "Камера", reason: "нет доступа к камере — разрешите его в настройках" }] };
    const a = (await ImagePicker.launchCameraAsync({ quality: 0.8 })).assets?.[0];
    if (!a) return { items: [], tooBig: [] };
    return {
      items: [{ localId: rid(), kind: "image", uri: a.uri, name: a.fileName || "photo.jpg", size: a.fileSize, mime: a.mimeType || "image/jpeg", width: a.width, height: a.height }],
      tooBig: [],
    };
  } catch {
    return { items: [], tooBig: [] };
  }
};

// ─────────────────────────── публичное API ──────────────────────────────────

/** Фото (и несколько сразу). По умолчанию сразу уменьшает их; чат просит compress: false и решает сам при отправке. */
export const pickPhotos = (opts?: { compress?: boolean }): Promise<PickResult> =>
  Platform.OS === "web" ? pickWeb("image/*", true, undefined, opts?.compress !== false) : pickNativeMedia("image");

/** Видео. */
export const pickVideos = (): Promise<PickResult> =>
  Platform.OS === "web" ? pickWeb("video/*", true) : pickNativeMedia("video");

/** Галерея: фото и видео вперемешку. */
export const pickGallery = (): Promise<PickResult> =>
  Platform.OS === "web" ? pickWeb("image/*,video/*", true) : pickNativeMedia("both");

/** Любые файлы: zip, pdf, документы и прочее. */
export const pickDocuments = (): Promise<PickResult> =>
  Platform.OS === "web" ? pickWeb("*/*", true) : pickNativeDocs();

/**
 * Камера «через систему»: на телефоне браузер сразу открывает приложение камеры.
 * На компьютере такого нет — там используется свой экран съёмки (CameraSheet).
 */
export const pickCamera = (): Promise<PickResult> =>
  Platform.OS === "web" ? pickWeb("image/*", false, "environment") : pickNativeCamera();

/** Сенсорное устройство с основной камерой в браузере — для него хватает системной камеры. */
export const hasSystemCameraPicker = (): boolean => {
  if (Platform.OS !== "web") return true;
  try {
    return !!(globalThis as any).matchMedia?.("(pointer: coarse)").matches;
  } catch {
    return false;
  }
};

export const MAX_UPLOAD_BYTES = MAX_BYTES;
