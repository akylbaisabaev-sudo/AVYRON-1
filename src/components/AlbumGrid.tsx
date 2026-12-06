import React, { useMemo } from "react";
import { StyleProp, useWindowDimensions, View, ViewStyle } from "react-native";
import { Attachment } from "../types";
import { MediaTile } from "./MediaTile";
import { useAspects } from "../lib/mediaAspect";

interface Props {
  items: Attachment[];
  width: number;
  radius?: StyleProp<ViewStyle>;
  messageId?: string;
  failed?: boolean;
  onOpen?: (att: Attachment) => void;
  onCancel?: () => void;
  onRetry?: () => void;
}

const GAP = 2;

interface Cell {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Сколько ячеек в каждом ряду для 5–10 фото. */
const ROWS: Record<number, number[]> = { 5: [2, 3], 6: [3, 3], 7: [2, 2, 3], 8: [2, 3, 3], 9: [3, 3, 3], 10: [2, 2, 3, 3] };

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/**
 * Раскладка альбома «как в Telegram»: одно фото — по своим пропорциям, 2 — рядом, 3 — одно большое и два маленьких, дальше рядами.
 * `aspects` — ширина/высота каждого снимка (undefined, пока не знаем), `maxH` — выше этого плитка не растёт.
 */
export const albumLayout = (n: number, W: number, aspects: (number | undefined)[], maxH: number): { cells: Cell[]; height: number } => {
  if (n <= 1) {
    // По своим пропорциям: высокий скриншот остаётся высоким (до maxH), а не режется под квадрат.
    const h = Math.round(clamp(W / (aspects[0] || 1.35), W * 0.5, Math.max(W * 0.5, maxH)));
    return { cells: [{ x: 0, y: 0, w: W, h }], height: h };
  }
  if (n === 2) {
    const w = (W - GAP) / 2;
    const avg = ((aspects[0] || 0.91) + (aspects[1] || 0.91)) / 2;
    const h = Math.round(clamp(w / avg, w * 0.8, Math.max(w * 0.8, Math.min(w * 1.7, maxH))));
    return { cells: [{ x: 0, y: 0, w, h }, { x: w + GAP, y: 0, w, h }], height: h };
  }
  if (n === 3) {
    const bigW = Math.round((W - GAP) * 0.64);
    const smallW = W - GAP - bigW;
    const H = Math.round(W * 0.85);
    const sh = (H - GAP) / 2;
    return {
      cells: [
        { x: 0, y: 0, w: bigW, h: H },
        { x: bigW + GAP, y: 0, w: smallW, h: sh },
        { x: bigW + GAP, y: sh + GAP, w: smallW, h: sh },
      ],
      height: H,
    };
  }
  const plan = n === 4 ? [2, 2] : ROWS[Math.min(n, 10)] || [3, 3, 3, 3];
  const cells: Cell[] = [];
  let y = 0;
  let i = 0;
  plan.forEach((cols) => {
    const w = (W - GAP * (cols - 1)) / cols;
    const h = Math.round(w * (cols === 2 ? 0.95 : 0.9));
    for (let c = 0; c < cols && i < n; c++, i++) cells.push({ x: c * (w + GAP), y, w, h });
    y += h + GAP;
  });
  return { cells, height: y - GAP };
};

/** Несколько фото и видео одним сообщением — единая композиция с общими скруглёнными углами. */
export const AlbumGrid: React.FC<Props> = ({ items, width, radius, messageId, failed, onOpen, onCancel, onRetry }) => {
  const { height: screenH } = useWindowDimensions();
  const aspects = useAspects(items);
  const maxH = Math.round(Math.min(width * 1.6, screenH * 0.6));
  const aspectKey = aspects.map((a) => (a ? a.toFixed(3) : "?")).join(",");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const { cells, height } = useMemo(() => albumLayout(items.length, width, aspects, maxH), [items.length, width, maxH, aspectKey]);
  return (
    <View style={[{ width, height, overflow: "hidden", marginBottom: 2 }, radius]}>
      {items.map((att, i) => {
        const cell = cells[i];
        if (!cell) return null;
        return (
          <View key={att.id} style={{ position: "absolute", left: cell.x, top: cell.y, width: cell.w, height: cell.h }}>
            <MediaTile att={att} width={cell.w} height={cell.h} messageId={messageId} failed={failed} onOpen={onOpen} onCancel={onCancel} onRetry={onRetry} />
          </View>
        );
      })}
    </View>
  );
};
