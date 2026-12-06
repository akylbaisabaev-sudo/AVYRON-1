import { Platform } from "react-native";
import { isSupabaseConfigured, supabase } from "./supabase";
import { getUserAgent } from "./device";

/**
 * Push-уведомления: приходят, даже когда приложение полностью закрыто.
 *
 * Как это устроено:
 *   1. Браузер регистрирует service worker (файл /sw.js) — он живёт отдельно
 *      от вкладки и просыпается, когда приходит уведомление.
 *   2. Браузер выдаёт «адрес подписки», мы храним его в таблице push_subscriptions.
 *   3. Когда кто-то пишет или звонит, приложение просит Edge Function на
 *      Supabase отправить уведомление по этим адресам.
 *
 * Где работает: Chrome и Firefox на компьютере, Chrome на Android.
 * На iPhone — только если человек добавил AVYRON на домашний экран (так решила Apple).
 */

const isWeb = Platform.OS === "web";
const g: any = globalThis as any;

export const VAPID_PUBLIC_KEY = (process.env.EXPO_PUBLIC_VAPID_PUBLIC_KEY || "").trim();

/** Ключи прописаны — значит, отправка уведомлений настроена. */
export const pushConfigured = VAPID_PUBLIC_KEY.length > 20;

export const pushSupported =
  isWeb &&
  typeof g.navigator !== "undefined" &&
  "serviceWorker" in g.navigator &&
  typeof g.PushManager !== "undefined";

export const isIOS = (): boolean => {
  if (!isWeb) return false;
  try {
    const ua = g.navigator?.userAgent || "";
    const touchMac = /Macintosh/.test(ua) && (g.navigator?.maxTouchPoints || 0) > 1;
    return /iPad|iPhone|iPod/.test(ua) || touchMac;
  } catch {
    return false;
  }
};

/** Приложение открыто с домашнего экрана, а не во вкладке браузера. */
export const isStandalone = (): boolean => {
  if (!isWeb) return false;
  try {
    return g.matchMedia?.("(display-mode: standalone)")?.matches === true || g.navigator?.standalone === true;
  } catch {
    return false;
  }
};

/** На айфоне push появится только после «На экран Домой». */
export const iosNeedsInstall = (): boolean => isIOS() && !isStandalone();

/** Почему push недоступен — текст для человека. */
export const pushUnavailableReason = (): string | null => {
  if (!isWeb) return "Эта настройка работает в веб-версии AVYRON.";
  if (!pushSupported) {
    return iosNeedsInstall()
      ? "На айфоне уведомления приходят только из приложения на домашнем экране. Нажмите «Поделиться» → «На экран Домой», откройте AVYRON с иконки и включите здесь снова."
      : "Браузер не поддерживает уведомления при закрытом приложении. Попробуйте Chrome.";
  }
  if (!pushConfigured) return "Отправка уведомлений ещё не настроена владельцем приложения.";
  if (!isSupabaseConfigured) return "Нет связи с базой.";
  if (iosNeedsInstall()) {
    return "На айфоне откройте AVYRON с домашнего экрана: «Поделиться» → «На экран Домой». Во вкладке браузера Apple уведомления не присылает.";
  }
  return null;
};

