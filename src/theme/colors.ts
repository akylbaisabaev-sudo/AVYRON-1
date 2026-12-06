// AVYRON «Aurora» — собственный стиль: глубокий космический фон, живое сияние,
// стеклянные панели и фирменный градиент фиолетовый → синий → голубой.

export type ColorTuple = readonly [string, string, ...string[]];

export interface Palette {
  isDark: boolean;
  bg: string;
  surface: string;
  surfaceAlt: string;
  elevated: string;
  pressed: string;
  hover: string;
  border: string;
  text: string;
  textSecondary: string;
  textMuted: string;
  accent: string;
  accentSoft: string;
  online: string;
  read: string;
  danger: string;
  warning: string;
  chatBg: string;
  wallpaperIcon: string;
  bubbleIn: string;
  bubbleInText: string;
  bubbleInMeta: string;
  bubbleOutText: string;
  bubbleOutMeta: string;
  bubbleOutRead: string;
  outGradient: ColorTuple;
  badgeMuted: string;
  overlay: string;
  pill: string;
  shadow: string;
  /** полупрозрачное «стекло» для парящих панелей */
  glass: string;
  glassBorder: string;
  /** три цвета фонового сияния */
  aurora: readonly [string, string, string];
  /** свечение под акцентными кнопками */
  glow: string;
}

// Фирменный градиент AVYRON: фиолетовый → синий → ледяной голубой.
export const brandGradient: ColorTuple = ["#693BFA", "#398BFF", "#22E1FF"];
export const storyGradient: ColorTuple = ["#22E1FF", "#398BFF", "#693BFA", "#A78BFA"];

export const darkPalette: Palette = {
  isDark: true,
  bg: "#090A16", // Background
  surface: "#0E0E20",
  surfaceAlt: "#15142B", // Surface
  elevated: "#1C1B38",
  pressed: "rgba(255,255,255,0.07)",
  hover: "rgba(255,255,255,0.04)",
  border: "rgba(167,139,250,0.12)",
  text: "#E8E8F5", // Text
  textSecondary: "#9292AA", // Muted
  textMuted: "#66657F",
  accent: "#A78BFA", // Glow: читается на тёмном фоне лучше, чем Primary
  accentSoft: "rgba(167,139,250,0.16)",
  online: "#2DE38A",
  read: "#4FE3FF",
  danger: "#F05268", // Danger
  warning: "#FFB547",
  chatBg: "#090A16",
  wallpaperIcon: "rgba(167,139,250,0.055)",
  bubbleIn: "#1A1932",
  bubbleInText: "#E8E8F5",
  bubbleInMeta: "#8281A0",
  bubbleOutText: "#FFFFFF",
  bubbleOutMeta: "rgba(255,255,255,0.76)",
  bubbleOutRead: "#B4F5FF",
  outGradient: ["#693BFA", "#398BFF"], // Primary → Accent
  badgeMuted: "#3E3D5C",
  overlay: "rgba(4,4,12,0.66)",
  pill: "rgba(21,20,43,0.76)",
  shadow: "rgba(0,0,0,0.5)",
  glass: "rgba(21,20,43,0.74)",
  glassBorder: "rgba(167,139,250,0.16)",
  aurora: ["#693BFA", "#398BFF", "#A78BFA"],
  glow: "rgba(105,59,250,0.55)",
};

export const lightPalette: Palette = {
  isDark: false,
  bg: "#F4F3FB",
  surface: "#FFFFFF",
  surfaceAlt: "#EFEEF8",
  elevated: "#FFFFFF",
  pressed: "rgba(30,20,80,0.06)",
  hover: "rgba(30,20,80,0.035)",
  border: "rgba(30,20,80,0.09)",
  text: "#14122B",
  textSecondary: "#6A6889",
  textMuted: "#9C9AB8",
  accent: "#6246EA",
  accentSoft: "rgba(98,70,234,0.10)",
  online: "#12B76A",
  read: "#0BA5EC",
  danger: "#E5484D",
  warning: "#F59E0B",
  chatBg: "#ECEAF7",
  wallpaperIcon: "rgba(30,20,80,0.05)",
  bubbleIn: "#FFFFFF",
  bubbleInText: "#14122B",
  bubbleInMeta: "#9C9AB8",
  bubbleOutText: "#FFFFFF",
  bubbleOutMeta: "rgba(255,255,255,0.8)",
  bubbleOutRead: "#D4F8FF",
  outGradient: ["#693BFA", "#398BFF"],
  badgeMuted: "#A9A7C4",
  overlay: "rgba(20,18,43,0.4)",
  pill: "rgba(255,255,255,0.86)",
  shadow: "rgba(30,20,80,0.14)",
  glass: "rgba(255,255,255,0.78)",
  glassBorder: "rgba(30,20,80,0.08)",
  aurora: ["#8B5CFF", "#38C6FF", "#A78BFA"],
  glow: "rgba(98,70,234,0.35)",
};

// Pairs for initials avatars (gradient top-left -> bottom-right)
export const avatarGradients: ColorTuple[] = [
  ["#FF8A80", "#E5484D"],
  ["#FFC46B", "#F97316"],
  ["#C4B5FD", "#7C3AED"],
  ["#86EFAC", "#16A34A"],
  ["#7DD3FC", "#0284C7"],
  ["#67E8F9", "#0891B2"],
  ["#F9A8D4", "#DB2777"],
  ["#A5B4FC", "#4F46E5"],
];

// Name colours for group chats (Telegram-style)
export const senderColors = ["#FF6B6B", "#F59E0B", "#22C55E", "#38BDF8", "#A78BFA", "#F472B6", "#2DD4BF"];

export const hashString = (str: string) => {
  let hash = 0;
  for (let i = 0; i < str.length; i++) hash = str.charCodeAt(i) + ((hash << 5) - hash);
  return Math.abs(hash);
};
