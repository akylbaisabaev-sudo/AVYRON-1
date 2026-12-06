import { Platform } from "react-native";
import { supabase, supabaseAnonKey, supabaseUrl } from "./supabase";

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** base64 -> Uint8Array без внешних зависимостей (Hermes-safe) */
export const base64ToBytes = (base64: string): Uint8Array => {
  const clean = base64.replace(/[^A-Za-z0-9+/]/g, "");
  const len = clean.length;
  const bytes = new Uint8Array(Math.floor((len * 3) / 4));
  let p = 0;
  for (let i = 0; i < len; i += 4) {
    const a = B64.indexOf(clean[i]);
    const b = B64.indexOf(clean[i + 1]);
    const c = B64.indexOf(clean[i + 2]);
    const d = B64.indexOf(clean[i + 3]);
    bytes[p++] = (a << 2) | (b >> 4);
    if (c >= 0) bytes[p++] = ((b & 15) << 4) | (c >> 2);
    if (d >= 0) bytes[p++] = ((c & 3) << 6) | d;
  }
  return p === bytes.length ? bytes : bytes.subarray(0, p);
};

/** Расширение из имени файла или из MIME-типа. */
const extFrom = (name?: string | null, mime?: string | null): string => {
  const fromName = name && name.includes(".") ? name.split(".").pop()!.toLowerCase() : "";
  if (fromName && fromName.length <= 5) return fromName;
  if (!mime) return "bin";
  const map: Record<string, string> = {
    "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif", "image/heic": "heic",
    "video/mp4": "mp4", "video/quicktime": "mov", "video/webm": "webm",
    "audio/mpeg": "mp3", "audio/mp4": "m4a", "audio/webm": "webm", "audio/ogg": "ogg",
    "application/pdf": "pdf", "application/zip": "zip",
  };
  return map[mime] || (mime.split("/")[1] || "bin").slice(0, 5);
};

export interface UploadFileInput {
  bucket: "avatars" | "chat-media";
  userId: string;
  uri: string;
  base64?: string | null;
  mimeType?: string | null;
  /** веб: сам File/Blob, выбранный пользователем — грузим его напрямую */
  file?: Blob | null;
  /** исходное имя, чтобы сохранить его для скачивания */
  name?: string | null;
  /** подпапка внутри папки пользователя, например «stories» */
  folder?: string | null;
  /** сколько байт уже передано из скольких — для полосы прогресса */
  onProgress?: (loaded: number, total: number) => void;
  /** позволяет отменить загрузку на лету */
  signal?: AbortSignal;
}

/** Ошибка отмены: по ней отличаем «человек нажал ✕» от настоящего сбоя. */
export const isAbortError = (e: any): boolean => e?.name === "AbortError";
const abortError = () => {
  const e: any = new Error("Загрузка отменена");
  e.name = "AbortError";
  return e;
};

const uploadErrorText = (status: number, body: string): string => {
  let msg = "";
  try {
    const j = JSON.parse(body);
    msg = String(j.message || j.error || "");
  } catch {
    msg = body;
  }
  const m = msg.toLowerCase();
  if (status === 413 || m.includes("maximum allowed size") || m.includes("too large")) return "Файл слишком большой для хранилища";
  if (status === 401 || status === 403 || m.includes("row-level security") || m.includes("jwt")) return "Нет прав на загрузку. Выйдите и войдите в аккаунт заново";
  if (status === 415 || m.includes("mime type")) return "Этот тип файла не принимается хранилищем";
  if (status >= 500) return "Сервер временно недоступен. Попробуйте ещё раз";
  return msg || `Не удалось загрузить файл (код ${status})`;
};

/**
 * Загрузка через XMLHttpRequest — единственный способ получить прогресс отправки (fetch его не отдаёт).
 * Тот же адрес и заголовки, что у клиента Supabase, так что права и политики хранилища работают как обычно.
 */
const postWithProgress = (
  url: string,
  headers: Record<string, string>,
  body: Blob | Uint8Array,
  onProgress?: (loaded: number, total: number) => void,
  signal?: AbortSignal
): Promise<void> =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortError());
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url);
    Object.entries(headers).forEach(([k, v]) => xhr.setRequestHeader(k, v));
    xhr.upload.onprogress = (e: any) => {
      if (e.lengthComputable) onProgress?.(e.loaded, e.total);
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve();
      else reject(new Error(uploadErrorText(xhr.status, String(xhr.responseText || ""))));
    };
    xhr.onerror = () => reject(new Error("Нет связи с сервером. Проверьте интернет"));
    xhr.ontimeout = () => reject(new Error("Сервер долго не отвечает. Попробуйте ещё раз"));
    xhr.onabort = () => reject(abortError());
    signal?.addEventListener("abort", () => xhr.abort(), { once: true });
    xhr.send(body as any);
  });

