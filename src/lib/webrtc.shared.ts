/**
 * Серверы для установки соединения.
 *
 * STUN помогает устройствам найти друг друга напрямую — он бесплатный.
 * Но примерно каждый пятый звонок напрямую не проходит: мешает мобильный
 * интернет или строгий роутер. Тогда нужен TURN — он пропускает звук
 * через себя. Без него такие звонки просто обрываются.
 *
 * TURN задаётся в файле .env:
 *   EXPO_PUBLIC_TURN_URLS=turn:адрес:порт,turns:адрес:443
 *   EXPO_PUBLIC_TURN_USERNAME=логин
 *   EXPO_PUBLIC_TURN_CREDENTIAL=пароль
 */
const turnUrls: string[] = String(process.env.EXPO_PUBLIC_TURN_URLS || "")
  .split(",")
  .map((s: string) => s.trim())
  .filter(Boolean);
const turnUser = (process.env.EXPO_PUBLIC_TURN_USERNAME || "").trim();
const turnPass = (process.env.EXPO_PUBLIC_TURN_CREDENTIAL || "").trim();

export const turnConfigured = turnUrls.length > 0 && !!turnUser && !!turnPass;

export const ICE_SERVERS: RTCIceServer[] = [
  { urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] },
  { urls: ["stun:stun.cloudflare.com:3478"] },
  ...(turnConfigured ? [{ urls: turnUrls, username: turnUser, credential: turnPass }] : []),
];
