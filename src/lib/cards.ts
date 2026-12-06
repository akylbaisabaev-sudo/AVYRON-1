/**
 * Карточная игра. Карта — две буквы: цвет R/Y/G/B (красный, жёлтый, зелёный, синий) или W (без цвета) и значение:
 * 0–9 число, S пропуск хода, V разворот, D «+2», WW «Радуга», WF «Шторм» (+4), WX «Обмен».
 * Правила проверяет сервер; здесь они нужны только чтобы подсказать, какие карты можно положить.
 */
export const CARD_COLORS: Record<string, string> = { R: "#E5484D", Y: "#F2B01E", G: "#2FB36B", B: "#2F7DF6", W: "#1F2430" };
export const PICK_COLORS = ["R", "Y", "G", "B"] as const;
export const COLOR_RU: Record<string, string> = { R: "красный", Y: "жёлтый", G: "зелёный", B: "синий" };

export const cardCol = (card: string) => card[0];
export const cardFace = (card: string) => card[1];
export const isDigit = (face?: string) => !!face && face.length === 1 && face >= "0" && face <= "9";

/** Можно ли положить карту на верхнюю: тот же цвет, то же число или значок, соседнее число (на 1 больше или меньше) или цветная карта. */
export const unoCan = (top: string, color: string, card: string): boolean => {
  if (!top || !card) return false;
  if (card[0] === "W") return true;
  if (card[0] === color) return true;
  if (card[1] === top[1]) return true;
  if (isDigit(card[1]) && isDigit(top[1])) return Math.abs(Number(card[1]) - Number(top[1])) === 1;
  return false;
};

const FACE_RANK: Record<string, number> = { S: 10, V: 11, D: 12, W: 20, F: 21, X: 22 };
const rank = (card: string) => {
  const ci = "RYGBW".indexOf(card[0]);
  const f = isDigit(card[1]) ? Number(card[1]) : FACE_RANK[card[1]] ?? 30;
  return (ci < 0 ? 9 : ci) * 100 + f;
};
/** Рука по цветам и числам, чтобы карты лежали аккуратно. */
export const sortHand = (hand: string[]) => [...hand].sort((a, b) => rank(a) - rank(b));

const FACE_NAME: Record<string, string> = { S: "пропуск", V: "разворот", D: "+2" };
export const cardTitle = (card: string): string => {
  if (!card || card.length !== 2) return "карта";
  if (card === "WW") return "Радуга";
  if (card === "WF") return "Шторм +4";
  if (card === "WX") return "Обмен";
  return `${COLOR_RU[card[0]] || ""} ${isDigit(card[1]) ? card[1] : FACE_NAME[card[1]] || ""}`.trim();
};
