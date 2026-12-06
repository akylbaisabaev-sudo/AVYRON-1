import React, { useEffect, useRef, useState } from "react";
import { Animated, PanResponder, Platform, Pressable, ScrollView, StyleSheet, useWindowDimensions, View, ViewStyle, StyleProp } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { easeOut, ND, WIDE_BREAKPOINT } from "../lib/anim";
import { useTheme } from "../theme/ThemeContext";
import { useHotkey } from "../lib/hotkeys";
import { holdSheet } from "../lib/sheetState";
import { useKeyboardHeight } from "../lib/useKeyboardHeight";

interface Props {
  visible: boolean;
  onClose: () => void;
  children: React.ReactNode;
  /** fraction of screen height on mobile */
  heightRatio?: number;
  style?: StyleProp<ViewStyle>;
  /** на широком экране окно по высоте содержимого, а не фиксированное (для коротких подтверждений) */
  compact?: boolean;
  /** содержимое без своей прокрутки: оборачиваем в ScrollView, чтобы нижние пункты не уходили за край */
  scroll?: boolean;
}

/** Bottom sheet on phones, centered dialog on wide screens. */
export const BottomSheet: React.FC<Props> = ({ visible, onClose, children, heightRatio = 0.88, style, compact, scroll }) => {
  const { c } = useTheme();
  const { height, width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const wide = width >= WIDE_BREAKPOINT;
  // Клавиатура не должна закрывать поля в шторке. Android считает её высоту без панели навигации, поэтому добавляем её отступ.
  const kb = useKeyboardHeight();
  const lift = !wide && kb > 0 ? kb + (Platform.OS === "android" ? insets.bottom : 0) : 0;
  const [mounted, setMounted] = useState(visible);
  const last = useRef<React.ReactNode>(children);
  if (visible) last.current = children;
  const anim = useRef(new Animated.Value(0)).current;
  // Смахивание вниз за верхнюю полоску: окно едет за пальцем и закрывается, если его утянули достаточно далеко или резко
  const dragY = useRef(new Animated.Value(0)).current;
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const heightRef = useRef(0);
  // Esc закрывает самое верхнее окно
  useHotkey("escape", () => onClose(), { enabled: visible, allowInInput: true });

  // пока шторка открыта на телефоне, нижняя панель вкладок прячется
  useEffect(() => {
    if (!visible || wide) return;
    return holdSheet();
  }, [visible, wide]);

  useEffect(() => {
    if (visible) {
      setMounted(true);
      anim.setValue(0);
      dragY.setValue(0);
      Animated.spring(anim, { toValue: 1, useNativeDriver: ND, damping: 22, stiffness: 240, mass: 0.9 }).start();
    } else if (mounted) {
      Animated.timing(anim, { toValue: 0, duration: 220, easing: easeOut, useNativeDriver: ND }).start(({ finished }) => {
        if (finished) setMounted(false);
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_e, g) => dragY.setValue(Math.max(0, g.dy)),
      onPanResponderRelease: (_e, g) => {
        if (g.dy > 80 || g.vy > 0.8) {
          Animated.timing(dragY, { toValue: heightRef.current, duration: 170, easing: easeOut, useNativeDriver: ND }).start(() => closeRef.current());
        } else {
          Animated.spring(dragY, { toValue: 0, useNativeDriver: ND, damping: 22, stiffness: 280 }).start();
        }
      },
      onPanResponderTerminate: () => Animated.spring(dragY, { toValue: 0, useNativeDriver: ND, damping: 22, stiffness: 280 }).start(),
    })
  ).current;

  if (!mounted) return null;

  const sheetHeight = wide ? Math.min(680, height * 0.82) : Math.min(height * heightRatio, Math.max(220, height - lift - insets.top - 8));
  heightRef.current = sheetHeight;
  // На многих Android-телефонах окно рисуется под панелью навигации, а отступ снизу система не сообщает (0):
  // берём запас, как в игровом окне, чтобы нижние кнопки не прятались под системными.
  const bottomInset = Platform.OS === "android" ? (insets.bottom > 0 ? insets.bottom + 8 : 48) : insets.bottom;

  return (
    <View style={[StyleSheet.absoluteFill, wide && styles.center]} pointerEvents={visible ? "auto" : "none"}>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: c.overlay, opacity: Animated.multiply(anim, dragY.interpolate({ inputRange: [0, sheetHeight], outputRange: [1, 0.25], extrapolate: "clamp" })) }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Закрыть" />
      </Animated.View>
      <Animated.View
        style={[
          wide ? styles.dialog : styles.sheet,
          {
            height: compact && wide ? undefined : sheetHeight,
            maxHeight: sheetHeight,
            backgroundColor: c.surface,
            paddingBottom: wide ? 0 : lift > 0 ? 0 : bottomInset,
            ...(lift > 0 ? { bottom: lift } : null),
            boxShadow: "0 -10px 40px rgba(0,0,0,0.35)",
          },
          wide
            ? {
                opacity: anim,
                transform: [{ scale: anim.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1] }) }],
              }
            : { transform: [{ translateY: Animated.add(anim.interpolate({ inputRange: [0, 1], outputRange: [sheetHeight, 0] }), dragY) }] },
          style,
        ]}
      >
        {!wide && (
          <View {...pan.panHandlers} style={styles.grabZone} accessibilityLabel="Потяните вниз, чтобы закрыть">
            <View style={[styles.grabber, { backgroundColor: c.textMuted }]} />
          </View>
        )}
        {scroll ? (
          <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} bounces={false}>
            {last.current}
          </ScrollView>
        ) : (
          last.current
        )}
      </Animated.View>
    </View>
  );
};

const styles = StyleSheet.create({
  center: { alignItems: "center", justifyContent: "center" },
  sheet: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    overflow: "hidden",
  },
  dialog: { width: 460, maxWidth: "92%", borderRadius: 24, overflow: "hidden" },
  // зона для смахивания выше самой полоски: попасть пальцем легко; нижние 8 пикселей заходят на содержимое
  grabZone: { height: 28, marginBottom: -10, alignItems: "center", justifyContent: "center", zIndex: 2 },
  grabber: { width: 40, height: 5, borderRadius: 3, opacity: 0.5 },
  scroll: { flexGrow: 0, flexShrink: 1 },
  scrollContent: { flexGrow: 1, paddingBottom: 8 },
});
