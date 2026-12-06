import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Platform, useColorScheme } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { darkPalette, lightPalette, Palette } from "./colors";

export type ThemeMode = "system" | "dark" | "light";

interface ThemeContextType {
  c: Palette;
  mode: ThemeMode;
  setMode: (m: ThemeMode) => void;
}

const STORAGE_KEY = "nova.themeMode";

const asMode = (v: unknown): ThemeMode | null => (v === "dark" || v === "light" || v === "system" ? v : null);

/** В браузере выбор читается сразу, на телефоне — чуть позже (см. ThemeProvider). */
const readStoredMode = (): ThemeMode => {
  if (Platform.OS !== "web") return "system";
  try {
    return asMode(globalThis.localStorage?.getItem(STORAGE_KEY)) ?? "system";
  } catch {}
  return "system";
};

const ThemeContext = createContext<ThemeContextType>({
  c: darkPalette,
  mode: "system",
  setMode: () => {},
});

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const system = useColorScheme();
  const [mode, setModeState] = useState<ThemeMode>(readStoredMode);

  // на телефоне память читается не мгновенно; если человек уже успел выбрать тему, его выбор важнее
  const chosen = useRef(false);
  useEffect(() => {
    if (Platform.OS === "web") return;
    AsyncStorage.getItem(STORAGE_KEY)
      .then((v) => {
        const m = asMode(v);
        if (m && !chosen.current) setModeState(m);
      })
      .catch(() => {});
  }, []);

  const setMode = (m: ThemeMode) => {
    chosen.current = true;
    setModeState(m);
    try {
      if (Platform.OS === "web") globalThis.localStorage?.setItem(STORAGE_KEY, m);
      else AsyncStorage.setItem(STORAGE_KEY, m).catch(() => {});
    } catch {}
  };

  const c = useMemo(() => {
    const resolved = mode === "system" ? (system === "light" ? "light" : "dark") : mode;
    return resolved === "light" ? lightPalette : darkPalette;
  }, [mode, system]);

  // Keep the page background in sync on web (prevents white flashes / overscroll)
  useEffect(() => {
    if (Platform.OS !== "web" || typeof document === "undefined") return;
    document.body.style.backgroundColor = c.bg;
    document.documentElement.style.backgroundColor = c.bg;
    document.documentElement.style.colorScheme = c.isDark ? "dark" : "light";
  }, [c]);

  return <ThemeContext.Provider value={{ c, mode, setMode }}>{children}</ThemeContext.Provider>;
};

export const useTheme = () => useContext(ThemeContext);
