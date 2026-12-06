import React from "react";
import { Platform, Text } from "react-native";
import { EmojiEffect, effectThumbUrl } from "../lib/emojiEffects";
import { useLite } from "../context/SettingsContext";

/**
 * Картинка эффекта для ячейки панели и для сообщения: зацикленное превью (WebP), которое браузер проигрывает сам.
 * Грузится лениво, поэтому разделы, до которых не доскроллили, трафик не тратят.
 * В экономном режиме, при ограничении анимации и вне браузера вместо превью рисуется обычный эмодзи.
 */
export const EffectArt: React.FC<{ fx: EmojiEffect; size: number }> = ({ fx, size }) => {
  const lite = useLite();
  if (Platform.OS === "web" && !lite) {
    return React.createElement("img", {
      src: effectThumbUrl(fx.id),
      width: size,
      height: size,
      loading: "lazy",
      decoding: "async",
      draggable: false,
      alt: "",
      style: { width: size, height: size, objectFit: "contain", pointerEvents: "none", userSelect: "none" },
    });
  }
  return (
    <Text allowFontScaling={false} style={{ fontSize: size * 0.58, lineHeight: size, width: size, height: size, textAlign: "center", includeFontPadding: false }}>
      {fx.emoji}
    </Text>
  );
};
