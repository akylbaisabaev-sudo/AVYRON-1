import React, { useRef, useState } from "react";
import { LayoutChangeEvent, PanResponder, StyleSheet, View } from "react-native";
import { useTheme } from "../theme/ThemeContext";

interface Props {
  value: number;
  min: number;
  max: number;
  step?: number;
  disabled?: boolean;
  onChange: (v: number) => void;
}

const THUMB = 24;

/** Простой ползунок: работает мышью, пальцем и клавишами со стрелками. */
export const Slider: React.FC<Props> = ({ value, min, max, step = 0.01, disabled, onChange }) => {
  const { c } = useTheme();
  const [w, setW] = useState(0);
  const live = useRef({ w, min, max, step, onChange, disabled });
  live.current = { w, min, max, step, onChange, disabled };
  const startX = useRef(0);

  const toValue = (x: number) => {
    const { w: width, min: lo, max: hi, step: st } = live.current;
    if (width <= 0) return lo;
    const ratio = Math.min(1, Math.max(0, x / width));
    const raw = lo + ratio * (hi - lo);
    const snapped = Math.round(raw / st) * st;
    return Math.min(hi, Math.max(lo, Math.round(snapped * 1000) / 1000));
  };

  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => !live.current.disabled,
      onMoveShouldSetPanResponder: () => !live.current.disabled,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => {
        startX.current = e.nativeEvent.locationX;
        live.current.onChange(toValue(startX.current));
      },
      onPanResponderMove: (_e, g) => live.current.onChange(toValue(startX.current + g.dx)),
    })
  ).current;

  const ratio = max > min ? Math.min(1, Math.max(0, (value - min) / (max - min))) : 0;
  const x = ratio * w;

  const onKey = (e: any) => {
    if (disabled) return;
    const k = e.nativeEvent?.key;
    const big = Math.max(step, (max - min) / 10);
    if (k === "ArrowRight" || k === "ArrowUp") onChange(Math.min(max, value + big));
    else if (k === "ArrowLeft" || k === "ArrowDown") onChange(Math.max(min, value - big));
  };

  // только веб: фокус с клавиатуры и стрелки
  const webProps = { tabIndex: disabled ? -1 : 0, onKeyDown: onKey };

  return (
    <View
      style={[styles.hit, disabled && { opacity: 0.4 }, ({ touchAction: "none", cursor: disabled ? "default" : "pointer" } as object)]}
      onLayout={(e: LayoutChangeEvent) => setW(e.nativeEvent.layout.width)}
      accessibilityRole="adjustable"
      accessibilityValue={{ min, max, now: value }}
      {...(webProps as any)}
      {...pan.panHandlers}
    >
      <View style={[styles.track, { backgroundColor: c.pressed }]} pointerEvents="none">
        <View style={[styles.fill, { width: x, backgroundColor: c.accent }]} />
      </View>
      <View pointerEvents="none" style={[styles.thumb, { left: x - THUMB / 2, backgroundColor: "#fff", borderColor: c.accent }]} />
    </View>
  );
};

const styles = StyleSheet.create({
  hit: { height: 36, justifyContent: "center", marginHorizontal: THUMB / 2 },
  track: { height: 4, borderRadius: 2, overflow: "hidden" },
  fill: { height: 4 },
  thumb: { position: "absolute", top: 6, width: THUMB, height: THUMB, borderRadius: THUMB / 2, borderWidth: 3, boxShadow: "0 2px 8px rgba(0,0,0,0.35)" },
});
