import { Platform } from "react-native";

export interface Fix {
  lat: number;
  lng: number;
  accuracy?: number;
}

/** Код ошибки: 1 — нет доступа, 2 — не удалось определить, 3 — слишком долго, 0 — геолокации нет совсем. */
export class GeoError extends Error {
  constructor(public code: 0 | 1 | 2 | 3) {
    super(`geo ${code}`);
  }
}

export const GEO_TIMEOUT_MS = 12000;

/** Текст ошибки для человека. */
export const geoErrorText = (code?: number): string => {
  if (code === 1) {
    return Platform.OS === "web"
      ? "Нет доступа к геопозиции. Разрешите его в настройках браузера (значок замка рядом с адресом) и попробуйте снова."
      : "Нет доступа к геопозиции. Разрешите его в настройках телефона: Приложения → AVYRON → Разрешения.";
  }
  if (code === 2) return "Не удалось определить, где вы находитесь. Проверьте, что геолокация включена на устройстве.";
  if (code === 3) return "Определение заняло слишком долго. Попробуйте ещё раз.";
  return "Геопозиция недоступна на этом устройстве.";
};
