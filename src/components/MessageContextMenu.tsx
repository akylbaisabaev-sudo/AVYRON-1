import React, { useEffect, useRef, useState } from "react";
import { Animated, LayoutChangeEvent, Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Message } from "../types";
import { useTheme } from "../theme/ThemeContext";
import { useLite } from "../context/SettingsContext";
import { ND, easeOut } from "../lib/anim";
import { motion, radius as rd } from "../theme/tokens";
import { stickerPreview } from "../lib/stickers";
import { attachmentLabel } from "../context/ChatContext";
import { IconName } from "./IconButton";

export const QUICK_REACTIONS = ["❤️", "👍", "😂", "🔥", "😮", "😢", "🎉"];

export interface MenuAction {
  key: string;
  icon: IconName;
  label: string;
  onPress: () => void;
  danger?: boolean;
  /** действия с разным номером группы разделяются линией */
  group?: number;
}

interface Props {
  message: Message | null;
  isMine: boolean;
  /** место клика мышью (координаты окна). Без него — центрированное меню для касания */
  anchor: { x: number; y: number } | null;
  actions: MenuAction[];
  /** какие реакции я уже поставил на это сообщение */
  myReactions: string[];
  /** реакции доступны не везде (например, нельзя на отправляемом сообщении) */
  canReact: boolean;
  onReact: (emoji: string) => void;
  onClose: () => void;
}

const MENU_W = 236;
const EDGE = 8;

/**
 * Контекстное меню сообщения. ПКМ на вебе — рядом с курсором (не выходит за края, переворачивается,
 * закрывается Esc, щелчком снаружи и прокруткой); касание на телефоне — по центру с превью.
 */
