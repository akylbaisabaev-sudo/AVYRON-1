import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Notifications from "expo-notifications";
import * as Device from "expo-device";
import Constants from "expo-constants";
import { isSupabaseConfigured, supabase } from "./supabase";
import type * as Web from "./push";
import type * as Self from "./push.native";

/**
 * Push-уведомления на телефоне (Android и iPhone). Одноимённые функции для браузера — в push.ts.
 *
 * Как это устроено:
 *   1. Телефон просит у системы разрешение и получает «адрес» — токен Expo.
 *   2. Токен сохраняется в той же таблице push_subscriptions, что и подписки браузеров.
 *   3. Когда кто-то пишет или звонит, приложение просит Edge Function «notify» разослать уведомление;
 *      она отправляет его через сервис Expo, а тот — через Google (Android) или Apple (iPhone).
 *
 * Для Android нужен файл google-services.json из Firebase, для iPhone — аккаунт Apple Developer
 * (ключи загружаются в Expo командой eas credentials). Подробнее — в README.
 */

const KEY_OFF = "nova.push.off";
const KEY_TOKEN = "nova.push.token";

/** Для телефона ключи браузера не нужны; имя оставлено, чтобы экраны одинаково работали и в вебе. */
export const VAPID_PUBLIC_KEY = "";
export const pushConfigured = true;
export const pushSupported = true;
export const isIOS = (): boolean => Platform.OS === "ios";
export const isStandalone = (): boolean => true;
/** На телефоне «добавить на домашний экран» не требуется. */
export const iosNeedsInstall = (): boolean => false;

// Пока приложение открыто, звук и баннер о сообщениях делает само приложение (см. ChatContext),
// поэтому системные уведомления в этот момент прячем. Показываем только «пробное» уведомление из настроек.
Notifications.setNotificationHandler({
  handleNotification: async (n) => {
    const local = (n.request.content.data as any)?.local === true;
    return { shouldShowBanner: local, shouldShowList: local, shouldPlaySound: false, shouldSetBadge: false };
  },
});

let channelsReady: Promise<void> | null = null;

/** Каналы Android: у каждого свои звук и важность, человек может настроить их в системе. */
const ensureChannels = (): Promise<void> => {
  if (Platform.OS !== "android") return Promise.resolve();
  if (!channelsReady) {
    channelsReady = (async () => {
      await Notifications.setNotificationChannelAsync("messages", {
        name: "Сообщения",
        importance: Notifications.AndroidImportance.HIGH,
        vibrationPattern: [0, 200, 120, 200],
        lightColor: "#7C5CFF",
        sound: "default",
      });
      await Notifications.setNotificationChannelAsync("calls", {
        name: "Звонки",
        importance: Notifications.AndroidImportance.MAX,
        vibrationPattern: [0, 500, 300, 500, 300, 500],
        lightColor: "#22C55E",
        sound: "default",
      });
    })().catch(() => {
      channelsReady = null;
    });
  }
  return channelsReady;
};

const projectId = (): string | undefined =>
  (Constants.expoConfig as any)?.extra?.eas?.projectId ?? (Constants as any).easConfig?.projectId ?? undefined;

export const pushUnavailableReason = (): string | null => {
  if (!isSupabaseConfigured) return "Нет связи с базой.";
  if (!Device.isDevice) return "Уведомления работают только на настоящем телефоне, не в эмуляторе.";
  return null;
};

/** Нужна только в браузере; на телефоне фоновая часть — сама система. */
export const registerServiceWorker = async (): Promise<null> => null;

const userTurnedOff = async (): Promise<boolean> => {
  try {
    return (await AsyncStorage.getItem(KEY_OFF)) === "1";
  } catch {
    return false;
  }
};

/** Уведомления включены на этом телефоне: система разрешила, человек не выключал, токен сохранён. */
export const hasPushSubscription = async (): Promise<boolean> => {
  try {
    if (await userTurnedOff()) return false;
    const [perm, token] = await Promise.all([Notifications.getPermissionsAsync(), AsyncStorage.getItem(KEY_TOKEN)]);
    return perm.granted && !!token;
  } catch {
    return false;
  }
};

const mapError = (err: any): string => {
  const msg = String(err?.message || err || "");
  if (/FirebaseApp|google-services|FCM|Firebase/i.test(msg)) {
    return "Для уведомлений на Android в приложение ещё не добавлен файл Firebase (google-services.json).";
  }
  if (/projectId/i.test(msg)) return "Приложение собрано без идентификатора проекта Expo (команда eas init).";
  if (/aps-environment|entitlement|APNs/i.test(msg)) return "Для уведомлений на iPhone нужен ключ Apple (аккаунт Apple Developer).";
  return msg || "Не удалось включить уведомления.";
};

/**
 * Включает push на этом телефоне: просит разрешение, получает токен и сохраняет его в базе.
 * Возвращает текст ошибки или null, если всё получилось.
 */
