import { Linking, Platform } from "react-native";

/**
 * Адрес вложения приходит из сообщения, а сообщение может отправить кто угодно из чата.
 * Открываем только обычные ссылки и локальные (blob:/data:) — иначе «javascript:…» в поле url
 * выполнился бы прямо в приложении у того, кто нажмёт «Скачать».
 */
export const safeUrl = (url?: string | null): string | null => {
  const u = (url || "").trim();
  return /^(https?:|blob:|data:(image|video|audio)\/)/i.test(u) ? u : null;
};

/**
 * Ссылка, по которой браузер именно СКАЧАЕТ файл под нужным именем.
 * Хранилище Supabase понимает параметр ?download=имя и сам отдаёт файл как вложение —
 * без этого у файлов с другого адреса атрибут download игнорируется, и они просто открываются во вкладке.
 */
export const downloadHref = (url: string, name?: string): string => {
  if (!url || url.startsWith("blob:") || url.startsWith("data:")) return url;
  if (!url.includes("/storage/v1/object/public/")) return url;
  return `${url.split("?")[0]}?download=${encodeURIComponent(name || "")}`;
};

/** Скачать файл. Возвращает false, если сделать это не удалось. */
export const downloadAttachment = (url: string, name?: string): boolean => {
  const safe = safeUrl(url);
  if (!safe) return false;
  const href = downloadHref(safe, name);
  if (Platform.OS === "web") {
    try {
      const doc: any = (globalThis as any).document;
      const a = doc.createElement("a");
      a.href = href;
      a.download = name || "";
      a.rel = "noopener";
      a.style.display = "none";
      doc.body.appendChild(a);
      a.click();
      a.remove();
      return true;
    } catch {
      return false;
    }
  }
  Linking.openURL(href).catch(() => {});
  return true;
};

/** Открыть файл в новой вкладке (веб) или системным просмотрщиком (телефон). */
export const openInBrowser = (url: string): boolean => {
  const safe = safeUrl(url);
  if (!safe) return false;
  if (Platform.OS === "web") {
    try {
      const w: any = globalThis;
      w.open(safe, "_blank", "noopener,noreferrer");
      return true;
    } catch {
      return false;
    }
  }
  Linking.openURL(safe).catch(() => {});
  return true;
};

/** Такие файлы браузер умеет показывать сам: открываем их, а не скачиваем. */
export const viewableInBrowser = (name?: string, mime?: string): boolean => {
  const ext = name && name.includes(".") ? name.split(".").pop()!.toLowerCase() : "";
  const m = mime || "";
  if (m === "application/pdf" || ext === "pdf") return true;
  if (m.startsWith("image/") || ["png", "jpg", "jpeg", "gif", "webp", "svg"].includes(ext)) return true;
  if (m.startsWith("audio/") || ["mp3", "wav", "ogg", "m4a"].includes(ext)) return true;
  if (m.startsWith("video/") || ["mp4", "webm", "mov"].includes(ext)) return true;
  if (m === "text/plain" || ["txt", "log", "md"].includes(ext)) return true;
  return false;
};
