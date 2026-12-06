import { Platform } from "react-native";

/**
 * Адрес сайта, на котором лежат политика конфиденциальности, условия и страница удаления данных.
 * На вебе это тот же сайт. В приложениях для телефонов (там своего адреса нет) берётся
 * EXPO_PUBLIC_SITE_URL из .env — так ссылки не придётся менять в коде, когда появится свой домен.
 */
const DEFAULT_SITE = "https://nova-messanger.netlify.app";

const siteBase = (): string => {
  const fromEnv = (process.env.EXPO_PUBLIC_SITE_URL || "").trim().replace(/\/+$/, "");
  if (fromEnv) return fromEnv;
  if (Platform.OS === "web" && typeof window !== "undefined" && window.location?.origin) return window.location.origin;
  return DEFAULT_SITE;
};

export const PRIVACY_URL = `${siteBase()}/privacy.html`;
export const TERMS_URL = `${siteBase()}/terms.html`;
export const DELETE_ACCOUNT_URL = `${siteBase()}/delete-account.html`;

/** Почта поддержки: те же данные попадают в страницы политики при сборке (см. build-web.js). */
export const SUPPORT_EMAIL = (process.env.EXPO_PUBLIC_SUPPORT_EMAIL || "").trim();
export const supportMailto = SUPPORT_EMAIL ? `mailto:${SUPPORT_EMAIL}` : "";

/** Версия условий: если они изменятся, согласие придётся подтвердить заново. */
export const TERMS_VERSION = "2026-12";
