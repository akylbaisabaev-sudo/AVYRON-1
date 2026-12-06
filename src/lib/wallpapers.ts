import { ColorTuple } from "../theme/colors";

/** Встроенные темы фона чата и собственное изображение. */
export type WallpaperId = "nebula" | "orbital" | "grid" | "void" | "cosmic" | "midnight" | "aurora" | "ocean" | "minimal" | "custom";

export interface WallpaperConfig {
  theme: WallpaperId;
  /** яркость фона */
  brightness: number;
  /** непрозрачность пузырьков: меньше — стеклянные, но не меньше безопасного порога */
  bubbleOpacity: number;
  /** сила свечения (световые пятна, частицы, свечение своих сообщений) */
  glow: number;
  /** размытие своего изображения, px */
  blur: number;
  /** контрастность фона */
  contrast: number;
  /** ссылка на своё изображение (тема «custom») */
  customUrl: string | null;
}

/**
 * Безопасные пределы. Текст всегда остаётся читаемым: пузырьки не прозрачнее 78%,
 * фон не ярче 115% и не темнее 60%, а своя картинка всегда лежит под затемняющей вуалью.
 */
export const WALLPAPER_LIMITS = {
  brightness: { min: 0.6, max: 1.15 },
  bubbleOpacity: { min: 0.78, max: 1 },
  glow: { min: 0, max: 1 },
  blur: { min: 0, max: 16 },
  contrast: { min: 0.85, max: 1.2 },
} as const;

export const DEFAULT_WALLPAPER: WallpaperConfig = {
  theme: "cosmic",
  brightness: 1,
  bubbleOpacity: 1,
  glow: 0.7,
  blur: 0,
  contrast: 1,
  customUrl: null,
};

export interface WallpaperOrb {
  /** центр пятна, % ширины и высоты */
  x: number;
  y: number;
  /** диаметр, % ширины */
  size: number;
  color: string;
  /** прозрачность при glow = 1 */
  alpha: number;
}

export interface WallpaperTheme {
  id: Exclude<WallpaperId, "custom">;
  name: string;
  hint: string;
  /** три цвета фонового градиента сверху вниз */
  base: ColorTuple;
  orbs: WallpaperOrb[];
  /** цвет световых частиц */
  dots: string;
  /** показывать ли еле заметный знак AVYRON */
  symbol: boolean;
  /** рисовать ли мерцающие частицы поверх (по умолчанию да) */
  particles?: boolean;
}

export const WALLPAPER_THEMES: WallpaperTheme[] = [
  {
    id: "nebula",
    name: "AVYRON Nebula Whisper",
    hint: "Туманность и звёзды",
    base: ["#07091C", "#0B0A24", "#06081A"],
    orbs: [],
    dots: "#DCD2FF",
    symbol: false,
  },
  {
    id: "orbital",
    name: "AVYRON Orbital Lines",
    hint: "Тонкие орбиты",
    base: ["#070B1E", "#0A1028", "#080A1C"],
    orbs: [{ x: 50, y: 50, size: 110, color: "#4B6BFF", alpha: 0.14 }],
    dots: "#A9B8FF",
    symbol: false,
    particles: false,
  },
  {
    id: "grid",
    name: "AVYRON Cosmic Grid",
    hint: "Сетка и звёзды",
    base: ["#0C0B26", "#120E34", "#0B0A24"],
    orbs: [{ x: 72, y: 22, size: 90, color: "#5B5BF0", alpha: 0.18 }],
    dots: "#C8D0FF",
    symbol: false,
  },
  {
    id: "void",
    name: "AVYRON Minimal Void",
    hint: "Тёмная пустота",
    base: ["#090918", "#080916", "#09081A"],
    orbs: [
      { x: 94, y: 8, size: 110, color: "#7C5CFF", alpha: 0.2 },
      { x: 6, y: 96, size: 100, color: "#6D4FE0", alpha: 0.18 },
    ],
    dots: "#BBA9FF",
    symbol: false,
    particles: false,
  },
  {
    id: "cosmic",
    name: "AVYRON Cosmic",
    hint: "Космический фиолетовый",
    base: ["#0C0725", "#150B3F", "#080620"],
    orbs: [
      { x: 18, y: 14, size: 120, color: "#693BFA", alpha: 0.5 },
      { x: 86, y: 52, size: 100, color: "#A78BFA", alpha: 0.32 },
      { x: 30, y: 92, size: 110, color: "#398BFF", alpha: 0.34 },
    ],
    dots: "#C4B5FD",
    symbol: true,
  },
  {
    id: "midnight",
    name: "AVYRON Midnight",
    hint: "Почти чёрный",
    base: ["#05060C", "#080A16", "#04050A"],
    orbs: [{ x: 80, y: 18, size: 90, color: "#398BFF", alpha: 0.14 }],
    dots: "#8FA6D8",
    symbol: true,
  },
  {
    id: "aurora",
    name: "AVYRON Aurora",
    hint: "Северное сияние",
    base: ["#06141F", "#0A2036", "#0B1030"],
    orbs: [
      { x: 20, y: 18, size: 120, color: "#22E1FF", alpha: 0.34 },
      { x: 78, y: 40, size: 110, color: "#3DDC97", alpha: 0.26 },
      { x: 40, y: 88, size: 120, color: "#693BFA", alpha: 0.4 },
    ],
    dots: "#9EF3E3",
    symbol: true,
  },
  {
    id: "ocean",
    name: "AVYRON Ocean",
    hint: "Тёмно-синий",
    base: ["#04162E", "#06305A", "#031024"],
    orbs: [
      { x: 24, y: 22, size: 130, color: "#398BFF", alpha: 0.4 },
      { x: 84, y: 76, size: 110, color: "#22C8FF", alpha: 0.28 },
    ],
    dots: "#9CCBFF",
    symbol: true,
  },
  {
    id: "minimal",
    name: "AVYRON Minimal",
    hint: "Однотонный",
    base: ["#0A0B18", "#0A0B18", "#0A0B18"],
    orbs: [],
    dots: "#FFFFFF",
    symbol: false,
  },
];

