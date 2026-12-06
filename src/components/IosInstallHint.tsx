import React, { useEffect, useState } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "../theme/ThemeContext";
import { iosNeedsInstall } from "../lib/push";

const KEY = "nova.iosInstallHint.v1";

/**
 * Подсказка для айфона: пока AVYRON открыта во вкладке Safari, приложением она не является.
 * Показываем один раз, как добавить её на домашний экран. На телефоне с приложением и на компьютере не видна.
 */
export const IosInstallHint: React.FC = () => {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const [show, setShow] = useState(false);

  useEffect(() => {
    if (Platform.OS !== "web") return;
    try {
      if (iosNeedsInstall() && !(globalThis as any).localStorage?.getItem(KEY)) setShow(true);
    } catch {}
  }, []);

  if (!show) return null;

  const close = () => {
    setShow(false);
    try {
      (globalThis as any).localStorage?.setItem(KEY, "1");
    } catch {}
  };

  return (
    <View pointerEvents="box-none" style={[styles.wrap, { paddingBottom: Math.max(insets.bottom, 12) }]}>
      <View style={[styles.card, { backgroundColor: c.elevated, borderColor: c.border }]}>
        <View style={[styles.icon, { backgroundColor: c.accentSoft }]}>
          <Ionicons name="share-outline" size={22} color={c.accent} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[styles.title, { color: c.text }]}>Поставьте AVYRON на айфон</Text>
          <Text style={[styles.text, { color: c.textSecondary }]}>
            Нажмите «Поделиться» (квадрат со стрелкой внизу Safari) → «На экран Домой». Так AVYRON откроется как обычное приложение и сможет присылать уведомления.
          </Text>
        </View>
        <Pressable onPress={close} hitSlop={12} accessibilityLabel="Закрыть подсказку" style={styles.close}>
          <Ionicons name="close" size={20} color={c.textMuted} />
        </Pressable>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: { position: "absolute", left: 0, right: 0, bottom: 0, paddingHorizontal: 12, alignItems: "center", zIndex: 50 },
  card: { flexDirection: "row", alignItems: "flex-start", gap: 12, padding: 14, borderRadius: 18, borderWidth: StyleSheet.hairlineWidth, maxWidth: 460, width: "100%" },
  icon: { width: 40, height: 40, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 15, fontWeight: "700" },
  text: { fontSize: 13, lineHeight: 18, marginTop: 3 },
  close: { padding: 2 },
});
