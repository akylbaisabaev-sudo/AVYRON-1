import React from "react";
import { ActivityIndicator, StyleProp, StyleSheet, Text, ViewStyle } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { PressableScale } from "./PressableScale";
import { IconName } from "./IconButton";

interface Props {
  title: string;
  onPress?: () => void;
  loading?: boolean;
  disabled?: boolean;
  icon?: IconName;
  style?: StyleProp<ViewStyle>;
  colors?: readonly [string, string, ...string[]];
}

export const GradientButton: React.FC<Props> = ({ title, onPress, loading, disabled, icon, style, colors = ["#7C5CFF", "#4F8CFF"] }) => (
  <PressableScale onPress={onPress} disabled={loading || disabled} scaleTo={0.97} style={[styles.wrap, style, disabled && { opacity: 0.5 }]} accessibilityRole="button">
    <LinearGradient colors={colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.grad}>
      {loading ? (
        <ActivityIndicator color="#fff" />
      ) : (
        <>
          {icon && <Ionicons name={icon} size={19} color="#fff" style={{ marginRight: 8 }} />}
          <Text style={styles.text}>{title}</Text>
        </>
      )}
    </LinearGradient>
  </PressableScale>
);

const styles = StyleSheet.create({
  wrap: { borderRadius: 16, overflow: "hidden", boxShadow: "0 8px 22px rgba(124,92,255,0.35)" },
  grad: { height: 52, flexDirection: "row", alignItems: "center", justifyContent: "center", paddingHorizontal: 20 },
  text: { color: "#fff", fontSize: 16, fontWeight: "700", letterSpacing: 0.2 },
});
