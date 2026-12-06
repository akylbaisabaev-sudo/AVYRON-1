import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";

const KEY = "nova.device.id";

const randomId = () => {
  try {
    const c: any = (globalThis as any).crypto;
    if (c?.randomUUID) return c.randomUUID();
  } catch {}
  return `d-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
};

/** Короткий устойчивый хеш строки (FNV-1a). */
const hash = (input: string): string => {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
  }
  // второй проход с другой солью — меньше совпадений у разных устройств
  let g = 0x01000193;
  for (let i = input.length - 1; i >= 0; i--) {
    g ^= input.charCodeAt(i);
    g = (g * 0x01000193) >>> 0;
  }
  return (h.toString(16).padStart(8, "0") + g.toString(16).padStart(8, "0")).slice(0, 16);
};

/**
 * Номер устройства: случайный, хранится в памяти браузера.
 * Если человек почистит данные сайта — номер сменится, поэтому рядом
 * считаем отпечаток, который чисткой не сбрасывается.
 */
export const getDeviceId = async (): Promise<string> => {
  try {
    if (Platform.OS === "web") {
      const ls = globalThis.localStorage;
      const saved = ls?.getItem(KEY);
      if (saved) return saved;
      const fresh = randomId();
      ls?.setItem(KEY, fresh);
      return fresh;
    }
    const saved = await AsyncStorage.getItem(KEY);
    if (saved) return saved;
    const fresh = randomId();
    await AsyncStorage.setItem(KEY, fresh);
    return fresh;
  } catch {
    return randomId();
  }
};

/** Рисунок на холсте — у разных видеокарт и шрифтов он отличается. */
const canvasSignature = (): string => {
  try {
    const doc: any = (globalThis as any).document;
    if (!doc) return "";
    const canvas = doc.createElement("canvas");
    canvas.width = 220;
    canvas.height = 50;
    const ctx = canvas.getContext("2d");
    if (!ctx) return "";
    ctx.textBaseline = "top";
    ctx.font = "16px 'Arial'";
    ctx.fillStyle = "#f60";
    ctx.fillRect(1, 1, 80, 20);
    ctx.fillStyle = "#069";
    ctx.fillText("NOVA fingerprint ✓", 2, 15);
    ctx.fillStyle = "rgba(102,204,0,0.65)";
    ctx.fillText("NOVA fingerprint ✓", 4, 20);
    return canvas.toDataURL().slice(-180);
  } catch {
    return "";
  }
};

const webglSignature = (): string => {
  try {
    const doc: any = (globalThis as any).document;
    if (!doc) return "";
    const canvas = doc.createElement("canvas");
    const gl = canvas.getContext("webgl") || canvas.getContext("experimental-webgl");
    if (!gl) return "";
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    if (!ext) return String(gl.getParameter(gl.VERSION));
    return `${gl.getParameter(ext.UNMASKED_VENDOR_WEBGL)}|${gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)}`;
  } catch {
    return "";
  }
};

/**
 * Отпечаток устройства: видеокарта, экран, часовой пояс, язык, браузер.
 * Чистка данных сайта и режим инкогнито его не меняют.
 *
 * Полной защитой это не является: другой браузер, другой компьютер или
 * включённая защита от слежки дадут другой отпечаток.
 */
export const getFingerprint = (): string => {
  if (Platform.OS !== "web") return "";
  try {
    const nav: any = globalThis.navigator || {};
    const scr: any = (globalThis as any).screen || {};
    const parts = [
      nav.userAgent || "",
      nav.platform || "",
      (nav.languages || [nav.language]).join(","),
      `${scr.width}x${scr.height}x${scr.colorDepth}`,
      String(nav.hardwareConcurrency || ""),
      String(nav.deviceMemory || ""),
      String(nav.maxTouchPoints || ""),
      Intl.DateTimeFormat().resolvedOptions().timeZone || "",
      String(new Date().getTimezoneOffset()),
      webglSignature(),
      canvasSignature(),
    ];
    return hash(parts.join("~"));
  } catch {
    return "";
  }
};

export const getUserAgent = (): string => {
  if (Platform.OS !== "web") return `${Platform.OS} app`;
  try {
    return globalThis.navigator?.userAgent || "";
  } catch {
    return "";
  }
};

export interface BanStatus {
  blocked: boolean;
  reason?: string;
  until?: string | null;
  forever?: boolean;
}
