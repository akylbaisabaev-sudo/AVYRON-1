import { useAuth } from "../context/AuthContext";
import { useSettings } from "../context/SettingsContext";
import { useTheme } from "../theme/ThemeContext";
import { ColorTuple } from "../theme/colors";
import { hasPremium } from "../types";

export interface BubblePreset {
  id: string;
  name: string;
  colors: ColorTuple;
}

/**
 * Цвета исходящих сообщений (AVYRON Premium). Набор фиксированный: все цвета достаточно тёмные,
 * чтобы белый текст на них всегда читался.
 */
export const BUBBLE_PRESETS: BubblePreset[] = [
  { id: "nova", name: "AVYRON", colors: ["#693BFA", "#398BFF"] },
  { id: "sunset", name: "Закат", colors: ["#EA580C", "#BE185D"] },
  { id: "ocean", name: "Океан", colors: ["#0284C7", "#2563EB"] },
  { id: "emerald", name: "Изумруд", colors: ["#059669", "#0F766E"] },
  { id: "rose", name: "Роза", colors: ["#DB2777", "#9D174D"] },
  { id: "aurora", name: "Аврора", colors: ["#0891B2", "#7C3AED"] },
  { id: "gold", name: "Янтарь", colors: ["#B45309", "#92400E"] },
  { id: "ruby", name: "Рубин", colors: ["#DC2626", "#9F1239"] },
  { id: "graphite", name: "Графит", colors: ["#475569", "#1E293B"] },
];

/** Градиент ваших сообщений: выбранный цвет (если есть Premium) или обычный цвет темы. */
export const useOutGradient = (): ColorTuple => {
  const { c } = useTheme();
  const { settings } = useSettings();
  const { user } = useAuth();
  if (!hasPremium(user) || settings.bubbleColor === "nova") return c.outGradient;
  return BUBBLE_PRESETS.find((p) => p.id === settings.bubbleColor)?.colors ?? c.outGradient;
};
