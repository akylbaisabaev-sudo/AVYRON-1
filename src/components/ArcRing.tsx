import React from "react";

export interface ArcRingProps {
  size: number;
  /** 0…1 */
  progress: number;
  thickness?: number;
  color?: string;
  track?: string;
  /** плавно доводить дугу до нового значения */
  smooth?: boolean;
}

/**
 * Кольцо-прогресс: вокруг видео-кружка и на индикаторе отправки. В браузере рисует CSS (conic-gradient) —
 * для процессора почти бесплатно. На телефоне то же самое рисует ArcRing.native.tsx.
 */
export const ArcRing: React.FC<ArcRingProps> = ({ size, progress, thickness = 4, color = "#fff", track = "rgba(255,255,255,0.22)", smooth }) => {
  const p = Math.max(0, Math.min(1, progress || 0));
  const mask = `radial-gradient(farthest-side, transparent calc(100% - ${thickness}px), #000 calc(100% - ${thickness}px))`;
  return React.createElement("div", {
    "aria-hidden": true,
    style: {
      position: "absolute",
      left: 0,
      top: 0,
      width: size,
      height: size,
      borderRadius: "50%",
      pointerEvents: "none",
      background: `conic-gradient(${color} ${p * 360}deg, ${track} 0deg)`,
      WebkitMask: mask,
      mask,
      transition: smooth ? "background 200ms linear" : undefined,
    },
  });
};
