import React, { useEffect, useState } from "react";
import { Platform } from "react-native";
import { useTheme } from "../theme/ThemeContext";
import { getTip, hideTip, subscribeTip, TipState } from "../lib/tooltip";
import { comboLabel } from "../lib/hotkeys";

/**
 * Рисует подсказку поверх всего (в body), поэтому её не обрезают ни окна, ни шапка.
 * Под кнопкой, а у нижнего края окна — над ней; по горизонтали не выходит за экран.
 */
export const TooltipHost: React.FC = () => {
  const { c } = useTheme();
  const [tip, setTip] = useState<TipState | null>(getTip());

  useEffect(() => subscribeTip(() => setTip(getTip())), []);

  // подсказка не должна «зависнуть»: прячем при прокрутке, нажатии и уходе вкладки в фон
  useEffect(() => {
    if (Platform.OS !== "web") return;
    const doc: any = (globalThis as any).document;
    const g: any = globalThis;
    const hide = () => hideTip();
    doc.addEventListener("pointerdown", hide, true);
    doc.addEventListener("keydown", hide, true);
    doc.addEventListener("scroll", hide, true);
    g.addEventListener("blur", hide);
    return () => {
      doc.removeEventListener("pointerdown", hide, true);
      doc.removeEventListener("keydown", hide, true);
      doc.removeEventListener("scroll", hide, true);
      g.removeEventListener("blur", hide);
    };
  }, []);

  if (Platform.OS !== "web" || !tip) return null;
  const g: any = globalThis;
  const RD = require("react-dom");
  const sc = tip.shortcut ? comboLabel(tip.shortcut) : "";
  // ширина на глаз: достаточно, чтобы не вылезти за край окна
  const w = Math.min(280, tip.label.length * 6.9 + (sc ? sc.length * 7.5 + 30 : 22));
  const vw = g.innerWidth || 1024;
  const vh = g.innerHeight || 768;
  const left = Math.max(8, Math.min(vw - w - 8, tip.cx - w / 2));
  const above = tip.bottom + 44 > vh;
  const style: any = {
    position: "fixed",
    left,
    top: above ? undefined : tip.bottom + 8,
    bottom: above ? vh - tip.top + 8 : undefined,
    zIndex: 2147483000,
    pointerEvents: "none",
    maxWidth: 280,
    padding: "5px 9px",
    borderRadius: 8,
    fontSize: 12,
    lineHeight: "16px",
    fontWeight: 500,
    whiteSpace: "nowrap",
    color: "#fff",
    background: c.isDark ? "rgba(36,36,58,0.97)" : "rgba(20,20,36,0.94)",
    boxShadow: "0 6px 18px rgba(0,0,0,0.28)",
    animation: "nova-tip-in .14s ease-out both",
    display: "flex",
    alignItems: "center",
    gap: 8,
  };
  const el = React.createElement(
    "div",
    { role: "tooltip", style },
    tip.label,
    sc ? React.createElement("span", { style: { opacity: 0.62, fontWeight: 600, fontSize: 11 } }, sc) : null
  );
  return RD.createPortal(el, (globalThis as any).document.body);
};
