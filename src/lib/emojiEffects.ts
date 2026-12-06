/**
 * Эффекты эмодзи: большая анимация поверх чата (конфетти, сердца, огонь и т. п.).
 *
 * Эффект отправляется коротким сообщением вида [[fx:1f389]] и в ленте рисуется как крупный эмодзи.
 * Когда сообщение приходит или человек нажимает на него, поверх чата проигрывается анимация.
 * Файлы анимаций лежат в public/fx/<код>.tgs (набор эффектов эмодзи Telegram; сжатый Lottie).
 *
 * Кому что доступно, задают три списка ниже: достаточно перенести код из одного списка в другой.
 * Уровни по возрастанию: для всех → Pro → Premium. Premium открыто всё, Pro — свой раздел и общий.
 * Видят и смотрят эффекты все; уровень проверяется только при отправке.
 */
import { tierAtLeast, UserTier } from "../types";

export interface EmojiEffect {
  /** шестнадцатеричные коды символов через дефис, например 1f389 или 2764-200d-1f525 */
  id: string;
  emoji: string;
  /** с какого уровня можно отправлять */
  tier: UserTier;
}

/** Для всех. */
const FREE = "1f389 2764 1f44d 1f44e 1f525 1f602 1f923 1f60d 1f601 1f60a 1f622 1f62d 1f621 1f914 1f44f 1f64f 1f631 1f970 1f60e 1f4af 1f44c 1f618 1f494 2705";

/** С AVYRON Pro и выше. */
const PRO =
  "1f929 1f92f 1f973 1f92c 1f92e 1f971 1f974 1f928 1f610 1f634 1f913 1f917 1f91d 1f607 1f628 1f648 " +
  "1f64a 1f649 1f485 1f92a 1f92d 1f608 1f47b 1f921 1f937 1f926 1f915 1f912 1f975 1f976 1f62b 1f925 " +
  "1f4a9 2764-200d-1f525 1f90e 1f498 1f48b 1f440 270d 261d 270c 1f918 1f596 1f44b 1f90c 1faf6 1faf5 1f31a " +
  "1f911 1f635-200d-1f4ab";

/** Только с AVYRON Premium: высший уровень, ему открыто всё. */
const PREMIUM =
  "1f386 1f388 1f4b8 2744 1f54a 1f433 1f32d 26a1 1f34c 1f3c6 1f353 1f37e 1f595 1f468-200d-1f4bb 1f383 1fae1 " +
  "2603 1f384 1f385 1f5ff 1f192 1f984 1f48a 1f47e 2728 1f3f4-200d-2620 1f451 1f51d 1f51e 1fae8 1f382 1faa9 " +
  "1f490 1f46e-200d-2642 1f483 1f57a 1f445 1fae0 1f4a5 1f48e 1f43e 1fae6 1f38a 1f346";

// Эти символы по умолчанию рисуются чёрно-белыми, поэтому после них нужен селектор эмодзи
const NEEDS_VS16 = new Set([0x2764, 0x2744, 0x2603, 0x270d, 0x261d, 0x270c, 0x1f54a, 0x2640, 0x2642, 0x2620]);

const glyphOf = (id: string): string =>
  id
    .split("-")
    .map((h) => parseInt(h, 16))
    .map((cp) => String.fromCodePoint(cp) + (NEEDS_VS16.has(cp) ? "️" : ""))
    .join("");

const build = (ids: string, tier: UserTier): EmojiEffect[] =>
  ids
    .split(/\s+/)
    .filter(Boolean)
    .map((id) => ({ id, emoji: glyphOf(id), tier }));

export const EMOJI_EFFECTS: EmojiEffect[] = [...build(FREE, "free"), ...build(PRO, "pro"), ...build(PREMIUM, "premium")];

export const EFFECT_TIERS: UserTier[] = ["free", "pro", "premium"];
export const EFFECT_TIER_TITLES: Record<UserTier, string> = { free: "Для всех", premium: "Premium", pro: "Pro" };

export const EFFECT_COUNTS: Record<UserTier, number> = {
  free: EMOJI_EFFECTS.filter((e) => e.tier === "free").length,
  premium: EMOJI_EFFECTS.filter((e) => e.tier === "premium").length,
  pro: EMOJI_EFFECTS.filter((e) => e.tier === "pro").length,
};

const BY_ID = new Map(EMOJI_EFFECTS.map((e) => [e.id, e]));

export const effectUrl = (id: string): string => `/fx/${id}.tgs`;
/** Маленькое зацикленное превью для ячейки в панели. */
export const effectThumbUrl = (id: string): string => `/fx/t/${id}.webp`;

const FX_RE = /^\[\[fx:([0-9a-f]+(?:-[0-9a-f]+)*)\]\]$/;

/** Текст сообщения для отправки эффекта. */
export const makeEffectContent = (id: string): string => `[[fx:${id}]]`;

/** Если сообщение — эффект, возвращает его, иначе null. */
export const parseEffect = (content?: string | null): EmojiEffect | null => {
  if (!content) return null;
  const m = FX_RE.exec(content.trim());
  return (m && BY_ID.get(m[1])) || null;
};

/** Для списка чатов, ответов и уведомлений: «🎉 Эффект» вместо служебного текста. */
export const effectPreview = (content?: string | null): string | null => {
  const e = parseEffect(content);
  if (!e) return null;
  // Эмодзи новее Unicode 13 (🫠 🫡 🪩 …) на многих компьютерах рисуются пустой коробкой, поэтому для них общий значок
  const old = e.id.split("-").every((h) => parseInt(h, 16) < 0x1fa70);
  return `${old ? e.emoji : "✨"} Эффект`;
};

export const canSendEffect = (have: UserTier, e: EmojiEffect): boolean => tierAtLeast(have, e.tier);

// ── «шина»: кто угодно просит проиграть эффект, окно чата его показывает ──────
type Listener = (id: string) => void;
const listeners = new Set<Listener>();

export const playEffect = (id: string): void => {
  listeners.forEach((l) => l(id));
};

export const subscribeEffects = (l: Listener): (() => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
