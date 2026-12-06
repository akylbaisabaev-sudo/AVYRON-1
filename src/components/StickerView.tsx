import React, { useEffect, useRef } from "react";
import { Animated, Easing, Image, StyleSheet, Text, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { ND } from "../lib/anim";
import { StickerPack } from "../lib/stickers";
import { useLite } from "../context/SettingsContext";

interface Props {
  pack: StickerPack;
  glyph: string;
  /** номер стикера в наборе; нужен наборам с картинками */
  index?: number;
  size: number;
  /** в чате: Premium-стикеры мягко «парят» */
  animated?: boolean;
}

export const StickerView: React.FC<Props> = ({ pack, glyph, index, size, animated }) => {
  const float = useRef(new Animated.Value(0)).current;
  const fancy = !!pack.colors;
  const lite = useLite();
  animated = animated && !lite;

  useEffect(() => {
    if (!animated || !fancy) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(float, { toValue: 1, duration: 1500, easing: Easing.inOut(Easing.sin), useNativeDriver: ND }),
        Animated.timing(float, { toValue: 0, duration: 1500, easing: Easing.inOut(Easing.sin), useNativeDriver: ND }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [animated, fancy, float]);

  const picture = pack.images && index != null ? pack.images[index] : undefined;
  if (picture) {
    return <Image source={picture} accessibilityLabel={`Стикер ${glyph}`} resizeMode="contain" style={{ width: size, height: size }} />;
  }

  const glyphEl = (
    <Animated.Text
      allowFontScaling={false}
      style={[
        styles.glyph,
        { fontSize: size * (fancy ? 0.56 : 0.78), lineHeight: size * (fancy ? 0.7 : 0.98), width: size },
        fancy && animated
          ? { transform: [{ translateY: float.interpolate({ inputRange: [0, 1], outputRange: [2, -3] }) }] }
          : null,
      ]}
    >
      {glyph}
    </Animated.Text>
  );

  if (!fancy) {
    return <View style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>{glyphEl}</View>;
  }

  return (
    <LinearGradient
      colors={pack.colors as readonly [string, string]}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={{ width: size, height: size, borderRadius: size * 0.28, alignItems: "center", justifyContent: "center", overflow: "hidden" }}
    >
      {/* блик сверху */}
      <View style={[styles.shine, { height: size * 0.5 }]} />
      {glyphEl}
    </LinearGradient>
  );
};

const styles = StyleSheet.create({
  glyph: { textAlign: "center", includeFontPadding: false },
  shine: { position: "absolute", top: 0, left: 0, right: 0, backgroundColor: "rgba(255,255,255,0.14)" },
});
