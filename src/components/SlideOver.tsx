import React, { useEffect, useRef, useState } from "react";
import { Animated, PanResponder, StyleSheet, useWindowDimensions, View } from "react-native";
import { easeOut, isWeb, ND } from "../lib/anim";
import { useTheme } from "../theme/ThemeContext";
import { useHotkey } from "../lib/hotkeys";

interface Props {
  visible: boolean;
  onRequestClose: () => void;
  children: React.ReactNode;
  /** enable Telegram-like swipe-from-left-edge to go back */
  swipeBack?: boolean;
  /**
   * Внешнее значение 0→1, которым управляет панель. Нужно, чтобы экран под ней
   * двигался синхронно (параллакс) — в том числе пока панель тянут пальцем.
   */
  driver?: Animated.Value;
}

/**
 * A screen that slides in from the right (push) and out (pop).
 * Keeps rendering its last children during the exit animation.
 */
export const SlideOver: React.FC<Props> = ({ visible, onRequestClose, children, swipeBack = true, driver }) => {
  const { width } = useWindowDimensions();
  const { c } = useTheme();
  const [mounted, setMounted] = useState(visible);
  const lastChildren = useRef<React.ReactNode>(children);
  if (visible) lastChildren.current = children;

  // 0 = off-screen right, 1 = fully shown
  const own = useRef(new Animated.Value(visible ? 1 : 0)).current;
  const progress = driver ?? own;
  const closeRef = useRef(onRequestClose);
  closeRef.current = onRequestClose;
  // Esc закрывает панель (профиль, настройки). Сам чат на узком экране так не закрываем: у него свои Esc — отмена ответа, выбора, поиска
  useHotkey("escape", () => closeRef.current(), { enabled: visible && !driver, allowInInput: true });
  const widthRef = useRef(width);
  widthRef.current = width;

  useEffect(() => {
    if (visible) {
      setMounted(true);
      Animated.spring(progress, { toValue: 1, useNativeDriver: ND, damping: 27, stiffness: 250, mass: 0.9 }).start();
    } else {
      Animated.timing(progress, { toValue: 0, duration: 280, easing: easeOut, useNativeDriver: ND }).start(({ finished }) => {
        if (finished) setMounted(false);
      });
    }
  }, [visible, progress]);

  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (e, g) =>
        swipeBack && !isWeb && g.x0 < 40 && g.dx > 12 && Math.abs(g.dx) > Math.abs(g.dy) * 2,
      onPanResponderMove: (_, g) => {
        const p = 1 - Math.max(0, g.dx) / widthRef.current;
        progress.setValue(p);
      },
      onPanResponderRelease: (_, g) => {
        if (g.dx > widthRef.current * 0.33 || g.vx > 0.6) {
          closeRef.current();
        } else {
          Animated.spring(progress, { toValue: 1, useNativeDriver: ND, damping: 24, stiffness: 260 }).start();
        }
      },
      onPanResponderTerminate: () => {
        Animated.spring(progress, { toValue: 1, useNativeDriver: ND }).start();
      },
    })
  ).current;

  if (!mounted) return null;

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents={visible ? "auto" : "none"}>
      <Animated.View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, { backgroundColor: "#000", opacity: progress.interpolate({ inputRange: [0, 1], outputRange: [0, c.isDark ? 0.55 : 0.28] }) }]}
      />
      <Animated.View
        {...pan.panHandlers}
        style={[
          StyleSheet.absoluteFill,
          {
            backgroundColor: c.bg,
            boxShadow: "-12px 0 40px rgba(0,0,0,0.35)",
            transform: [{ translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [width, 0] }) }],
          },
        ]}
      >
        {lastChildren.current}
      </Animated.View>
    </View>
  );
};
