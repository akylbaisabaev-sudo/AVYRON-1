import React, { useEffect, useRef } from "react";
import { Animated, Image, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Wallpaper } from "../components/Wallpaper";
import { useTheme } from "../theme/ThemeContext";
import { FONT_DISPLAY, ND, easeOut } from "../lib/anim";

/** Right pane placeholder for the wide (desktop / tablet) layout. */
export const EmptyChatPane: React.FC = () => {
  const { c } = useTheme();
  const a = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(a, { toValue: 1, duration: 600, easing: easeOut, useNativeDriver: ND }).start();
  }, [a]);
  return (
    <View style={styles.root}>
      <Wallpaper chatId={null} />
      <Animated.View
        style={[
          styles.card,
          { backgroundColor: c.pill, borderWidth: 1, borderColor: c.glassBorder, opacity: a, transform: [{ translateY: a.interpolate({ inputRange: [0, 1], outputRange: [20, 0] }) }] },
        ]}
      >
        <Image source={require("../../assets/logo-small.png")} style={styles.logo} />
        <Text style={[styles.title, { color: c.text }]}>AVYRON для Web</Text>
        <Text style={[styles.text, { color: c.textSecondary }]}>
          Выберите чат слева, чтобы начать общение.{"\n"}Enter — отправить, Shift + Enter — новая строка.
        </Text>
        <View style={styles.secure}>
          <Ionicons name="lock-closed" size={13} color={c.textMuted} />
          <Text style={{ color: c.textMuted, fontSize: 12.5, marginLeft: 6 }}>Данные идут по защищённому соединению</Text>
        </View>
      </Animated.View>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, alignItems: "center", justifyContent: "center" },
  card: { alignItems: "center", padding: 32, borderRadius: 28, maxWidth: 420 },
  logo: { width: 96, height: 96, borderRadius: 24 },
  title: { fontSize: 20, fontFamily: FONT_DISPLAY, fontWeight: "700", marginTop: 18 },
  text: { fontSize: 14.5, textAlign: "center", lineHeight: 21, marginTop: 8 },
  secure: { flexDirection: "row", alignItems: "center", marginTop: 20 },
});
