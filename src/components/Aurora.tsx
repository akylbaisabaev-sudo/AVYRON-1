import React, { memo, useEffect, useRef } from "react";
import { Animated, Easing, Platform, StyleSheet, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useTheme } from "../theme/ThemeContext";
import { useLite } from "../context/SettingsContext";

/**
 * Живой фон AVYRON — медленно плывущее сияние из трёх цветных пятен.
 *
 * В браузере движение целиком отдано CSS: оно идёт на видеокарте и не
 * нагружает приложение, даже на слабом телефоне. В нативной версии те же
 * пятна двигает Animated с нативным драйвером.
 */

const CSS_ID = "nova-aurora-css";

const ensureCss = () => {
  if (Platform.OS !== "web" || typeof document === "undefined") return;
  if (document.getElementById(CSS_ID)) return;
  const el = document.createElement("style");
  el.id = CSS_ID;
  el.textContent = `
    .nova-aurora { position:absolute; inset:0; overflow:hidden; pointer-events:none; }
    .nova-aurora i { position:absolute; display:block; border-radius:50%; aspect-ratio:1; min-width:620px; will-change:transform; }
    .nova-aurora .b1 { width:115%; left:-45%; top:-38%;
      background:radial-gradient(circle, var(--a) 0%, transparent 62%);
      animation:nova-drift-1 19s ease-in-out infinite alternate; }
    .nova-aurora .b2 { width:105%; right:-48%; top:18%;
      background:radial-gradient(circle, var(--b) 0%, transparent 60%);
      animation:nova-drift-2 24s ease-in-out infinite alternate; }
    .nova-aurora .b3 { width:95%; left:-20%; bottom:-42%;
      background:radial-gradient(circle, var(--c) 0%, transparent 60%);
      animation:nova-drift-3 28s ease-in-out infinite alternate; }
    @keyframes nova-drift-1 { from { transform:translate3d(0,0,0) scale(1); } to { transform:translate3d(26%,18%,0) scale(1.22); } }
    @keyframes nova-drift-2 { from { transform:translate3d(0,0,0) scale(1.1); } to { transform:translate3d(-30%,-16%,0) scale(0.9); } }
    @keyframes nova-drift-3 { from { transform:translate3d(0,0,0) scale(0.95); } to { transform:translate3d(24%,-22%,0) scale(1.25); } }
    @media (prefers-reduced-motion: reduce) { .nova-aurora i { animation:none !important; } }
  `;
  document.head.appendChild(el);
};

interface Props {
  /** насколько яркое сияние: 1 — экран входа, 0.4 — фон чата */
  intensity?: number;
  /** цвет подложки; по умолчанию фон темы */
  base?: string;
}

const NativeBlob: React.FC<{ color: string; style: object; dx: number; dy: number; duration: number }> = ({ color, style, dx, dy, duration }) => {
  const a = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(a, { toValue: 1, duration, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(a, { toValue: 0, duration, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [a, duration]);
  return (
    <Animated.View
      style={[
        styles.blob,
        style,
        {
          transform: [
            { translateX: a.interpolate({ inputRange: [0, 1], outputRange: [0, dx] }) },
            { translateY: a.interpolate({ inputRange: [0, 1], outputRange: [0, dy] }) },
            { scale: a.interpolate({ inputRange: [0, 1], outputRange: [1, 1.2] }) },
          ],
        },
      ]}
    >
      <LinearGradient colors={[color, "transparent"]} start={{ x: 0.3, y: 0.2 }} end={{ x: 0.9, y: 0.9 }} style={styles.blobFill} />
    </Animated.View>
  );
};

export const Aurora: React.FC<Props> = memo(({ intensity = 1, base }) => {
  const { c } = useTheme();
  const lite = useLite();
  const [a, b, d] = c.aurora;
  // в светлой теме пятна мягче, иначе текст теряет контраст
  const opacity = (c.isDark ? 0.42 : 0.3) * intensity;

  // экономия: просто ровный фон, без бесконечной анимации
  if (lite) return <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: base ?? c.bg }]} />;

  if (Platform.OS === "web") {
    ensureCss();
    return (
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: base ?? c.bg, overflow: "hidden" }]}>
        {React.createElement(
          "div",
          { className: "nova-aurora", style: { "--a": a, "--b": b, "--c": d, opacity } },
          React.createElement("i", { className: "b1" }),
          React.createElement("i", { className: "b2" }),
          React.createElement("i", { className: "b3" })
        )}
      </View>
    );
  }

  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: base ?? c.bg, overflow: "hidden" }]}>
      <View style={[StyleSheet.absoluteFill, { opacity }]}>
        <NativeBlob color={a} style={{ top: -170, left: -150 }} dx={70} dy={50} duration={9500} />
        <NativeBlob color={b} style={{ top: 160, right: -190 }} dx={-80} dy={-40} duration={12000} />
        <NativeBlob color={d} style={{ bottom: -190, left: -60 }} dx={60} dy={-60} duration={14000} />
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  blob: { position: "absolute", width: 420, height: 420, borderRadius: 210, overflow: "hidden" },
  blobFill: { flex: 1 },
});
