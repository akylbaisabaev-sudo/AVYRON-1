import { Easing, Platform } from "react-native";

/** Native driver is unavailable on web — pass this instead of `true`. */
export const ND = Platform.OS !== "web";
export const isWeb = Platform.OS === "web";

export const easeOut = Easing.bezier(0.22, 1, 0.36, 1);
export const easeInOut = Easing.bezier(0.65, 0, 0.35, 1);

/** Breakpoint for the two-pane (Telegram Desktop / WhatsApp Web) layout */
export const WIDE_BREAKPOINT = 900;

/** Шрифт заголовков. Пока он грузится, используется системный. */
export const FONT_DISPLAY = "Unbounded";

/** Готовые пружины — чтобы движение во всём приложении было одного характера. */
export const SPRING = {
  /** быстрый и собранный: нажатия, переключатели */
  snappy: { damping: 20, stiffness: 320, mass: 0.7 },
  /** мягкий с лёгким перелётом: появление элементов */
  bouncy: { damping: 13, stiffness: 240, mass: 0.8 },
  /** плавный: экраны и панели */
  gentle: { damping: 26, stiffness: 240, mass: 0.95 },
} as const;