export const wallpaperTheme = (id: WallpaperId): WallpaperTheme | null => WALLPAPER_THEMES.find((t) => t.id === id) ?? null;

export const wallpaperName = (id: WallpaperId): string => (id === "custom" ? "Своё изображение" : wallpaperTheme(id)?.name ?? "AVYRON Cosmic");

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, Number.isFinite(v) ? v : min));

/** Приводит любые сохранённые значения к безопасным: старые или испорченные настройки не сломают чат. */
export const normalizeWallpaper = (cfg: Partial<WallpaperConfig> | null | undefined): WallpaperConfig => {
  const L = WALLPAPER_LIMITS;
  const base = { ...DEFAULT_WALLPAPER, ...(cfg || {}) };
  const known = base.theme === "custom" || WALLPAPER_THEMES.some((t) => t.id === base.theme);
  return {
    theme: known ? base.theme : "cosmic",
    brightness: clamp(base.brightness, L.brightness.min, L.brightness.max),
    bubbleOpacity: clamp(base.bubbleOpacity, L.bubbleOpacity.min, L.bubbleOpacity.max),
    glow: clamp(base.glow, L.glow.min, L.glow.max),
    blur: clamp(base.blur, L.blur.min, L.blur.max),
    contrast: clamp(base.contrast, L.contrast.min, L.contrast.max),
    // без картинки «своё изображение» невозможно — возвращаемся к космосу
    customUrl: base.customUrl || null,
    ...(base.theme === "custom" && !base.customUrl ? { theme: "cosmic" as WallpaperId } : null),
  };
};

/** Делает цвет полупрозрачным: #rgb, #rrggbb, rgb() и rgba(). */
export const withAlpha = (color: string, a: number): string => {
  const alpha = Math.min(1, Math.max(0, a));
  if (alpha >= 1) return color;
  const hex = color.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hex) {
    let h = hex[1];
    if (h.length === 3) h = h.split("").map((ch) => ch + ch).join("");
    const n = parseInt(h, 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
  }
  const rgba = color.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/i);
  if (rgba) {
    const base = rgba[4] === undefined ? 1 : parseFloat(rgba[4]);
    return `rgba(${rgba[1]},${rgba[2]},${rgba[3]},${Math.round(base * alpha * 1000) / 1000})`;
  }
  return color;
};

/** Одинаковый для всех устройств набор «частиц»: позиции считаются из номера, а не случайно. */
export const WALLPAPER_DOTS = Array.from({ length: 14 }, (_, i) => {
  const r = (n: number) => {
    const v = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return v - Math.floor(v);
  };
  return { x: Math.round(r(i + 1) * 100), y: Math.round(r(i + 31) * 100), s: 2 + Math.round(r(i + 61) * 2), a: 0.25 + r(i + 91) * 0.45, d: Math.round(r(i + 121) * 6000) };
});
