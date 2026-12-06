import React, { useEffect, useRef } from "react";
import { Animated, Easing } from "react-native";
import Svg, { Circle } from "react-native-svg";
import type { ArcRingProps } from "./ArcRing";

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

/** Кольцо-прогресс на телефоне (в браузере то же рисует ArcRing.tsx). Дуга идёт по часовой стрелке от верха. */
export const ArcRing: React.FC<ArcRingProps> = ({ size, progress, thickness = 4, color = "#fff", track = "rgba(255,255,255,0.22)", smooth }) => {
  const p = Math.max(0, Math.min(1, progress || 0));
  const r = (size - thickness) / 2;
  const circumference = 2 * Math.PI * r;
  const value = useRef(new Animated.Value(p)).current;

  useEffect(() => {
    if (!smooth) {
      value.setValue(p);
      return;
    }
    Animated.timing(value, { toValue: p, duration: 200, easing: Easing.linear, useNativeDriver: false }).start();
  }, [p, smooth, value]);

  const dashOffset = value.interpolate({ inputRange: [0, 1], outputRange: [circumference, 0] });

  return (
    <Svg width={size} height={size} pointerEvents="none" style={{ position: "absolute", left: 0, top: 0 }} accessibilityElementsHidden>
      <Circle cx={size / 2} cy={size / 2} r={r} stroke={track} strokeWidth={thickness} fill="none" />
      <AnimatedCircle
        cx={size / 2}
        cy={size / 2}
        r={r}
        stroke={color}
        strokeWidth={thickness}
        fill="none"
        strokeDasharray={`${circumference} ${circumference}`}
        strokeDashoffset={dashOffset as any}
        rotation={-90}
        originX={size / 2}
        originY={size / 2}
      />
    </Svg>
  );
};
