import { Linking } from "react-native";

/** Имя бота с кодами входа (без @). Прописывается в .env: EXPO_PUBLIC_TELEGRAM_BOT=nova_codes_bot */
export const TELEGRAM_BOT = (process.env.EXPO_PUBLIC_TELEGRAM_BOT || "").trim().replace(/^@/, "");

export const openTelegramBot = () => {
  if (!TELEGRAM_BOT) return;
  Linking.openURL(`https://t.me/${TELEGRAM_BOT}?start=login`).catch(() => {});
};
