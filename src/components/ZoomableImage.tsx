import React, { useEffect, useMemo, useRef } from "react";
import { Animated, Image, LayoutChangeEvent, PanResponder, StyleSheet, View } from "react-native";

const MAX_SCALE = 5;
const DOUBLE_TAP_MS = 280;
const DOUBLE_TAP_SCALE = 2.5;
const SWIPE_PX = 60;
/** палец сдвинулся меньше этого — считаем касанием, а не движением */
const TAP_SLOP = 8;

interface Props {
  uri: string;
  onLoad?: () => void;
  onError?: () => void;
  /** Фото не приближено, и его смахнули: 1 — влево (следующее), -1 — вправо (предыдущее). */
  onSwipe?: (dir: 1 | -1) => void;
  /** Одиночное касание (двойное приближает, поэтому одиночное ждёт чуть-чуть). */
  onTap?: () => void;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * Фото на весь экран для телефона: щипок приближает, двойное касание приближает и возвращает,
 * в приближении фото двигают пальцем, а не приближенное — смахивают к соседнему.
 */
export const ZoomableImage: React.FC<Props> = ({ uri, onLoad, onError, onSwipe, onTap }) => {
  const scale = useRef(new Animated.Value(1)).current;
  const tx = useRef(new Animated.Value(0)).current;
  const ty = useRef(new Animated.Value(0)).current;
  const box = useRef({ w: 0, h: 0 });
  /** где фото сейчас */
  const pos = useRef({ s: 1, x: 0, y: 0 });
  const live = useRef({ onSwipe, onTap });
  live.current = { onSwipe, onTap };
  const tapTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTap = useRef(0);

  const set = (s: number, x: number, y: number) => {
    pos.current = { s, x, y };
    scale.setValue(s);
    tx.setValue(x);
    ty.setValue(y);
  };

  /** Не даём утащить фото за край рамки. */
  const limit = (s: number, x: number, y: number) => {
    const mx = Math.max(0, (box.current.w * s - box.current.w) / 2);
    const my = Math.max(0, (box.current.h * s - box.current.h) / 2);
    return { x: clamp(x, -mx, mx), y: clamp(y, -my, my) };
  };

  const glide = (s: number, x: number, y: number) => {
    pos.current = { s, x, y };
    Animated.parallel(
      [scale, tx, ty].map((v, i) => Animated.timing(v, { toValue: [s, x, y][i], duration: 200, useNativeDriver: false }))
    ).start();
  };

  const pan = useMemo(() => {
    let pinch = { dist: 0, s: 1 };
    let last: { x: number; y: number } | null = null;
    let origin = { x: 0, y: 0 };
    let moved = false;
    let pinched = false;
    let swipe = 0;

    const finish = (cancelled: boolean) => {
      last = null;
      pinch.dist = 0;
      const { s } = pos.current;
      if (pinched) {
        if (s < 1.05) glide(1, 0, 0);
        return;
      }
      if (!moved && !cancelled) {
        const now = Date.now();
        if (now - lastTap.current < DOUBLE_TAP_MS) {
          lastTap.current = 0;
          if (tapTimer.current) clearTimeout(tapTimer.current);
          if (s > 1.05) glide(1, 0, 0);
          else glide(DOUBLE_TAP_SCALE, 0, 0);
        } else {
          lastTap.current = now;
          tapTimer.current = setTimeout(() => live.current.onTap?.(), DOUBLE_TAP_MS);
        }
        return;
      }
      if (s <= 1.05) {
        const dir = swipe < -SWIPE_PX ? 1 : swipe > SWIPE_PX ? -1 : 0;
        glide(1, 0, 0);
        if (dir && !cancelled) live.current.onSwipe?.(dir);
      }
    };

    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => {
        const t = e.nativeEvent.touches[0];
        origin = { x: t?.pageX ?? 0, y: t?.pageY ?? 0 };
        last = null;
        moved = false;
        pinched = false;
        swipe = 0;
        pinch = { dist: 0, s: pos.current.s };
      },
      onPanResponderMove: (e) => {
        const t = e.nativeEvent.touches;
        if (t.length >= 2) {
          const d = Math.hypot(t[0].pageX - t[1].pageX, t[0].pageY - t[1].pageY);
          if (!pinch.dist) pinch = { dist: d, s: pos.current.s };
          const s = clamp((pinch.s * d) / pinch.dist, 1, MAX_SCALE);
          const p = limit(s, pos.current.x, pos.current.y);
          set(s, p.x, p.y);
          pinched = true;
          moved = true;
          last = null;
          return;
        }
        pinch.dist = 0;
        const p = t[0];
        if (!p) return;
        if (Math.abs(p.pageX - origin.x) > TAP_SLOP || Math.abs(p.pageY - origin.y) > TAP_SLOP) moved = true;
        if (last && !pinched) {
          const dx = p.pageX - last.x;
          const dy = p.pageY - last.y;
          if (pos.current.s > 1.05) {
            const n = limit(pos.current.s, pos.current.x + dx, pos.current.y + dy);
            set(pos.current.s, n.x, n.y);
          } else {
            // фото не приближено: оно слегка следует за пальцем, а решение — смахнули или нет — принимаем при отпускании
            swipe += dx;
            tx.setValue(swipe * 0.6);
          }
        }
        last = { x: p.pageX, y: p.pageY };
      },
      onPanResponderRelease: () => finish(false),
      onPanResponderTerminate: () => finish(true),
    });
  }, [scale, tx, ty]);

  useEffect(
    () => () => {
      if (tapTimer.current) clearTimeout(tapTimer.current);
    },
    []
  );

  const onLayout = (e: LayoutChangeEvent) => {
    box.current = { w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height };
  };

  return (
    <View style={StyleSheet.absoluteFill} onLayout={onLayout} {...pan.panHandlers}>
      <Animated.View style={[StyleSheet.absoluteFill, { transform: [{ translateX: tx }, { translateY: ty }, { scale }] }]}>
        <Image source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="contain" onLoad={onLoad} onError={onError} />
      </Animated.View>
    </View>
  );
};
