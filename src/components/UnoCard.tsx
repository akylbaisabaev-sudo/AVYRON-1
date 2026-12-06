import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { CARD_COLORS, cardTitle, isDigit } from "../lib/cards";

interface Props {
  /** карта («R5», «WF»…); без неё рисуется рубашка */
  card?: string;
  width: number;
}

const WILD_QUARTERS = ["R", "Y", "G", "B"];

/** Одна игральная карта. Своё оформление: цветной фон, белый овал с символом, в углах — значение. */
export const UnoCard: React.FC<Props> = ({ card, width }) => {
  const h = Math.round(width * 1.45);
  const radius = Math.max(7, Math.round(width * 0.16));
  const frame = { width, height: h, borderRadius: radius };

  if (!card) {
    return (
      <View style={[styles.base, frame, { backgroundColor: "#1F2430", alignItems: "center", justifyContent: "center" }]} accessibilityLabel="Колода">
        <View style={{ width: width * 0.74, height: h * 0.5, borderRadius: width, backgroundColor: "#7C5CFF", alignItems: "center", justifyContent: "center", transform: [{ rotate: "-18deg" }] }}>
          <Text allowFontScaling={false} style={{ color: "#fff", fontWeight: "900", fontSize: width * 0.26, letterSpacing: 1, includeFontPadding: false }}>
            AVYRON
          </Text>
        </View>
      </View>
    );
  }

  const col = card[0];
  const face = card[1];
  const wild = col === "W";
  const bg = CARD_COLORS[col] || "#444";
  const digit = isDigit(face);
  const label = wild ? (face === "F" ? "+4" : face === "X" ? "↔" : "") : digit ? face : face === "D" ? "+2" : face === "S" ? "⊘" : "⇄";
  const sym = Math.round(width * (label.length > 1 ? 0.36 : 0.5));
  const corner = Math.max(9, Math.round(width * 0.2));
  const inkColor = wild ? "#fff" : bg;

  return (
    <View style={[styles.base, frame, { backgroundColor: wild ? "#1F2430" : bg }]} accessibilityLabel={cardTitle(card)}>
      {wild && (
        <View style={[StyleSheet.absoluteFill, { flexDirection: "row", flexWrap: "wrap" }]}>
          {WILD_QUARTERS.map((k) => (
            <View key={k} style={{ width: "50%", height: "50%", backgroundColor: CARD_COLORS[k] }} />
          ))}
        </View>
      )}
      <View style={[styles.oval, { width: width * 0.78, height: h * 0.58, backgroundColor: wild ? "#1F2430" : "rgba(255,255,255,0.95)", transform: [{ rotate: "-16deg" }] }]} />
      <View style={[StyleSheet.absoluteFill, { alignItems: "center", justifyContent: "center" }]}>
        {!!label && (
          <Text allowFontScaling={false} style={{ color: inkColor, fontWeight: "900", fontSize: sym, includeFontPadding: false, lineHeight: sym * 1.15 }}>
            {label}
          </Text>
        )}
        {wild && face === "W" && <Ionicons name="sparkles" size={Math.round(width * 0.42)} color="#fff" />}
      </View>
      {!!label && (
        <>
          <Text allowFontScaling={false} style={[styles.corner, { top: 3, left: 5, fontSize: corner }]}>
            {label}
          </Text>
          <Text allowFontScaling={false} style={[styles.corner, { bottom: 3, right: 5, fontSize: corner, transform: [{ rotate: "180deg" }] }]}>
            {label}
          </Text>
        </>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  base: { overflow: "hidden", borderWidth: 2.5, borderColor: "#fff", boxShadow: "0 2px 6px rgba(0,0,0,0.28)" },
  oval: { position: "absolute", left: "11%", top: "21%", borderRadius: 999 },
  corner: { position: "absolute", color: "#fff", fontWeight: "800", includeFontPadding: false },
});