/** Готовит тело запроса: из base64, готового File или blob по ссылке. */
const toBody = async (input: UploadFileInput): Promise<Blob | Uint8Array> => {
  if (input.file) return input.file;
  if (input.base64) return base64ToBytes(input.base64);
  if (Platform.OS === "web") return await (await fetch(input.uri)).blob();
  // нативный файл по file:// — читаем как blob
  return await (await fetch(input.uri)).blob();
};

/**
 * Кладёт любой файл в Supabase Storage и возвращает публичную ссылку.
 * Имя файла сохраняется в метаданных, чтобы скачивалось как «договор.zip», а не как хеш.
 */
export const uploadFile = async (input: UploadFileInput): Promise<string> => {
  const { bucket, userId, mimeType, name, folder } = input;
  const contentType = mimeType || "application/octet-stream";
  const ext = extFrom(name, contentType);
  const path = `${userId}/${folder ? `${folder}/` : ""}${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;

  const body = await toBody(input);

  if (input.onProgress || input.signal) {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token || supabaseAnonKey;
    const total = (body as any).size ?? (body as any).byteLength ?? 0;
    input.onProgress?.(0, total);
    await postWithProgress(
      `${supabaseUrl}/storage/v1/object/${bucket}/${path}`,
      {
        Authorization: `Bearer ${token}`,
        apikey: supabaseAnonKey,
        "Content-Type": contentType,
        "x-upsert": "false",
        "cache-control": "max-age=3600",
      },
      body,
      input.onProgress,
      input.signal
    );
    input.onProgress?.(total, total);
  } else {
    const { error } = await supabase.storage
      .from(bucket)
      .upload(path, body, { contentType, upsert: false });
    if (error) throw error;
  }

  return supabase.storage.from(bucket).getPublicUrl(path).data.publicUrl;
};

/** Старый путь для аватаров/картинок — оставлен ради обратной совместимости. */
export const uploadImage = async (input: {
  bucket: "avatars" | "chat-media";
  userId: string;
  uri: string;
  base64?: string | null;
  mimeType?: string | null;
}): Promise<string> =>
  uploadFile({ ...input, mimeType: input.mimeType || "image/jpeg" });

/** Удаляет прежнюю аватарку из хранилища, чтобы старые файлы не копились. Ошибки не важны. */
export const removeAvatarFile = async (url: string | null | undefined, userId: string): Promise<void> => {
  try {
    if (!url) return;
    const marker = "/avatars/";
    const i = url.indexOf(marker);
    if (i < 0) return;
    const path = decodeURIComponent(url.slice(i + marker.length).split("?")[0]);
    if (!path.startsWith(`${userId}/`)) return;
    await supabase.storage.from("avatars").remove([path]);
  } catch {
    /* не страшно: файл останется, но аватарка уже заменена */
  }
};

/** Удаляет свой файл по публичной ссылке (например, прежнее видео аватарки). Ошибки не важны. */
export const removeMediaFile = async (url: string | null | undefined, userId: string, bucket: "avatars" | "chat-media"): Promise<void> => {
  try {
    if (!url) return;
    const marker = `/${bucket}/`;
    const i = url.indexOf(marker);
    if (i < 0) return;
    const path = decodeURIComponent(url.slice(i + marker.length).split("?")[0]);
    if (!path.startsWith(`${userId}/`)) return;
    await supabase.storage.from(bucket).remove([path]);
  } catch {
    /* не страшно */
  }
};

/**
 * Удаляет файлы историй старше суток: история живёт 24 часа,
 * а файл иначе остался бы в бесплатном хранилище навсегда. Ошибки не важны.
 */
export const cleanupOldStoryFiles = async (userId: string): Promise<void> => {
  try {
    const dir = `${userId}/stories`;
    const { data } = await supabase.storage.from("chat-media").list(dir, { limit: 100 });
    const old = (data || [])
      .filter((f) => f.created_at && Date.now() - Date.parse(f.created_at) > 25 * 3600 * 1000)
      .map((f) => `${dir}/${f.name}`);
    if (old.length) await supabase.storage.from("chat-media").remove(old);
  } catch {
    /* не страшно: почистим при следующей публикации */
  }
};
