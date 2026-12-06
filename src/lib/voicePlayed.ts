import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";

/**
 * Какие входящие голосовые уже прослушаны. Хранится на этом устройстве
 * (в браузере — localStorage, на телефоне — AsyncStorage), между устройствами не синхронизируется.
 */
const KEY = "nova.voice.played";
const MAX = 800;

let cache: Set<string> | null = null;

const parse = (raw: string | null | undefined, into: Set<string>) => {
  try {
    if (raw) (JSON.parse(raw) as string[]).forEach((id) => into.add(id));
  } catch {}
};

const load = (): Set<string> => {
  if (cache) return cache;
  const set = new Set<string>();
  cache = set;
  if (Platform.OS === "web") {
    try {
      parse((globalThis as any).localStorage?.getItem(KEY), set);
    } catch {}
  } else {
    // на телефоне чтение асинхронное: пока оно идёт, уже отмеченные в этом запуске id остаются в наборе
    AsyncStorage.getItem(KEY)
      .then((raw) => parse(raw, set))
      .catch(() => {});
  }
  return set;
};

// читаем сразу при запуске приложения, чтобы к появлению сообщений набор был готов
load();

export const isVoicePlayed = (id?: string): boolean => !id || load().has(id);

export const markVoicePlayed = (id?: string): void => {
  if (!id) return;
  const set = load();
  if (set.has(id)) return;
  set.add(id);
  // храним только последние MAX записей
  const json = JSON.stringify(Array.from(set).slice(-MAX));
  if (Platform.OS === "web") {
    try {
      (globalThis as any).localStorage?.setItem(KEY, json);
    } catch {}
  } else {
    AsyncStorage.setItem(KEY, json).catch(() => {});
  }
};
