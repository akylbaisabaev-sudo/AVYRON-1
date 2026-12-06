import React, { useEffect, useRef, useState } from "react";
import { Animated, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "../theme/ThemeContext";
import { ConnectionState } from "../context/ChatContext";
import { ND, easeOut } from "../lib/anim";
import { useLite } from "../context/SettingsContext";

/**
 * Тонкая полоска состояния связи под шапкой.
 * «В сети» не показываем вовсе; при обрыве — «Нет соединения», при
 * восстановлении — короткое «Подключение…», затем полоска уезжает.
 */
export const ConnectionBanner: React.FC<{ state: ConnectionState }> = ({ state }) => {
  const { c } = useTheme();
  const show = state !== "online";
  const [mounted, setMounted] = useState(show);
  const h = useRef(new Animated.Value(show ? 1 : 0)).current;
  const spin = useRef(new Animated.Value(0)).current;
  const lite = useLite();

  useEffect(() => {
    if (show) setMounted(true);
    Animated.timing(h, { toValue: show ? 1 : 0, duration: 240, easing: easeOut, useNativeDriver: false }).start(({ finished }) => {
      if (finished && !show) setMounted(false);
    });
  }, [show, h]);

  useEffect(() => {
    if (state !== "connecting" || lite) return;
    const loop = Animated.loop(Animated.timing(spin, { toValue: 1, duration: 900, useNativeDriver: ND }));
    spin.setValue(0);
    loop.start();
    return () => loop.stop();
  }, [state, spin, lite]);

  if (!mounted) return null;

  const offline = state === "offline";
  const bg = offline ? c.danger : c.warning;
  const label = offline ? "Нет соединения" : "Подключение…";
  const icon = offline ? "cloud-offline" : "sync";

  return (
    <Animated.View
      style={{
        height: h.interpolate({ inputRange: [0, 1], outputRange: [0, 30] }),
        opacity: h,
        overflow: "hidden",
      }}
    >
      <View style={[styles.bar, { backgroundColor: bg }]}>
        <Animated.View
          style={
            state === "connecting"
              ? { transform: [{ rotate: spin.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "360deg"] }) }] }
              : undefined
          }
        >
          <Ionicons name={icon} size={13} color="#fff" />
        </Animated.View>
        <Text style={styles.text}>{label}</Text>
      </View>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  bar: { height: 30, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
  text: { color: "#fff", fontSize: 12.5, fontWeight: "600" },
});