export const MessageContextMenu: React.FC<Props> = ({ message, isMine, anchor, actions, myReactions, canReact, onReact, onClose }) => {
  const { c } = useTheme();
  const lite = useLite();
  const { height: winH } = useWindowDimensions();
  const [shown, setShown] = useState<{ message: Message; anchor: typeof anchor; actions: MenuAction[] } | null>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [origin, setOrigin] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [focusIdx, setFocusIdx] = useState(-1);
  const focusRef = useRef(-1);
  focusRef.current = focusIdx;
  const a = useRef(new Animated.Value(0)).current;
  const rootRef = useRef<View>(null);
  const visible = !!message;

  // открытие / закрытие с анимацией
  useEffect(() => {
    if (message) {
      setShown({ message, anchor, actions });
      setSize(null);
      setFocusIdx(-1);
      a.setValue(0);
    } else if (shown) {
      Animated.timing(a, { toValue: 0, duration: motion.fast, easing: easeOut, useNativeDriver: ND }).start(({ finished }) => {
        if (finished) setShown(null);
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [message]);

  // положение окна чата относительно страницы — чтобы поставить меню точно у курсора
  const measure = () => {
    const node: any = rootRef.current;
    if (node?.measureInWindow) node.measureInWindow((x: number, y: number, w: number, h: number) => setOrigin({ x, y, w, h }));
  };
  useEffect(() => {
    if (visible && anchor) measure();
  }, [visible, anchor]);

  // анимация появления — когда известен размер (иначе меню «прыгнет»)
  const ready = !!shown && (shown.anchor ? !!size && !!origin : true);
  useEffect(() => {
    if (visible && ready) Animated.timing(a, { toValue: 1, duration: motion.menu, easing: easeOut, useNativeDriver: ND }).start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, ready]);

  // клавиатура и прокрутка (веб)
  useEffect(() => {
    if (!visible || Platform.OS !== "web" || typeof document === "undefined") return;
    const list = shown?.actions || [];
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setFocusIdx((i) => (i + 1) % Math.max(1, list.length));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setFocusIdx((i) => (i <= 0 ? list.length - 1 : i - 1));
      } else if (e.key === "Enter") {
        const act = list[focusRef.current];
        if (act) {
          e.preventDefault();
          act.onPress();
        }
      }
    };
    const close = () => onClose();
    document.addEventListener("keydown", onKey);
    if (anchor) {
      window.addEventListener("wheel", close, { passive: true });
      window.addEventListener("resize", close);
    }
    return () => {
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("wheel", close);
      window.removeEventListener("resize", close);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, anchor, shown]);

  if (!shown) return null;
  const m = shown.message;
  const list = shown.actions;
  const popup = !!shown.anchor;

  const onMenuLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    if (!size || Math.abs(size.w - width) > 1 || Math.abs(size.h - height) > 1) setSize({ w: width, h: height });
  };

  // координаты меню внутри окна чата
  let left = 0;
  let top = 0;
  let flipped = false;
  if (popup && size && origin && shown.anchor) {
    const ax = shown.anchor.x - origin.x;
    const ay = shown.anchor.y - origin.y;
    left = Math.min(Math.max(EDGE, ax), Math.max(EDGE, origin.w - size.w - EDGE));
    if (ay + size.h + EDGE > origin.h) {
      flipped = true;
      top = Math.max(EDGE, ay - size.h);
    } else top = ay;
    top = Math.min(top, Math.max(EDGE, origin.h - size.h - EDGE));
  }

  const surface = lite
    ? { backgroundColor: c.elevated }
    : ({
        backgroundColor: c.isDark ? "rgba(22,20,44,0.8)" : "rgba(255,255,255,0.86)",
        backdropFilter: "blur(20px) saturate(170%)",
        WebkitBackdropFilter: "blur(20px) saturate(170%)",
      } as object);

  const reactionStrip = canReact && (
    <View style={[styles.reactions, popup ? styles.reactionsPopup : [styles.reactionsTouch, { backgroundColor: c.elevated }]]}>
      {QUICK_REACTIONS.map((e) => {
        const mine = myReactions.includes(e);
        return (
          <Pressable
            key={e}
            onPress={() => onReact(e)}
            accessibilityLabel={`Реакция ${e}`}
            style={({ pressed, hovered }: any) => [styles.reactionBtn, (mine || hovered) && { backgroundColor: mine ? c.accentSoft : c.hover }, pressed && { transform: [{ scale: 1.15 }] }]}
          >
            <Text style={popup ? styles.reactionPopup : styles.reaction}>{e}</Text>
          </Pressable>
        );
      })}
    </View>
  );

  // Длинный список пунктов не должен вылезать за экран: выше этой границы он прокручивается
  const listMax = popup ? (origin ? Math.max(160, origin.h - EDGE * 2 - (canReact ? 46 : 0)) : undefined) : Math.max(160, winH - 40 - 56 - 108 - 12 - 90);

  const items = (
    <View style={[popup ? styles.menuPopup : styles.menuTouch, { borderColor: c.glassBorder }, surface]} onLayout={popup ? onMenuLayout : undefined}>
      {popup && reactionStrip}
      {popup && canReact && <View style={[styles.sep, { backgroundColor: c.border }]} />}
      <ScrollView style={{ maxHeight: listMax }} contentContainerStyle={{ paddingVertical: 4 }} showsVerticalScrollIndicator={false} bounces={false}>
        {list.map((act, i) => (
          <React.Fragment key={act.key}>
            {i > 0 && (act.group ?? 0) !== (list[i - 1].group ?? 0) && <View style={[styles.sep, { backgroundColor: c.border, marginVertical: 4 }]} />}
            <Pressable
              onPress={act.onPress}
              accessibilityRole="menuitem"
              accessibilityLabel={act.label}
              onHoverIn={() => setFocusIdx(i)}
              style={({ pressed }: any) => [styles.action, (pressed || focusIdx === i) && { backgroundColor: act.danger ? "rgba(239,68,68,0.14)" : c.pressed }]}
            >
              <Ionicons name={act.icon} size={19} color={act.danger ? c.danger : c.textSecondary} />
              <Text style={[styles.actionText, { color: act.danger ? c.danger : c.text }]} numberOfLines={1}>
                {act.label}
              </Text>
            </Pressable>
          </React.Fragment>
        ))}
      </ScrollView>
    </View>
  );

  return (
    <View ref={rootRef} style={StyleSheet.absoluteFill} pointerEvents={visible ? "auto" : "none"} collapsable={false} onLayout={popup ? measure : undefined}>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: popup ? "transparent" : c.overlay, opacity: popup ? 1 : a }]}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessibilityLabel="Закрыть меню"
          {...(Platform.OS === "web" ? ({ onContextMenu: (e: any) => { e.preventDefault?.(); onClose(); } } as any) : null)}
        />
      </Animated.View>

      {popup ? (
        <Animated.View
          pointerEvents="box-none"
          style={[
            styles.popupWrap,
            {
              left,
              top,
              opacity: ready && size ? a : 0,
              transform: [{ scale: a.interpolate({ inputRange: [0, 1], outputRange: [0.97, 1] }) }],
            },
            ({ transformOrigin: flipped ? "left bottom" : "left top" } as object),
          ]}
        >
          {items}
        </Animated.View>
      ) : (
        <View style={styles.center} pointerEvents="box-none">
          <Animated.View style={{ opacity: a, transform: [{ scale: a.interpolate({ inputRange: [0, 1], outputRange: [0.97, 1] }) }], alignItems: "center" }}>
            {reactionStrip}
            <View style={[styles.preview, { backgroundColor: isMine ? c.accent : c.bubbleIn }]}>
              <Text style={{ color: isMine ? "#fff" : c.text, fontSize: 15 }} numberOfLines={4}>
                {stickerPreview(m.content) || attachmentLabel(m.attachments) || "Сообщение"}
              </Text>
            </View>
            {items}
          </Animated.View>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  center: { position: "absolute", left: 0, top: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center", padding: 20 },
  popupWrap: { position: "absolute", width: MENU_W },
  menuPopup: { width: MENU_W, borderRadius: rd.chip, borderWidth: 1, overflow: "hidden", boxShadow: "0 12px 40px rgba(0,0,0,0.45), 0 2px 8px rgba(0,0,0,0.25)" } as object,
  menuTouch: { marginTop: 12, width: 260, borderRadius: rd.card, borderWidth: 1, overflow: "hidden", boxShadow: "0 8px 30px rgba(0,0,0,0.3)" } as object,
  reactions: { flexDirection: "row", justifyContent: "space-between" },
  reactionsPopup: { paddingHorizontal: 6, paddingVertical: 6 },
  reactionsTouch: { borderRadius: 28, paddingHorizontal: 6, paddingVertical: 4, boxShadow: "0 8px 30px rgba(0,0,0,0.3)" } as object,
  reactionBtn: { width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center" },
  reaction: { fontSize: 24 },
  reactionPopup: { fontSize: 19 },
  sep: { height: StyleSheet.hairlineWidth },
  action: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, height: 40 },
  actionText: { fontSize: 14.5, fontWeight: "500", flex: 1 },
  preview: { marginTop: 12, maxWidth: 320, borderRadius: rd.bubble, paddingHorizontal: 14, paddingVertical: 10 },
});
