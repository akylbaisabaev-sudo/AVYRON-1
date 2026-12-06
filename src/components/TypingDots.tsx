import React, { useEffect, useRef } from "react";
import { Animated, StyleSheet, View } from "react-native";
import { ND } from "../lib/anim";
import { useLite } from "../context/SettingsContext";

export const TypingDots: React.FC<{ color: string; size?: number }> = ({ color, size = 5 }) => {
  const dots = useRef([0, 1, 2].map(() => new Animated.Value(0))).current;
  const lite = useLite();

  useEffect(() => {
    // «Уменьшить движение» / экономия ресурсов: точки стоят на месте
    if (lite) return;
    const anims = dots.map((d, i) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(i * 150),
          Animated.timing(d, { toValue: 1, duration: 300, useNativeDriver: ND }),
          Animated.timing(d, { toValue: 0, duration: 300, useNativeDriver: ND }),
          Animated.delay((2 - i) * 150 + 200),
        ])
      )
    );
    anims.forEach((a) => a.start());
    return () => anims.forEach((a) => a.stop());
  }, [dots, lite]);

  return (
    <View style={styles.row}>
      {dots.map((d, i) => (
        <Animated.View
          key={i}
          style={{
            width: size,
            height: size,
            borderRadius: size / 2,
            marginHorizontal: size * 0.3,
            backgroundColor: color,
            opacity: d.interpolate({ inputRange: [0, 1], outputRange: [0.35, 1] }),
            transform: [{ translateY: d.interpolate({ inputRange: [0, 1], outputRange: [0, -size * 0.8] }) }],
          }}
        />
      ))}
    </View>
  );
};

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", height: 12 },
});
