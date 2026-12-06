/**
 * Эмодзи и стикеры.
 *
 * Эмодзи — обычные символы Unicode, поэтому их видят все, даже если набор «Premium».
 * Стикер отправляется как короткое сообщение вида [[sticker:набор:номер]] и в чате
 * рисуется крупной картинкой. Номера стикеров нельзя менять местами — только добавлять в конец набора.
 * Наборы с картинками (AVYRON) хранят в glyphs эмодзи-подпись для превью, а сами картинки — в images.
 */
import { ImageSourcePropType } from "react-native";
import { effectPreview } from "./emojiEffects";

export interface EmojiCategory {
  id: string;
  icon: string;
  label: string;
  premium?: boolean;
  emojis: string[];
}

const list = (s: string) => s.split(/\s+/).filter(Boolean);

export const EMOJI_CATEGORIES: EmojiCategory[] = [
  {
    id: "smileys",
    icon: "😀",
    label: "Смайлы",
    emojis: list(
      "😀 😃 😄 😁 😆 😅 😂 🤣 🥲 ☺️ 😊 😇 🙂 🙃 😉 😌 😍 🥰 😘 😗 😙 😚 😋 😛 😝 😜 🤪 🤨 🧐 🤓 😎 🥸 🤩 🥳 😏 😒 😞 😔 😟 😕 🙁 ☹️ 😣 😖 😫 😩 🥺 😢 😭 😤 😠 😡 🤬 🤯 😳 🥵 🥶 😱 😨 😰 😥 😓 🤗 🤔 🤭 🤫 🤥 😶 😐 😑 😬 🙄 😯 😦 😧 😮 😲 🥱 😴 🤤 😪 😵 🤐 🥴 🤢 🤮 🤧 😷 🤒 🤕 🤑 🤠 😈 👿 👹 👺 🤡 💩 👻 💀 ☠️ 👽 👾 🤖 🎃 😺 😸 😹 😻 😼 😽 🙀 😿 😾"
    ),
  },
  {
    id: "people",
    icon: "👋",
    label: "Жесты и люди",
    emojis: list(
      "👍 👎 👌 🤌 🤏 ✌️ 🤞 🤟 🤘 🤙 👈 👉 👆 👇 ☝️ ✋ 🤚 🖐️ 🖖 👋 🤝 👏 🙌 👐 🤲 🙏 ✍️ 💅 🤳 💪 🦾 🦵 🦶 👂 👃 🧠 👀 👁️ 👅 👄 👶 🧒 👦 👧 🧑 👨 👩 🧔 👴 👵 🙋 🙆 🙅 🙇 🤦 🤷 💁 🙎 💆 💇 🚶 🏃 💃 🕺 👯 🧘"
    ),
  },
  {
    id: "hearts",
    icon: "❤️",
    label: "Сердца",
    emojis: list(
      "❤️ 🧡 💛 💚 💙 💜 🖤 🤍 🤎 💔 ❣️ 💕 💞 💓 💗 💖 💘 💝 💟 ♥️ 💌 💋 💍 💎 🌹 🥀 💐 🌸 💑 💏 😍 🥰 😘"
    ),
  },
  {
    id: "animals",
    icon: "🐱",
    label: "Животные и природа",
    emojis: list(
      "🐶 🐱 🐭 🐹 🐰 🦊 🐻 🐼 🐨 🐯 🦁 🐮 🐷 🐸 🐵 🙈 🙉 🙊 🐔 🐧 🐦 🐤 🦆 🦅 🦉 🦇 🐺 🐗 🐴 🦄 🐝 🐛 🦋 🐌 🐞 🐜 🕷️ 🦂 🐢 🐍 🦎 🐙 🦑 🦐 🦀 🐠 🐟 🐬 🐳 🐋 🦈 🐊 🐅 🐆 🦓 🦍 🐘 🦛 🦏 🐪 🦒 🦘 🐃 🐂 🐄 🐎 🐖 🐏 🐑 🦙 🐐 🦌 🐕 🐩 🐈 🐓 🦃 🦚 🦜 🦢 🕊️ 🐇 🦝 🦨 🦡 🦦 🦥 🐁 🐀 🐿️ 🦔 🌵 🎄 🌲 🌳 🌴 🌱 🌿 ☘️ 🍀 🍁 🍂 🍃 🌺 🌻 🌼 🌷"
    ),
  },
  {
    id: "food",
    icon: "🍕",
    label: "Еда и напитки",
    emojis: list(
      "🍏 🍎 🍐 🍊 🍋 🍌 🍉 🍇 🍓 🍈 🍒 🍑 🥭 🍍 🥥 🥝 🍅 🍆 🥑 🥦 🥬 🥒 🌶️ 🌽 🥕 🧄 🧅 🥔 🍠 🥐 🥯 🍞 🥖 🧀 🥚 🍳 🥞 🧇 🥓 🥩 🍗 🍖 🌭 🍔 🍟 🍕 🥪 🌮 🌯 🥗 🍝 🍜 🍲 🍛 🍣 🍱 🥟 🍤 🍙 🍚 🍘 🍥 🥠 🍢 🍡 🍧 🍨 🍦 🥧 🧁 🍰 🎂 🍮 🍭 🍬 🍫 🍿 🍩 🍪 🌰 🥜 🍯 🥛 ☕ 🍵 🧃 🥤 🍶 🍺 🍻 🥂 🍷 🥃 🍸 🍹 🍾 🧊 🥄 🍴 🍽️"
    ),
  },
  {
    id: "activity",
    icon: "⚽",
    label: "Спорт и игры",
    emojis: list(
      "⚽ 🏀 🏈 ⚾ 🥎 🎾 🏐 🏉 🎱 🏓 🏸 🥅 🏒 🏑 🏏 ⛳ 🏹 🎣 🥊 🥋 ⛸️ 🎿 🛷 🏂 🏋️ 🤸 🤺 🏇 🧗 🏄 🏊 🚴 🏆 🥇 🥈 🥉 🏅 🎖️ 🎫 🎟️ 🎪 🎭 🎨 🎬 🎤 🎧 🎼 🎹 🥁 🎷 🎺 🎸 🎻 🎲 ♟️ 🎯 🎳 🎮 🎰 🧩"
    ),
  },
  {
    id: "travel",
    icon: "✈️",
    label: "Путешествия",
    emojis: list(
      "🚗 🚕 🚙 🚌 🚎 🏎️ 🚓 🚑 🚒 🚐 🚚 🚛 🚜 🛵 🏍️ 🚲 🛴 🚨 🚔 🚍 🚘 🚖 🚡 🚠 🚟 🚃 🚋 🚞 🚝 🚄 🚅 🚈 🚂 🚆 🚇 🚊 🚉 ✈️ 🛫 🛬 🚁 🚀 🛸 🛰️ ⛵ 🚤 🛥️ 🚢 ⚓ 🚧 ⛽ 🚏 🚦 🗺️ 🗿 🗽 🗼 🏰 🏯 🏟️ 🎡 🎢 🎠 ⛲ ⛱️ 🏖️ 🏝️ 🏜️ 🌋 ⛰️ 🏔️ 🗻 🏕️ ⛺ 🏠 🏡 🏢 🏬 🏥 🏦 🏨 🏪 🏫 ⛪ 🕌 🕍 🌅 🌄 🌇 🌆 🌃 🌉 🌁"
    ),
  },
  {
    id: "objects",
    icon: "💡",
    label: "Предметы",
    emojis: list(
      "⌚ 📱 📲 💻 ⌨️ 🖥️ 🖨️ 🖱️ 💽 💾 💿 📷 📸 📹 🎥 📞 ☎️ 📺 📻 🎙️ ⏰ ⏳ ⌛ 📡 🔋 🔌 💡 🔦 🕯️ 🧯 🛒 💰 💳 💸 💵 💶 💷 ⚖️ 🔧 🔨 🛠️ ⛏️ 🔩 ⚙️ 🧱 🧲 🔫 💣 🧨 🔪 🗡️ ⚔️ 🛡️ 🚬 🔮 🧿 💈 🔭 🔬 💊 💉 🧬 🦠 🧪 🧫 🌡️ 🧹 🧺 🧻 🚽 🚿 🛁 🧼 🧽 🔑 🗝️ 🚪 🛋️ 🛏️ 🧸 🖼️ 🎁 🎈 🎀 🎊 🎉 ✉️ 📦 📫 📝 📁 📅 📌 📎 ✂️ 🔒 🔓 📚 📖 🔖"
    ),
  },
  {
    id: "symbols",
    icon: "💯",
    label: "Символы",
    emojis: list(
      "💯 🔥 ✨ ⭐ 🌟 💫 ⚡ 💥 💢 💦 💨 💤 🎵 🎶 ✅ ❌ ❎ ➕ ➖ ➗ ✖️ ♾️ ‼️ ⁉️ ❓ ❔ ❕ ❗ 〰️ ©️ ®️ ™️ 🔔 🔕 🔝 🔙 🔚 🔛 🔜 🔰 ⚠️ 🚫 ⛔ 📵 🔞 ☢️ ☣️ ⬆️ ➡️ ⬇️ ⬅️ ↗️ ↘️ ↙️ ↖️ ↕️ ↔️ 🔄 🔃 🔁 🔂 ▶️ ⏸️ ⏹️ ⏺️ ⏭️ ⏮️ ⏩ ⏪ 🔀 🔼 🔽 ☮️ ☯️ ✝️ ☪️ ✡️ 🔯 ♈ ♉ ♊ ♋ ♌ ♍ ♎ ♏ ♐ ♑ ♒ ♓ ⛎ 🆗 🆒 🆕 🆓 🆙 🆘 🅰️ 🅱️ 🆎 🅾️ 🔴 🟠 🟡 🟢 🔵 🟣 ⚫ ⚪ 🟤 🔶 🔷 🔺 🔻 💠 🔘 🏁 🚩 🎌 🏳️ 🏴"
    ),
  },
  {
    id: "premium",
    icon: "👑",
    label: "Premium",
    premium: true,
    emojis: list(
      "👑 💎 🔱 ⚜️ 🪙 🦄 🐉 🐲 🦋 🦚 🦢 🦅 🦁 🐆 🐺 🦊 🐬 🐳 🦈 🪄 🌌 🪐 🌠 ☄️ 🎆 🎇 🛸 🏰 🗽 🎭 🥂 🍾 🏵️ ❄️ ☃️ 🌊 🌪️ 🌈 🤑 😈 👻 🤖 👽 🧙 🧛 🧜 🧚 🧞 🦸 🦹 🥷 👸 🤴 🎅 🧑‍🚀 🕶️ 🎩 👒 💄 👠 👗 🧣 🧤 🎒 🛍️ 🏎️ 🛥️ 🏝️ 🌋 🗻 🎼 🪘 🎻 🥁 🎷"
    ),
  },
];

