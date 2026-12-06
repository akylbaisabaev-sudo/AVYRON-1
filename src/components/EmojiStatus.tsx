import React, { useEffect, useRef, useState } from "react";
import { Animated, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { useTheme } from "../theme/ThemeContext";
import { activeEmojiStatus } from "../types";
import { ND, easeInOut } from "../lib/anim";
import { BottomSheet } from "./BottomSheet";
import { PressableScale } from "./PressableScale";
import { useLite } from "../context/SettingsContext";

/** Эмодзи рядом с именем: мягко «дышит» и покачивается. */
export const EmojiStatusIcon: React.FC<{ emoji: string; size?: number; animated?: boolean }> = ({ emoji, size = 15, animated = true }) => {
  const t = useRef(new Animated.Value(0)).current;
  const lite = useLite();
  animated = animated && !lite;
  useEffect(() => {
    if (!animated) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(t, { toValue: 1, duration: 1300, easing: easeInOut, useNativeDriver: ND }),
        Animated.timing(t, { toValue: 0, duration: 1300, easing: easeInOut, useNativeDriver: ND }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [animated, t]);
  return (
    <Animated.View
      style={[
        { marginLeft: 4 },
        animated && {
          transform: [
            { scale: t.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1.12] }) },
            { rotate: t.interpolate({ inputRange: [0, 1], outputRange: ["-7deg", "7deg"] }) },
          ],
        },
      ]}
    >
      <Text style={{ fontSize: size, lineHeight: size + 3 }}>{emoji}</Text>
    </Animated.View>
  );
};

const CHOICES = [
  "⭐", "🔥", "🚀", "💎", "👑", "🎮", "🎧", "🎵",
  "📚", "💻", "☕", "🌙", "🌈", "❤️", "🎯", "🏆",
  "🎨", "✈️", "🌴", "🍕", "🧠", "⚡", "🛠️", "🎬",
  "😎", "🤖", "👻", "🦄", "🐱", "🍀", "🌟", "💜",
];

const DURATIONS: { label: string; days: number }[] = [
  { label: "День", days: 1 },
  { label: "Неделя", days: 7 },
  { label: "Месяц", days: 30 },
  { label: "Без срока", days: 0 },
];

/** Окно выбора эмодзи-статуса (только для Premium). */
export const EmojiStatusSheet: React.FC<{ visible: boolean; onClose: () => void }> = ({ visible, onClose }) => {
  const { c } = useTheme();
  const { user, updateProfile } = useAuth();
  const { showToast } = useToast();
  const current = activeEmojiStatus(user);
  const [picked, setPicked] = useState<string | null>(current);
  const [days, setDays] = useState(7);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (visible) setPicked(activeEmojiStatus(user));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const save = async (emoji: string | null) => {
    setBusy(true);
    try {
      await updateProfile({
        emoji_status: emoji,
        emoji_status_until: emoji && days > 0 ? new Date(Date.now() + days * 86400000).toISOString() : null,
      });
      showToast(emoji ? "Эмодзи-статус установлен" : "Эмодзи-статус убран", emoji ? "happy" : "close-circle");
      onClose();
    } catch (err: any) {
      showToast(err?.message || "Не удалось сохранить", "alert-circle");
    } finally {
      setBusy(false);
    }
  };

  return (
    <BottomSheet visible={visible} onClose={onClose} heightRatio={0.74} scroll>
      <View style={styles.body}>
        <Text style={{ color: c.text, fontSize: 19, fontWeight: "800" }}>Эмодзи-статус</Text>
        <Text style={{ color: c.textSecondary, fontSize: 13.5, marginTop: 4, lineHeight: 19 }}>
          Анимированный эмодзи рядом с вашим именем — его увидят все собеседники.
        </Text>

        <View style={styles.grid}>
          {CHOICES.map((e) => {
            const on = picked === e;
            return (
              <PressableScale
                key={e}
                onPress={() => setPicked(e)}
                scaleTo={0.9}
                style={[styles.cell, { backgroundColor: on ? c.accentSoft : c.surfaceAlt, borderColor: on ? c.accent : "transparent" }]}
              >
                <Text style={{ fontSize: 26 }}>{e}</Text>
              </PressableScale>
            );
          })}
        </View>

        <Text style={[styles.label, { color: c.textSecondary }]}>Показывать</Text>
        <View style={styles.durRow}>
          {DURATIONS.map((d) => {
            const on = days === d.days;
            return (
              <PressableScale
                key={d.label}
                onPress={() => setDays(d.days)}
                scaleTo={0.96}
                style={[styles.dur, { backgroundColor: on ? c.accent : c.surfaceAlt }]}
              >
                <Text style={{ color: on ? "#fff" : c.text, fontWeight: "700", fontSize: 13.5 }}>{d.label}</Text>
              </PressableScale>
            );
          })}
        </View>

        <PressableScale
          onPress={() => picked && !busy && save(picked)}
          scaleTo={0.97}
          style={[styles.save, { backgroundColor: picked ? c.accent : c.surfaceAlt, opacity: busy ? 0.6 : 1 }]}
        >
          <Ionicons name="checkmark" size={20} color={picked ? "#fff" : c.textMuted} />
          <Text style={{ color: picked ? "#fff" : c.textMuted, fontWeight: "800", fontSize: 16, marginLeft: 8 }}>Установить</Text>
        </PressableScale>

        {!!current && (
          <PressableScale onPress={() => !busy && save(null)} scaleTo={0.97} style={styles.remove}>
            <Text style={{ color: "#EF4444", fontWeight: "700", fontSize: 15 }}>Убрать статус</Text>
          </PressableScale>
        )}
      </View>
    </BottomSheet>
  );
};

const styles = StyleSheet.create({
  body: { paddingHorizontal: 20, paddingTop: 18, paddingBottom: 20 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 16 },
  cell: { width: 46, height: 46, borderRadius: 14, alignItems: "center", justifyContent: "center", borderWidth: 1.5 },
  label: { fontSize: 13, fontWeight: "700", textTransform: "uppercase", letterSpacing: 0.6, marginTop: 18, marginBottom: 8 },
  durRow: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
  dur: { paddingHorizontal: 14, height: 38, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  save: { flexDirection: "row", alignItems: "center", justifyContent: "center", height: 50, borderRadius: 16, marginTop: 20 },
  remove: { alignItems: "center", paddingVertical: 14 },
});
