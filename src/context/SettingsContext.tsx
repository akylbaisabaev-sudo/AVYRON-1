import React, { createContext, useContext, useEffect, useMemo, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";
import { primeAudio, setSoundEnabled } from "../lib/notify";
import { clearWeak, looksWeak, markWeak, startFpsProbe } from "../lib/lite";
import { DEFAULT_WALLPAPER, normalizeWallpaper, WallpaperConfig } from "../lib/wallpapers";

export type FontSize = "small" | "normal" | "large";
export type PowerSaving = "auto" | "on" | "off";
export type FolderKey = "all" | "unread" | "direct" | "group" | "channel";

export interface AppSettings {
  /** размер текста сообщений */
  fontSize: FontSize;
  /** узор на фоне переписки */
  wallpaper: boolean;
  /** Enter отправляет сообщение (на компьютере) */
  enterToSend: boolean;
  /** показывать картинки в чатах сразу */
  autoLoadMedia: boolean;
  /** какие папки показывать над списком чатов */
  folders: FolderKey[];
  /** показывать истории */
  showStories: boolean;
  /** звуки сообщений и звонков */
  sound: boolean;
  /** цвет своих сообщений (AVYRON Premium), id из BUBBLE_PRESETS */
  bubbleColor: string;
  /** смотреть чужие истории анонимно (AVYRON Premium) */
  storiesIncognito: boolean;
  /** экономия ресурсов: упрощённое оформление для слабых устройств */
  powerSaving: PowerSaving;
  /** фон чатов по умолчанию (то, что изменено относительно стандартного) */
  wallpaperDefault: Partial<WallpaperConfig> | null;
  /** отдельные обои для отдельных переписок: id чата → изменения */
  chatWallpapers: Record<string, Partial<WallpaperConfig>>;
}

const DEFAULTS: AppSettings = {
  fontSize: "normal",
  wallpaper: true,
  enterToSend: true,
  autoLoadMedia: true,
  folders: ["all", "unread", "direct", "group", "channel"],
  showStories: true,
  sound: true,
  bubbleColor: "nova",
  storiesIncognito: false,
  powerSaving: "auto",
  wallpaperDefault: null,
  chatWallpapers: {},
};

const KEY = "nova.settings.v1";

interface SettingsContextType {
  settings: AppSettings;
  update: <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => void;
  reset: () => void;
  /** множитель размера шрифта сообщений */
  fontScale: number;
  /** сейчас включено упрощённое оформление */
  lite: boolean;
  /** режим включился сам, потому что устройство слабое */
  autoLite: boolean;
  /** итоговые обои чата: общие настройки + свои для этого чата. Без chatId — общие. */
  wallpaperFor: (chatId?: string | null) => WallpaperConfig;
  /** есть ли у этого чата собственные обои */
  hasChatWallpaper: (chatId: string) => boolean;
  /** меняет обои этого чата (chatId) или общие (null) */
  setWallpaper: (chatId: string | null, patch: Partial<WallpaperConfig>) => void;
  /** возвращает обои чата к общим (chatId) или общие к стандартным (null) */
  resetWallpaper: (chatId: string | null) => void;
}

const SettingsContext = createContext<SettingsContextType>({
  settings: DEFAULTS,
  update: () => {},
  reset: () => {},
  fontScale: 1,
  lite: false,
  autoLite: false,
  wallpaperFor: () => DEFAULT_WALLPAPER,
  hasChatWallpaper: () => false,
  setWallpaper: () => {},
  resetWallpaper: () => {},
});

const readSync = (): AppSettings => {
  if (Platform.OS !== "web") return DEFAULTS;
  try {
    const raw = globalThis.localStorage?.getItem(KEY);
    if (raw) return { ...DEFAULTS, ...JSON.parse(raw) };
  } catch {}
  return DEFAULTS;
};

export const SettingsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [settings, setSettings] = useState<AppSettings>(readSync);

  // на телефоне читаем асинхронно
  useEffect(() => {
    if (Platform.OS === "web") return;
    AsyncStorage.getItem(KEY)
      .then((raw) => {
        if (raw) setSettings((s) => ({ ...s, ...JSON.parse(raw) }));
      })
      .catch(() => {});
  }, []);

  const persist = (next: AppSettings) => {
    try {
      if (Platform.OS === "web") globalThis.localStorage?.setItem(KEY, JSON.stringify(next));
      else AsyncStorage.setItem(KEY, JSON.stringify(next)).catch(() => {});
    } catch {}
  };

  // слабое ли устройство: признаки сразу + замер плавности через несколько секунд
  const [autoLite, setAutoLite] = useState<boolean>(looksWeak);
  useEffect(() => {
    if (settings.powerSaving !== "auto" || autoLite) return;
    return startFpsProbe(() => {
      markWeak();
      setAutoLite(true);
    });
  }, [settings.powerSaving, autoLite]);
  const lite = settings.powerSaving === "on" || (settings.powerSaving === "auto" && autoLite);

  const update: SettingsContextType["update"] = (key, value) => {
    if (key === "powerSaving" && value === "off") {
      // забываем прежний замер, чтобы потом «Авто» оценило устройство заново
      clearWeak();
      setAutoLite(false);
    }
    setSettings((prev) => {
      const next = { ...prev, [key]: value };
      persist(next);
      return next;
    });
  };

  const reset = () => {
    setSettings(DEFAULTS);
    persist(DEFAULTS);
  };

  // звук включаем заранее: браузер разрешит его только после первого касания
  useEffect(() => {
    primeAudio();
  }, []);

  useEffect(() => {
    setSoundEnabled(settings.sound);
  }, [settings.sound]);

  const fontScale = settings.fontSize === "small" ? 0.9 : settings.fontSize === "large" ? 1.15 : 1;

  // обои: общие настройки поверх стандартных, а поверх них — настройки конкретного чата
  const wallpaperFor = (chatId?: string | null): WallpaperConfig =>
    normalizeWallpaper({
      // у тех, кто раньше выключил «Фон AVYRON», общий фон остаётся однотонным
      ...(settings.wallpaper === false ? { theme: "minimal" as const } : null),
      ...(settings.wallpaperDefault || {}),
      ...((chatId && settings.chatWallpapers?.[chatId]) || {}),
    });
  const hasChatWallpaper = (chatId: string) => !!settings.chatWallpapers?.[chatId] && Object.keys(settings.chatWallpapers[chatId]).length > 0;
  const setWallpaper = (chatId: string | null, patch: Partial<WallpaperConfig>) => {
    setSettings((prev) => {
      const next: AppSettings = chatId
        ? { ...prev, chatWallpapers: { ...(prev.chatWallpapers || {}), [chatId]: { ...(prev.chatWallpapers?.[chatId] || {}), ...patch } } }
        : { ...prev, wallpaperDefault: { ...(prev.wallpaperDefault || {}), ...patch } };
      persist(next);
      return next;
    });
  };
  const resetWallpaper = (chatId: string | null) => {
    setSettings((prev) => {
      let next: AppSettings;
      if (chatId) {
        const rest = { ...(prev.chatWallpapers || {}) };
        delete rest[chatId];
        next = { ...prev, chatWallpapers: rest };
      } else {
        next = { ...prev, wallpaperDefault: null, wallpaper: true };
      }
      persist(next);
      return next;
    });
  };

  const value = useMemo(
    () => ({ settings, update, reset, fontScale, lite, autoLite, wallpaperFor, hasChatWallpaper, setWallpaper, resetWallpaper }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [settings, fontScale, lite, autoLite]
  );
  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
};

export const useSettings = () => useContext(SettingsContext);

/** Обои конкретного чата (или общие, если chatId не задан). */
export const useWallpaper = (chatId?: string | null): WallpaperConfig => {
  const { wallpaperFor } = useContext(SettingsContext);
  return wallpaperFor(chatId);
};

/** true — на слабом устройстве или при включённой экономии: рисуем проще. */
export const useLite = (): boolean => useContext(SettingsContext).lite;
