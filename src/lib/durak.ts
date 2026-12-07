/** Дурак: карты и правила для подсказок на экране. Настоящую проверку делает сервер (supabase/games.sql, раздел «Дурак»). */

export const SUITS = ["S", "H", "D", "C"] as const;
export type Suit = (typeof SUITS)[number];

export const SUIT_SYMBOL: Record<string, string> = { S: "♠", H: "♥", D: "♦", C: "♣" };
export const SUIT_NAME: Record<string, string> = { S: "пики", H: "червы", D: "бубны", C: "трефы" };
export const SUIT_COLOR: Record<string, string> = { S: "#1F2430", C: "#1F2430", H: "#DC2626", D: "#DC2626" };

const RANKS = "6789TJQKA";
export const RANK_LABEL: Record<string, string> = { "6": "6", "7": "7", "8": "8", "9": "9", T: "10", J: "J", Q: "Q", K: "K", A: "A" };
const RANK_NAME: Record<string, string> = { "6": "шестёрка", "7": "семёрка", "8": "восьмёрка", "9": "девятка", T: "десятка", J: "валет", Q: "дама", K: "король", A: "туз" };

export const suitOf = (card: string) => card[0];
export const rankOf = (card: string) => RANKS.indexOf(card[1]) + 1;
export const rankChar = (card: string) => card[1];

export const durakTitle = (card: string) => `${RANK_NAME[card[1]] || card[1]} ${SUIT_NAME[card[0]] || ""}`.trim();

/** Бьёт ли карта d карту a при козыре t (то же правило, что на сервере). */
export const durakBeats = (a: string, d: string, trump: string) => (suitOf(d) === suitOf(a) ? rankOf(d) > rankOf(a) : suitOf(d) === trump && suitOf(a) !== trump);

/** Рука по порядку: сначала обычные масти по старшинству, козыри справа. */
export const sortDurak = (hand: string[], trump: string) => {
  const order = (c: string) => (suitOf(c) === trump ? 100 : SUITS.indexOf(suitOf(c) as Suit) * 10) + rankOf(c);
  return [...hand].sort((x, y) => order(x) - order(y));
};

export interface TablePair {
  a: string;
  d?: string;
}