const urlBase64ToUint8Array = (base64: string): Uint8Array => {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const normalized = (base64 + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = g.atob(normalized);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
};

const bufToBase64 = (buf: ArrayBuffer | null): string => {
  if (!buf) return "";
  const bytes = new Uint8Array(buf);
  let s = "";
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return g.btoa(s);
};

let swPromise: Promise<any> | null = null;

/** Регистрирует service worker. Он же показывает уведомления. */
export const registerServiceWorker = async (): Promise<any | null> => {
  if (!pushSupported) return null;
  if (!swPromise) {
    swPromise = g.navigator.serviceWorker
      .register("/sw.js", { scope: "/" })
      .then(async (reg: any) => {
        await g.navigator.serviceWorker.ready;
        return reg;
      })
      .catch(() => null);
  }
  return swPromise;
};

/** Уже подписаны на этом устройстве? */
export const hasPushSubscription = async (): Promise<boolean> => {
  if (!pushSupported) return false;
  try {
    const reg = await g.navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager?.getSubscription();
    return !!sub;
  } catch {
    return false;
  }
};

/**
 * Включает push на этом устройстве: подписывает браузер и сохраняет адрес в базу.
 * Возвращает текст ошибки или null, если всё получилось.
 */
export const enablePush = async (): Promise<string | null> => {
  const blocked = pushUnavailableReason();
  if (blocked) return blocked;

  const reg = await registerServiceWorker();
  if (!reg) return "Не удалось запустить фоновую часть приложения.";

  try {
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY),
      });
    }

    const json = sub.toJSON?.() || {};
    const p256dh = json.keys?.p256dh || bufToBase64(sub.getKey?.("p256dh"));
    const auth = json.keys?.auth || bufToBase64(sub.getKey?.("auth"));
    if (!sub.endpoint || !p256dh || !auth) return "Браузер не выдал ключи подписки.";

    const { error } = await supabase.rpc("save_push_subscription", {
      _endpoint: sub.endpoint,
      _p256dh: p256dh,
      _auth: auth,
      _ua: getUserAgent().slice(0, 300),
    });
    if (error) throw error;
    return null;
  } catch (err: any) {
    const name = err?.name || "";
    if (name === "NotAllowedError") return "Уведомления запрещены в настройках браузера для этого сайта.";
    return err?.message || "Не удалось включить уведомления.";
  }
};

/** Выключает push на этом устройстве. */
export const disablePush = async (): Promise<void> => {
  if (!pushSupported) return;
  try {
    const reg = await g.navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager?.getSubscription();
    if (!sub) return;
    const endpoint = sub.endpoint;
    await sub.unsubscribe().catch(() => {});
    if (isSupabaseConfigured) {
      await supabase.rpc("delete_push_subscription", { _endpoint: endpoint }).then(() => {});
    }
  } catch {}
};

/**
 * Вход в аккаунт: если на этом устройстве push уже включали, перепривязываем подписку
 * к текущему аккаунту — иначе уведомления уйдут не тому. На телефоне то же делает push.native.ts.
 */
export const restorePush = async (): Promise<void> => {
  await registerServiceWorker();
  if (await hasPushSubscription()) await enablePush();
};

/** Нажатие на уведомление открывает нужный чат. В браузере это делает service worker, сам по себе чат не выбирается. */
export const onPushOpen = (_handler: (chatId: string) => void): (() => void) => () => {};

/**
 * Выход из аккаунта: этот браузер перестаёт получать уведомления прежнего аккаунта.
 * Подписка самого браузера остаётся — при следующем входе мы привяжем её к тому, кто вошёл.
 */
export const detachPush = async (): Promise<void> => {
  if (!pushSupported || !isSupabaseConfigured) return;
  try {
    const reg = await g.navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager?.getSubscription();
    if (sub) await supabase.rpc("delete_push_subscription", { _endpoint: sub.endpoint });
  } catch {}
};

/**
 * Просит сервер разослать уведомление. Ошибки глушим: уведомление —
 * приятное дополнение, из-за него сообщение не должно «падать».
 */
const call = async (body: Record<string, unknown>) => {
  if (!pushConfigured || !isSupabaseConfigured) return;
  try {
    await supabase.functions.invoke("notify", { body });
  } catch {
    /* не шумим */
  }
};

export const pushNewMessage = (chatId: string, preview: string, chatTitle?: string) =>
  call({ type: "message", chatId, preview: preview.slice(0, 160), chatTitle });

export const pushIncomingCall = (calleeId: string, kind: "audio" | "video") =>
  call({ type: "call", calleeId, kind });

/** «Ваш ход» и итог игры: сервер сам проверяет игру и собирает текст (см. функцию notify). */
export const pushGameTurn = (gameId: string) => call({ type: "game_turn", gameId });