export interface StickerPack {
  id: string;
  title: string;
  icon: string;
  premium: boolean;
  /** цвета плитки; у обычных наборов их нет — стикер рисуется без фона */
  colors?: readonly [string, string];
  glyphs: string[];
  /** если есть, стикеры рисуются этими картинками (по одной на каждый glyph) */
  images?: ImageSourcePropType[];
  /** картинка вместо эмодзи на вкладке набора */
  iconImage?: ImageSourcePropType;
}

/** Фирменные стикеры-эмоции маскота AVYRON, по порядку: радость, подмигивание, влюблённость, обнимашки, смех, удивление, сон, слёзы. */
const NOVA_IMAGES: ImageSourcePropType[] = [
  require("../../assets/stickers/nova/1.png"),
  require("../../assets/stickers/nova/2.png"),
  require("../../assets/stickers/nova/3.png"),
  require("../../assets/stickers/nova/4.png"),
  require("../../assets/stickers/nova/5.png"),
  require("../../assets/stickers/nova/6.png"),
  require("../../assets/stickers/nova/7.png"),
  require("../../assets/stickers/nova/8.png"),
];

export const STICKER_PACKS: StickerPack[] = [
  {
    id: "nova",
    title: "AVYRON",
    icon: "😊",
    iconImage: NOVA_IMAGES[0],
    premium: false,
    glyphs: list("😊 😉 😍 🥰 😂 😮 😴 😢"),
    images: NOVA_IMAGES,
  },
  {
    id: "classic",
    title: "Классика",
    icon: "😀",
    premium: false,
    glyphs: list("😀 😂 🥰 😎 😭 😡 🤔 😴 🙏 👍 👎 👏 🎉 ❤️ 🔥 💯"),
  },
  {
    id: "faces",
    title: "Эмоции",
    icon: "🥳",
    premium: false,
    glyphs: list("🥳 🤩 😍 🥺 😱 🤯 🤪 😏 🙄 😬 🤗 🤫 🤤 😇 🥶 🥵"),
  },
  {
    id: "food",
    title: "Еда",
    icon: "🍕",
    premium: false,
    glyphs: list("🍕 🍔 🍟 🌮 🍣 🍜 🍩 🍰 🍦 🍓 🍉 🥑 ☕ 🍺 🍷 🧁"),
  },
  {
    id: "animals",
    title: "Зверята",
    icon: "🐱",
    premium: false,
    glyphs: list("🐱 🐶 🐼 🦊 🐸 🐵 🦁 🐯 🐨 🐰 🐧 🦄 🐢 🐙 🦋 🐝"),
  },
  {
    id: "neon",
    title: "Неон",
    icon: "⚡",
    premium: true,
    colors: ["#7C3AED", "#EC4899"],
    glyphs: list("🔥 💎 👑 ⚡ 🚀 🌈 🎧 🎮 🕶️ 💣 🎯 🏆 🥇 💸 🤑 😈"),
  },
  {
    id: "cosmos",
    title: "Космос",
    icon: "🪐",
    premium: true,
    colors: ["#0F172A", "#4F46E5"],
    glyphs: list("🌌 🪐 🌠 ☄️ 🌙 ☀️ 🛸 🚀 👽 🛰️ 🌍 ⭐ 🌟 💫 🔭 🧑‍🚀"),
  },
  {
    id: "royal",
    title: "Роскошь",
    icon: "👑",
    premium: true,
    colors: ["#B45309", "#FBBF24"],
    glyphs: list("👑 💎 💍 🏰 🦢 🥂 🍾 🌹 🦚 🏆 🎭 🦁 🔱 ⚜️ 🕊️ 💐"),
  },
];

export interface ParsedSticker {
  pack: StickerPack;
  glyph: string;
  index: number;
}

const STICKER_RE = /^\[\[sticker:([a-z0-9_-]+):(\d+)\]\]$/;

/** Текст сообщения для отправки стикера. index — номер в наборе, начиная с 0. */
export const makeStickerContent = (packId: string, index: number): string => `[[sticker:${packId}:${index + 1}]]`;

/** Если сообщение — стикер, возвращает набор и картинку, иначе null. */
export const parseSticker = (content?: string | null): ParsedSticker | null => {
  if (!content) return null;
  const m = STICKER_RE.exec(content.trim());
  if (!m) return null;
  const pack = STICKER_PACKS.find((p) => p.id === m[1]);
  const index = Number(m[2]) - 1;
  if (!pack || !(index >= 0 && index < pack.glyphs.length)) return null;
  return { pack, glyph: pack.glyphs[index], index };
};

/** Для списка чатов, ответов и уведомлений: «😀 Стикер» и «🎉 Эффект» вместо служебного текста. */
export const stickerPreview = (content?: string | null): string => {
  const s = parseSticker(content);
  if (s) return `${s.glyph} Стикер`;
  return effectPreview(content) || content || "";
};
