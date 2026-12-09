import React from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { TourneyBracket, TourneyBracketMatch } from "../types";
import { useTheme } from "../theme/ThemeContext";
import { roundName } from "../lib/avix";

interface Props {
  bracket: TourneyBracket;
  myId?: string;
}

const CARD_H = 64;
const GAP = 10;

/** Сетка турнира на вылет: колонки по раундам слева направо, в последней — финал. */
export const BracketView: React.FC<Props> = ({ bracket, myId }) => {
  const { c } = useTheme();
  const rounds = Array.from({ length: bracket.rounds }, (_, i) => i + 1);
  const firstCount = bracket.matches.filter((m) => m.round === 1).length || 1;
  const colH = firstCount * (CARD_H + GAP);

  const nameOf = (id: string | null) => {
    if (!id) return "—";
    if (id === myId) return "Вы";
    return bracket.people[id]?.display_name || "Игрок";
  };

  const row = (m: TourneyBracketMatch, id: string | null) => {
    const won = !!m.winner && m.winner === id;
    const lost = !!m.winner && !!id && m.winner !== id && m.status !== "bye";
    const mine = !!id && id === myId;
    return (
      <View style={styles.line}>
        <Text
          numberOfLines={1}
          maxFontSizeMultiplier={1.15}
          style={{
            flex: 1,
            fontSize: 13.5,
            fontWeight: won || mine ? "800" : "600",
            color: !id ? c.textMuted : lost ? c.textMuted : mine ? c.accent : c.text,
            textDecorationLine: lost ? "line-through" : "none",
          }}
        >
          {nameOf(id)}
        </Text>
        {won && <Ionicons name="checkmark-circle" size={15} color="#16A34A" />}
      </View>
    );
  };

  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingRight: 8 }}>
      {rounds.map((r) => {
        const list = bracket.matches.filter((m) => m.round === r).sort((a, b) => a.slot - b.slot);
        return (
          <View key={r} style={{ width: 168, marginRight: 12 }}>
            <Text maxFontSizeMultiplier={1.15} style={{ color: c.textSecondary, fontWeight: "800", fontSize: 12.5, marginBottom: 8, letterSpacing: 0.3 }}>
              {roundName(r, bracket.rounds).toUpperCase()}
            </Text>
            <View style={{ height: colH, justifyContent: "space-around" }}>
              {list.map((m) => {
                const live = m.status === "playing";
                const bye = m.status === "bye";
                const mine = !!myId && (m.p1 === myId || m.p2 === myId);
                return (
                  <View
                    key={m.slot}
                    style={[
                      styles.card,
                      { backgroundColor: c.surfaceAlt, borderColor: mine ? c.accent : live ? "#F59E0B" : "transparent" },
                    ]}
                  >
                    {row(m, m.p1)}
                    <View style={[styles.sep, { backgroundColor: c.border }]} />
                    {bye ? (
                      <View style={styles.line}>
                        <Text maxFontSizeMultiplier={1.15} style={{ color: c.textMuted, fontSize: 12.5, fontStyle: "italic" }}>
                          проход без игры
                        </Text>
                      </View>
                    ) : (
                      row(m, m.p2)
                    )}
                    {live && <View style={styles.liveDot} />}
                  </View>
                );
              })}
            </View>
          </View>
        );
      })}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  card: { height: CARD_H, borderRadius: 14, borderWidth: 1.5, paddingHorizontal: 10, justifyContent: "center" },
  line: { height: 26, flexDirection: "row", alignItems: "center", gap: 6 },
  sep: { height: StyleSheet.hairlineWidth },
  liveDot: { position: "absolute", top: 6, right: 6, width: 7, height: 7, borderRadius: 4, backgroundColor: "#F59E0B" },
});
