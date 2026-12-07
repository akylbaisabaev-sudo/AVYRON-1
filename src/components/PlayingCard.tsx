import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { durakTitle, RANK_LABEL, SUIT_COLOR, SUIT_SYMBOL } from "../lib/durak";

interface Props {
  /** карта («H6», «SA»…); без неё рисуется рубашка */
  card?: string;
  width: number;
  /** подсветка: карту можно выбрать или побить */
  glow?: string;
  /** карту сейчас нельзя использовать: затемняем (прозрачность не годится, под ней просвечивают соседние карты) */
  dim?: boolean;
}

/** Игральная карта для дурака: белая, значение и масть в углах, большая масть в центре. */
export const PlayingCard: React.FC<Props> = ({ card, width, glow, dim }) => {
  const h = Math.round(width * 1.42);
  const radius = Math.max(6, Math.round(width * 0.13));
  const frame = { width, height: h, borderRadius: radius };
  const ring = glow ? { borderColor: glow } : null;

  if (!card) {
    return (
      <View style={[styles.base, frame, { backgroundColor: "#1E3A8A", borderColor: "#fff", alignItems: "center", justifyContent: "center" }, ring]} accessibilityLabel="Колода">
        <View style={{ width: width - 12, height: h - 12, borderRadius: radius - 3, borderWidth: 2, borderColor: "rgba(255,255,255,0.45)", alignItems: "center", justifyContent: "center", overflow: "hidden" }}>
          <Text allowFontScaling={false} style={{ color: "rgba(255,255,255,0.8)", fontWeight: "900", fontSize: width * 0.14, letterSpacing: 1, includeFontPadding: false, transform: [{ rotate: "-20deg" }] }}>
            AVYRON
          </Text>
        </View>
      </View>
    );
  }

  const suit = card[0];
  const rank = RANK_LABEL[card[1]] || card[1];
  const ink = SUIT_COLOR[suit] || "#1F2430";
  const sym = SUIT_SYMBOL[suit] || "?";
  const corner = Math.max(11, Math.round(width * 0.27));
  const small = Math.max(9, Math.round(width * 0.2));

  return (
    <View style={[styles.base, frame, { backgroundColor: "#fff", borderColor: "#fff" }, ring]} accessibilityLabel={durakTitle(card)}>
      <View style={styles.cornerBox}>
        <Text allowFontScaling={false} style={{ color: ink, fontWeight: "800", fontSize: corner, lineHeight: corner * 1.05, includeFontPadding: false }}>
          {rank}
        </Text>
        <Text allowFontScaling={false} style={{ color: ink, fontSize: small, lineHeight: small * 1.1, includeFontPadding: false }}>
          {sym}
        </Text>
      </View>
      <View style={[StyleSheet.absoluteFill, { alignItems: "center", justifyContent: "center" }]}>
        <Text allowFontScaling={false} style={{ color: ink, fontSize: Math.round(width * 0.56), lineHeight: Math.round(width * 0.66), includeFontPadding: false }}>
          {sym}
        </Text>
      </View>
      <View style={[styles.cornerBox, { left: undefined, top: undefined, right: 4, bottom: 3, transform: [{ rotate: "180deg" }] }]}>
        <Text allowFontScaling={false} style={{ color: ink, fontWeight: "800", fontSize: corner, lineHeight: corner * 1.05, includeFontPadding: false }}>
          {rank}
        </Text>
        <Text allowFontScaling={false} style={{ color: ink, fontSize: small, lineHeight: small * 1.1, includeFontPadding: false }}>
          {sym}
        </Text>
      </View>
      {dim && <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(110,112,135,0.42)" }]} />}
    </View>
  );
};

const styles = StyleSheet.create({
  base: { overflow: "hidden", borderWidth: 2.5, boxShadow: "0 2px 6px rgba(0,0,0,0.28)" },
  cornerBox: { position: "absolute", left: 4, top: 3, alignItems: "center" },
});
