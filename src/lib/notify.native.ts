import { AppState } from "react-native";
import * as Notifications from "expo-notifications";
import { AudioPlayer, createAudioPlayer } from "expo-audio";
import { File, Paths } from "expo-file-system";
import { ensureMode } from "./audioPlayer.native";
import { currentPermission, requestPermission } from "./push.native";
import { renderWav } from "./soundRender";
import { DIAL_EVERY_MS, DIAL_SCORE, MESSAGE_SCORES, Note, NotifySoundKey, RING_EVERY_MS, RING_SCORE, SENT_SCORE } from "./soundScores";
import type * as Web from "./notify";
import type * as Self from "./notify.native";

/**
 * Уведомления и звуки на телефоне, пока приложение открыто. Одноимённые функции для браузера — в notify.ts.
 * Когда приложение закрыто или свёрнуто, сообщения и звонки приходят push-уведомлениями (push.native.ts).
 */

export const notificationsSupported = true;

export type NotifyPermission = "granted" | "denied" | "default" | "unsupported";

export const notifyPermission = (): NotifyPermission => currentPermission();

/** Спрашивает разрешение у системы. Если человек уже отказал дважды, система больше не спросит — тогда нужны настройки телефона. */
export const askNotifyPermission = (): Promise<NotifyPermission> => requestPermission();

/** Приложение сейчас на экране? */
export const appInFocus = (): boolean => AppState.currentState === "active";

interface LocalNotice {
  title: string;
  body?: string;
  tag?: string;
  url?: string;
  sticky?: boolean;
}

/**
 * Системный баннер, пока приложение открыто. Для сообщений он не нужен: в этот момент их показывает само приложение,
 * а когда оно свёрнуто, приходит push с сервера — два уведомления подряд были бы лишними.
 * Баннер нужен только для «пробного» уведомления в настройках.
 */
export const showNotice = async ({ title, body }: LocalNotice): Promise<void> => {
  if (!appInFocus() || currentPermission() !== "granted") return;
  try {
    await Notifications.scheduleNotificationAsync({ content: { title, body, data: { local: true } }, trigger: null });
  } catch {}
};

/** Убирает из шторки уведомление о звонке, когда на него ответили или он закончился. */
export const closeNotices = async (tag: string): Promise<void> => {
  try {
    const kind = tag === "nova-call" ? "call" : null;
    if (!kind) return;
    const shown = await Notifications.getPresentedNotificationsAsync();
    await Promise.all(
      shown.filter((n) => (n.request.content.data as any)?.type === kind).map((n) => Notifications.dismissNotificationAsync(n.request.identifier))
    );
  } catch {}
};

// ───────────────────────────────── звук ──────────────────────────────────────
// Ноты те же, что в браузере (soundScores.ts); из них один раз строится короткий файл в кэше телефона.

let soundEnabled = true;

/** Общий выключатель звуков — им управляют настройки. */
export const setSoundEnabled = (on: boolean) => {
  soundEnabled = on;
  if (!on) {
    stopRinging();
    stopDialTone();
  }
};

/** В браузере звук нужно «будить» первым касанием, на телефоне это не требуется. */
export const primeAudio = () => {};

const players = new Map<string, AudioPlayer>();

const hash = (s: string): string => {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(16);
};

const playerFor = (id: string, notes: Note[]): AudioPlayer | null => {
  const cached = players.get(id);
  if (cached) return cached;
  try {
    // в имени файла — отпечаток нот: если звук изменится в новой версии, старый файл не подхватится
    const file = new File(Paths.cache, `nova-snd-${id}-${hash(JSON.stringify(notes))}.wav`);
    if (!file.exists) {
      file.create({ overwrite: true });
      file.write(renderWav(notes));
    }
    const p = createAudioPlayer(file.uri);
    players.set(id, p);
    return p;
  } catch {
    return null;
  }
};

const playScore = (id: string, notes: Note[]) => {
  if (!soundEnabled) return;
  ensureMode();
  const p = playerFor(id, notes);
  if (!p) return;
  try {
    void p.seekTo(0).catch(() => {});
    p.play();
  } catch {}
};

/** Короткое «дзынь» на новое сообщение (стандартный звук). */
export const playMessageSound = () => playScore("msg-default", MESSAGE_SCORES.default);

/** Проиграть звук по имени. "none" — тишина, "default" — стандарт. */
export const playNotifySound = (key: NotifySoundKey = "default") => {
  if (key === "none") return;
  const notes = MESSAGE_SCORES[key] ?? MESSAGE_SCORES.default;
  playScore(`msg-${key in MESSAGE_SCORES ? key : "default"}`, notes);
};

/** Негромкий щелчок на отправку. */
export const playSentSound = () => playScore("sent", SENT_SCORE);

let ringTimer: ReturnType<typeof setInterval> | null = null;
const ringOnce = () => playScore("ring", RING_SCORE);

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

let dialTimer: ReturnType<typeof setInterval> | null = null;
const beep = () => playScore("dial", DIAL_SCORE);

/** Гудки на исходящем звонке — тише и реже. */
export const startDialTone = () => {
  if (dialTimer) return;
  beep();
  dialTimer = setInterval(beep, DIAL_EVERY_MS);
};

export const stopDialTone = () => {
  if (!dialTimer) return;
  clearInterval(dialTimer);
  dialTimer = null;
};

// ───────────────────────── значок с числом на иконке ─────────────────────────

/** Число непрочитанных на иконке приложения. */
export const setAppBadge = (count: number) => {
  Notifications.setBadgeCountAsync(Math.max(0, count)).catch(() => {});
};

/** В заголовке вкладки — только в браузере. */
export const setTabTitle = (_count: number) => {};

// Если у браузерной версии (notify.ts) появится новая функция, а здесь её забудут, проверка типов остановит сборку.
type Assert<T extends true> = T;
export type _SameApiAsWeb = Assert<typeof Self extends typeof Web ? true : false>;