export const enablePush = async (): Promise<string | null> => {
  const blocked = pushUnavailableReason();
  if (blocked) return blocked;
  try {
    await ensureChannels();
    let perm = await Notifications.getPermissionsAsync();
    if (!perm.granted && perm.canAskAgain) perm = await Notifications.requestPermissionsAsync();
    permissionCache = toPermission(perm);
    if (!perm.granted) return "Уведомления запрещены. Включите их в настройках телефона: Приложения → AVYRON → Уведомления.";

    const pid = projectId();
    if (!pid) return mapError(new Error("projectId"));
    const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId: pid });

    const { error } = await supabase.rpc("save_push_token", {
      _token: token,
      _platform: Platform.OS,
      _ua: `${Device.brand ?? ""} ${Device.modelName ?? ""} ${Platform.OS} ${Platform.Version}`.trim(),
    });
    if (error) throw error;
    await AsyncStorage.multiSet([
      [KEY_TOKEN, token],
      [KEY_OFF, "0"],
    ]);
    return null;
  } catch (err: any) {
    return mapError(err);
  }
};

/** Выключает push на этом телефоне и убирает его адрес с сервера. */
export const disablePush = async (): Promise<void> => {
  try {
    await AsyncStorage.setItem(KEY_OFF, "1");
  } catch {}
  await detachPush();
};

/**
 * Выход из аккаунта: телефон перестаёт получать уведомления прежнего аккаунта.
 * При следующем входе токен привяжется к тому, кто вошёл (см. restorePush).
 */
export const detachPush = async (): Promise<void> => {
  if (!isSupabaseConfigured) return;
  try {
    const token = await AsyncStorage.getItem(KEY_TOKEN);
    if (token) await supabase.rpc("delete_push_subscription", { _endpoint: token });
    await AsyncStorage.removeItem(KEY_TOKEN);
  } catch {}
};

/**
 * Вход в аккаунт: на телефоне уведомления включены сразу, пока человек не выключил их сам.
 * Если система ещё не спрашивала разрешение, она спросит сейчас.
 */
export const restorePush = async (): Promise<void> => {
  if (await userTurnedOff()) return;
  await enablePush();
};

/** Нажатие на уведомление: открываем нужный чат. Возвращает функцию отписки. */
let lastHandledResponse = "";

export const onPushOpen = (handler: (chatId: string) => void): (() => void) => {
  const open = (r: Notifications.NotificationResponse | null) => {
    if (!r) return;
    const id = r.notification.request.identifier;
    if (id === lastHandledResponse) return;
    const chatId = (r.notification.request.content.data as any)?.chatId;
    if (typeof chatId !== "string" || !chatId) return;
    lastHandledResponse = id;
    handler(chatId);
  };
  // приложение было закрыто, и его открыли нажатием на уведомление
  open(Notifications.getLastNotificationResponse());
  const sub = Notifications.addNotificationResponseReceivedListener(open);
  return () => sub.remove();
};

// ───────────────── разрешение системы (нужно экрану настроек, там оно читается без ожидания) ─────────────────

type Permission = "granted" | "denied" | "default" | "unsupported";

const toPermission = (p: { granted: boolean; canAskAgain: boolean; status: string }): Permission =>
  p.granted ? "granted" : p.status === "undetermined" ? "default" : "denied";

let permissionCache: Permission = "default";
Notifications.getPermissionsAsync()
  .then((p) => {
    permissionCache = toPermission(p);
  })
  .catch(() => {});

export const currentPermission = (): Permission => permissionCache;

export const requestPermission = async (): Promise<Permission> => {
  try {
    await ensureChannels();
    let p = await Notifications.getPermissionsAsync();
    if (!p.granted && p.canAskAgain) p = await Notifications.requestPermissionsAsync();
    permissionCache = toPermission(p);
  } catch {}
  return permissionCache;
};

// ───────────────── просьба к серверу разослать уведомление ─────────────────

const call = async (body: Record<string, unknown>) => {
  if (!isSupabaseConfigured) return;
  try {
    await supabase.functions.invoke("notify", { body });
  } catch {
    /* не шумим: уведомление — приятное дополнение, из-за него сообщение не должно «падать» */
  }
};

export const pushNewMessage = (chatId: string, preview: string, chatTitle?: string) =>
  call({ type: "message", chatId, preview: preview.slice(0, 160), chatTitle });

export const pushIncomingCall = (calleeId: string, kind: "audio" | "video") => call({ type: "call", calleeId, kind });

/** «Ваш ход» и итог игры: сервер сам проверяет игру и собирает текст (см. функцию notify). */
export const pushGameTurn = (gameId: string) => call({ type: "game_turn", gameId });

// Если у браузерной версии (push.ts) появится новая функция, а здесь её забудут, проверка типов остановит сборку.
type Assert<T extends true> = T;
export type _SameApiAsWeb = Assert<typeof Self extends typeof Web ? true : false>;
