import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { Attachment } from "../types";
import { useTheme } from "../theme/ThemeContext";
import { PressableScale } from "./PressableScale";
import { hapticTap } from "../lib/haptics";

interface Props {
  att: Attachment;
  isMine: boolean;
  onOpen?: (att: Attachment) => void;
}

/** «Смотрим вместе» в сообщении: нажали — открылось то же видео, и оно идёт в такт с остальными зрителями. */
export const WatchCard: React.FC<Props> = ({ att, isMine, onOpen }) => {
  const { c } = useTheme();
  const canOpen = !!onOpen && !!att.url && !!att.watch_id;
  return (
    <PressableScale
      onPress={() => {
        if (!canOpen) return;
        hapticTap();
        onOpen!(att);
      }}
      disabled={!canOpen}
      scaleTo={0.98}
      accessibilityLabel={`Смотрим вместе: ${att.name || "видео"}`}
      style={[styles.card, { backgroundColor: isMine ? "rgba(255,255,255,0.12)" : c.surfaceAlt }]}
    >
      <View style={styles.row}>
        <LinearGradient colors={["#8B5CF6", "#EC4899"]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.tile}>
          <Ionicons name="film" size={24} color="#fff" />
        </LinearGradient>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text maxFontSizeMultiplier={1.2} style={[styles.title, { color: isMine ? "#fff" : c.text }]} numberOfLines={1}>
            Смотрим вместе
          </Text>
          <Text maxFontSizeMultiplier={1.2} style={{ color: isMine ? "rgba(255,255,255,0.8)" : c.textSecondary, fontSize: 13, marginTop: 2 }} numberOfLines={2}>
            {att.name || "Видео"}
          </Text>
        </View>
      </View>
      {canOpen && (
        <View style={[styles.btn, { backgroundColor: isMine ? "rgba(255,255,255,0.2)" : c.accent }]}>
          <Ionicons name="people" size={16} color="#fff" style={{ marginRight: 6 }} />
          <Text maxFontSizeMultiplier={1.2} style={{ color: "#fff", fontWeight: "700", fontSize: 14 }}>
            {isMine ? "Открыть" : "Присоединиться"}
          </Text>
        </View>
      )}
    </PressableScale>
  );
};

const styles = StyleSheet.create({
  card: { borderRadius: 14, padding: 10, minWidth: 230, maxWidth: 280, marginBottom: 2 },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  tile: { width: 48, height: 48, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 15, fontWeight: "700" },
  btn: { marginTop: 10, height: 36, borderRadius: 10, alignItems: "center", justifyContent: "center", flexDirection: "row" },
});
