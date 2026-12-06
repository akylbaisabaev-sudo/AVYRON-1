import { useSyncExternalStore } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as api from "./api";

/** Языки перевода: код совпадает с кодом на сервере (Edge Function). */
export const TRANSLATE_LANGS: { code: string; name: string }[] = [
  { code: "ru", name: "Русский" },
  { code: "en", name: "English" },
  { code: "uk", name: "Українська" },
  { code: "kk", name: "Қазақша" },
  { code: "ky", name: "Кыргызча" },
  { code: "uz", name: "Oʻzbekcha" },
  { code: "tr", name: "Türkçe" },
  { code: "es", name: "Español" },
  { code: "de", name: "Deutsch" },
  { code: "fr", name: "Français" },
  { code: "it", name: "Italiano" },
  { code: "pt", name: "Português" },
  { code: "pl", name: "Polski" },
  { code: "ar", name: "العربية" },
  { code: "zh", name: "中文" },
  { code: "ja", name: "日本語" },
  { code: "ko", name: "한국어" },
  { code: "hi", name: "हिन्दी" },
];

export const langName = (code: string) => TRANSLATE_LANGS.find((l) => l.code === code)?.name || code;

export interface TranslationEntry {
  lang: string;
  status: "loading" | "done";
  text?: string;
  /** сообщение уже на выбранном языке */
  same?: boolean;
}

const KEY = "nova.translate.lang";
const entries = new Map<string, TranslationEntry>();
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

const deviceLang = (): string => {
  try {
    const loc = String(Intl.DateTimeFormat().resolvedOptions().locale || "ru").slice(0, 2).toLowerCase();
    return TRANSLATE_LANGS.some((l) => l.code === loc) ? loc : "en";
  } catch {
    return "ru";
  }
};

let target = deviceLang();
AsyncStorage.getItem(KEY)
  .then((v) => {
    if (v && TRANSLATE_LANGS.some((l) => l.code === v) && v !== target) {
      target = v;
      emit();
    }
  })
  .catch(() => {});

export const getTargetLang = () => target;
export const setTargetLang = (code: string) => {
  if (!TRANSLATE_LANGS.some((l) => l.code === code)) return;
  target = code;
  AsyncStorage.setItem(KEY, code).catch(() => {});
  emit();
};
export const useTargetLang = () => useSyncExternalStore(subscribe, getTargetLang, getTargetLang);

export const getTranslation = (messageId: string) => entries.get(messageId);
/** Перевод, показанный под сообщением (или идущий сейчас). */
export const useTranslation = (messageId: string) => useSyncExternalStore(subscribe, () => entries.get(messageId), () => undefined);

export const hideTranslation = (messageId: string) => {
  if (entries.delete(messageId)) emit();
};

/** Переводит сообщение на выбранный язык. Бросает ошибку (в том числе PremiumRequiredError), а показ ошибки оставляет вызывающему. */
export const requestTranslation = async (messageId: string): Promise<void> => {
  const lang = target;
  const cur = entries.get(messageId);
  if (cur && cur.lang === lang && (cur.status === "loading" || cur.status === "done")) return;
  entries.set(messageId, { lang, status: "loading" });
  emit();
  try {
    const r = await api.translateMessage(messageId, lang);
    // пока шёл запрос, перевод могли скрыть: тогда ничего не показываем
    if (entries.get(messageId)?.status !== "loading") return;
    entries.set(messageId, { lang, status: "done", text: r.text, same: r.same });
    emit();
  } catch (e) {
    if (entries.get(messageId)?.status === "loading") {
      entries.delete(messageId);
      emit();
    }
    throw e;
  }
};
