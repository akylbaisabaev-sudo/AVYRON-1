import { MaterialCommunityIcons } from "@expo/vector-icons";
import type { ComponentProps } from "react";

type GlyphName = ComponentProps<typeof MaterialCommunityIcons>["name"];

/** Доска — строка из 64 символов, ряд за рядом сверху вниз (0 = a8, 63 = h1). Большие буквы — белые, маленькие — чёрные. */
export const START_BOARD = "rnbqkbnrpppppppp................................PPPPPPPPRNBQKBNR";

export const PIECE_ICON: Record<string, GlyphName> = {
  p: "chess-pawn",
  n: "chess-knight",
  b: "chess-bishop",
  r: "chess-rook",
  q: "chess-queen",
  k: "chess-king",
};

const PIECE_RU: Record<string, string> = { p: "пешка", n: "конь", b: "слон", r: "ладья", q: "ферзь", k: "король" };

export const LIGHT_SQ = "#F0D9B5";
export const DARK_SQ = "#B58863";

export const isWhitePiece = (p: string) => p !== "." && p === p.toUpperCase();

export const pieceLabel = (p: string) => (p === "." ? "пусто" : `${isWhitePiece(p) ? "белый" : "чёрный"} ${PIECE_RU[p.toLowerCase()] || ""}`.trim());

const FILES = "abcdefgh";
export const squareName = (i: number) => `${FILES[i % 8]}${8 - Math.floor(i / 8)}`;

/** Разрешённые ходы приходят от сервера числами «откуда * 64 + куда». Здесь — куда можно пойти с клетки. */
export const movesFrom = (lm: number[], from: number): number[] => lm.filter((m) => Math.floor(m / 64) === from).map((m) => m % 64);

/** Пешка дошла до последнего ряда: нужно выбрать, во что превратиться. */
export const isPromotion = (board: string, from: number, to: number) => board[from]?.toUpperCase() === "P" && (to < 8 || to >= 56);
