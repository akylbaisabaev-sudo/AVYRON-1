import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { ArcRing } from "./ArcRing";

interface Props {
  /** 0…1 */
  progress: number;
  size?: number;
  /** если задан — в центре крестик «отменить» */
  onCancel?: () => void;
  /** подпись для скринридера */
  label?: string;
}

/**
 * Круглый индикатор загрузки на тёмной подложке: дуга заполняется по мере отправки, в центре «✕».
 * Дугу рисует ArcRing: в браузере CSS (conic-gradient), на телефоне SVG.
 */
export const UploadRing: React.FC<Props> = ({ progress, size = 46, onCancel, label }) => {
  const p = Math.max(0.02, Math.min(1, progress || 0));
  const inner = (
    <View style={[styles.wrap, { width: size, height: size, borderRadius: size / 2 }]}>
      <ArcRing size={size} progress={p} thickness={3} color="#fff" track="rgba(255,255,255,0.22)" />
      {onCancel ? (
        <Ionicons name="close" size={Math.round(size * 0.42)} color="#fff" />
      ) : (
        <Text style={{ color: "#fff", fontSize: Math.round(size * 0.27), fontWeight: "700" }}>{Math.round(p * 100)}%</Text>
      )}
    </View>
  );
  if (!onCancel) return inner;
  return (
    <Pressable onPress={onCancel} hitSlop={6} accessibilityLabel={label || "Отменить отправку"} style={({ hovered }: any) => [hovered && { opacity: 0.85 }]}>
      {inner}
    </Pressable>
  );
};

const styles = StyleSheet.create({
  wrap: { backgroundColor: "rgba(10,10,18,0.62)", alignItems: "center", justifyContent: "center" },
});
