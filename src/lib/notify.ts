import { Platform } from "react-native";
import { DEFAULT_VOLUME, DIAL_EVERY_MS, DIAL_SCORE, MESSAGE_SCORES, Note, NotifySoundKey, RING_EVERY_MS, RING_SCORE, SENT_SCORE } from "./soundScores";

/**
 * Уведомления и звуки, пока приложение открыто (пусть и в соседней вкладке).
 *
 * Когда приложение полностью закрыто, это уже не работает — там нужен push,
 * им занимается src/lib/push.ts.
 */

const isWeb = Platform.OS === "web";
const g: any = globalThis as any;

export const notificationsSupported = isWeb && typeof g.Notification !== "undefined";

export type NotifyPermission = "granted" | "denied" | "default" | "unsupported";

export const notifyPermission = (): NotifyPermission => {
  if (!notificationsSupported) return "unsupported";
  try {
    return g.Notification.permission as NotifyPermission;
  } catch {
    return "unsupported";
  }
};

/** Спрашивает разрешение. Вызывать только из нажатия — иначе браузер не покажет окно. */
export const askNotifyPermission = async (): Promise<NotifyPermission> => {
  if (!notificationsSupported) return "unsupported";
  try {
    const res = await g.Notification.requestPermission();
    return res as NotifyPermission;
  } catch {
    return notifyPermission();
  }
};

/** Человек прямо сейчас смотрит на приложение? */
export const appInFocus = (): boolean => {
  if (!isWeb) return true;
  try {
    const doc: any = g.document;
    if (!doc) return true;
    if (doc.visibilityState !== "visible") return false;
    return typeof doc.hasFocus === "function" ? doc.hasFocus() : true;
  } catch {
    return true;
  }
};

interface LocalNotice {
  title: string;
  body?: string;
  tag?: string;
  url?: string;
  /** не гаснет само — для звонков */
  sticky?: boolean;
}

/** Системное уведомление поверх других окон. */
export const showNotice = async ({ title, body, tag, url, sticky }: LocalNotice): Promise<void> => {
  if (notifyPermission() !== "granted") return;

  const options: any = {
    body,
    tag: tag || "nova",
    icon: "/icon-192.png",
    badge: "/icon-192.png",
    data: { url: url || "/" },
    requireInteraction: !!sticky,
    renotify: true,
  };

  // Через service worker надёжнее: на Android обычные уведомления запрещены.
  try {
    const reg = await g.navigator?.serviceWorker?.getRegistration?.();
    if (reg?.showNotification) {
      await reg.showNotification(title, options);
      return;
    }
  } catch {}

  try {
    const n = new g.Notification(title, options);
    n.onclick = () => {
      try {
        g.focus?.();
        g.parent?.focus?.();
      } catch {}
      n.close();
    };
  } catch {}
};

export const closeNotices = async (tag: string) => {
  try {
    const reg = await g.navigator?.serviceWorker?.getRegistration?.();
    const list = await reg?.getNotifications?.({ tag });
    list?.forEach((n: any) => n.close());
  } catch {}
};

// ───────────────────────────────── звук ──────────────────────────────────────

let audio: AudioContext | null = null;
let soundEnabled = true;

/** Общий выключатель звуков — им управляют настройки. */
export const setSoundEnabled = (on: boolean) => {
  soundEnabled = on;
  if (!on) {
    stopRinging();
    stopDialTone();
  }
};

const ctx = (): AudioContext | null => {
  if (!isWeb) return null;
  try {
    const Ctor = g.AudioContext || g.webkitAudioContext;
    if (!Ctor) return null;
    if (!audio) audio = new Ctor();
    if (audio!.state === "suspended") audio!.resume().catch(() => {});
    return audio;
  } catch {
    return null;
  }
};

/**
 * Браузер не даёт играть звук, пока человек ни разу не нажал на страницу.
 * Поэтому «будим» звук на первом касании — дальше он работает сам.
 */
export const primeAudio = () => {
  if (!isWeb) return;
  const wake = () => {
    ctx();
    g.removeEventListener?.("pointerdown", wake);
    g.removeEventListener?.("keydown", wake);
  };
  g.addEventListener?.("pointerdown", wake, { once: true });
  g.addEventListener?.("keydown", wake, { once: true });
};

const tone = (freq: number, at: number, dur: number, volume = DEFAULT_VOLUME) => {
  if (!soundEnabled) return;
  const c = ctx();
  if (!c) return;
  const osc = c.createOscillator();
  const gain = c.createGain();
  osc.type = "sine";
  osc.frequency.value = freq;
  const t0 = c.currentTime + at;
  gain.gain.setValueAtTime(0, t0);
  gain.gain.linearRampToValueAtTime(volume, t0 + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(gain).connect(c.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
};

const playScore = (notes: Note[]) => notes.forEach(([freq, at, dur, volume]) => tone(freq, at, dur, volume));

/** Короткое «дзынь» на новое сообщение (стандартный звук). */
export const playMessageSound = () => playScore(MESSAGE_SCORES.default);

/** Проиграть звук по имени. "none" — тишина, "default" — стандарт. */
export const playNotifySound = (key: NotifySoundKey = "default") => {
  if (key === "none") return;
  playScore(MESSAGE_SCORES[key] ?? MESSAGE_SCORES.default);
};

/** Негромкий щелчок на отправку. */
export const playSentSound = () => playScore(SENT_SCORE);

let ringTimer: ReturnType<typeof setInterval> | null = null;

const ringOnce = () => playScore(RING_SCORE);

/** Звонок: повторяется, пока не остановят. */
export const startRinging = () => {
  if (ringTimer) return;
  ringOnce();
  ringTimer = setInterval(ringOnce, RING_EVERY_MS);
};

export const stopRinging = () => {
  if (!ringTimer) return;
  clearInterval(ringTimer);
  ringTimer = null;
};

/** Гудки на исходящем звонке — тише и реже. */
let dialTimer: ReturnType<typeof setInterval> | null = null;

export const startDialTone = () => {
  if (dialTimer) return;
  const beep = () => playScore(DIAL_SCORE);
  beep();
  dialTimer = setInterval(beep, DIAL_EVERY_MS);
};

export const stopDialTone = () => {
  if (!dialTimer) return;
  clearInterval(dialTimer);
  dialTimer = null;
};

// ───────────────────────── значок с числом на иконке ─────────────────────────

/** Число непрочитанных на иконке приложения (поддерживают не все браузеры). */
export const setAppBadge = (count: number) => {
  if (!isWeb) return;
  try {
    if (count > 0) g.navigator?.setAppBadge?.(count);
    else g.navigator?.clearAppBadge?.();
  } catch {}
};

/** Число непрочитанных в заголовке вкладки — работает везде. */
export const setTabTitle = (count: number) => {
  if (!isWeb) return;
  try {
    const doc: any = g.document;
    if (!doc) return;
    doc.title = count > 0 ? `(${count}) AVYRON Messenger` : "AVYRON Messenger";
  } catch {}
};
