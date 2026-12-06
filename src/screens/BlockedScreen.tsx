import React, { useEffect, useRef } from "react";
import { Animated, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuth } from "../context/AuthContext";
import { PressableScale } from "../components/PressableScale";
import { useTheme } from "../theme/ThemeContext";
import { formatBanUntil, formatDayLabel, formatClock } from "../lib/format";
import { ND, easeOut } from "../lib/anim";

/** Экран для тех, кому владелец закрыл доступ. */
export const BlockedScreen: React.FC = () => {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const { ban, signOut, recheckBan } = useAuth();
  const a = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.timing(a, { toValue: 1, duration: 500, easing: easeOut, useNativeDriver: ND }).start();
  }, [a]);

  const forever = !ban?.until;

  return (
    <View style={[styles.root, { backgroundColor: c.bg, paddingTop: insets.top, paddingBottom: insets.bottom }]}>
      <Animated.View
        style={[
          styles.card,
          {
            backgroundColor: c.surface,
            opacity: a,
            transform: [{ translateY: a.interpolate({ inputRange: [0, 1], outputRange: [24, 0] }) }],
          },
        ]}
      >
        <LinearGradient colors={["#EF4444", "#B91C1C"]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.icon}>
          <Ionicons name="hand-left" size={34} color="#fff" />
        </LinearGradient>

        <Text style={[styles.title, { color: c.text }]}>Доступ закрыт</Text>

        <Text style={[styles.reason, { color: c.textSecondary }]}>
          {ban?.reason || "Нарушение правил"}
        </Text>

        <View style={[styles.term, { backgroundColor: c.surfaceAlt }]}>
          <Ionicons name={forever ? "lock-closed" : "time-outline"} size={18} color={forever ? c.danger : c.warning} />
          <Text style={[styles.termText, { color: c.text }]}>
            {forever
              ? "Блокировка без срока"
              : `Снимется ${formatDayLabel(ban?.until || undefined)} в ${formatClock(ban?.until || undefined)} · ${formatBanUntil(ban?.until)}`}
          </Text>
        </View>

        <Text style={[styles.hint, { color: c.textMuted }]}>
          Писать, звонить и создавать чаты сейчас нельзя. Если считаете, что это ошибка, напишите владельцу приложения.
        </Text>

        <View style={styles.actions}>
          {!forever && (
            <PressableScale onPress={recheckBan} scaleTo={0.97} style={[styles.btn, { backgroundColor: c.accentSoft }]}>
              <Ionicons name="refresh" size={18} color={c.accent} />
              <Text style={{ color: c.accent, fontWeight: "700", fontSize: 15 }}>Проверить снова</Text>
            </PressableScale>
          )}
          <PressableScale onPress={signOut} scaleTo={0.97} style={[styles.btn, { backgroundColor: c.surfaceAlt }]}>
            <Ionicons name="log-out-outline" size={18} color={c.textSecondary} />
            <Text style={{ color: c.textSecondary, fontWeight: "600", fontSize: 15 }}>Выйти</Text>
          </PressableScale>
        </View>
      </Animated.View>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, alignItems: "center", justifyContent: "center", padding: 20 },
  card: { width: "100%", maxWidth: 420, borderRadius: 26, padding: 26, alignItems: "center" },
  icon: { width: 72, height: 72, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 24, fontWeight: "800", marginTop: 18 },
  reason: { fontSize: 16, textAlign: "center", marginTop: 8, lineHeight: 22 },
  term: { flexDirection: "row", alignItems: "center", gap: 10, borderRadius: 14, padding: 14, marginTop: 20, width: "100%" },
  termText: { fontSize: 14, flex: 1, lineHeight: 19 },
  hint: { fontSize: 13.5, textAlign: "center", marginTop: 18, lineHeight: 19 },
  actions: { width: "100%", gap: 10, marginTop: 22 },
  btn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, height: 50, borderRadius: 14 },
});
