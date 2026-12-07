import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { Game, Profile } from "../types";
import { useTheme } from "../theme/ThemeContext";
import { Avatar } from "./Avatar";

interface Props {
  game: Game;
  nameOf: (id?: string | null) => string;
  avatarOf: (id?: string | null) => Profile | undefined;
}

/** Все, кто сидит за столом: у кого сейчас ход, сколько у каждого карт, и пустые места, пока набирается компания. */
export const PartyPlayers: React.FC<Props> = ({ game, nameOf, avatarOf }) => {
  const { c } = useTheme();
  const ids: string[] = Array.isArray(game.state?.players) ? game.state.players : [];
  const cnt: number[] = Array.isArray(game.state?.cnt) ? game.state.cnt : [];
  const max = Math.min(12, Number(game.state?.max) || ids.length);
  const empty = game.status === "waiting" ? Math.max(0, max - ids.length) : 0;
  const dir = game.state?.dir === -1 ? "←" : "→";
  // в викторине вместо числа карт показываем очки, а рамкой отмечаем тех, кто уже ответил
  const quiz = game.kind === "quiz" || game.kind === "react" || game.kind === "pool";
  const crowd = game.kind === "race" || game.kind === "story"; // без значков: прогресс виден на самой арене
  const scores: number[] = Array.isArray(game.state?.scores) ? game.state.scores : [];
  const got: string[] = Array.isArray(game.state?.got) ? game.state.got : [];
  const durak = game.kind === "durak";
  const outs: string[] = durak && Array.isArray(game.state?.out) ? game.state.out : [];
  // в дураке под именем подписано, кто атакует, кто отбивается и кто уже вышел
  const roleOf = (id: string) =>
    !durak || game.status === "waiting" ? "" : outs.includes(id) ? "вышел" : game.status === "playing" && game.state?.def === id ? "отбивается" : game.status === "playing" && game.state?.att === id ? "атакует" : "";

  return (
    <View style={styles.wrap}>
      {ids.map((id, i) => {
        const votes = game.state?.votes && typeof game.state.votes === "object" ? game.state.votes : {};
        const active =
          game.kind === "pool"
            ? game.status === "playing" && game.turn === id
            : game.kind === "race"
            ? game.status === "playing" && game.state?.ph === "pick" && got.includes(id)
            : game.kind === "story"
            ? game.status === "playing" && game.state?.ph === "vote" && id in votes
            : quiz
            ? game.status === "playing" && (game.state?.ph === "ask" || game.state?.ph === "wait") && got.includes(id)
            : game.status === "playing" && game.turn === id;
        const n = quiz ? scores[i] : cnt[i];
        const showBadge = crowd ? false : quiz ? game.status !== "waiting" : game.status === "playing";
        return (
          <View key={id} style={[styles.chip, { backgroundColor: c.surfaceAlt, borderColor: active ? c.accent : "transparent", opacity: outs.includes(id) ? 0.55 : 1 }]}>
            <View>
              <Avatar url={avatarOf(id)?.avatar_url} name={nameOf(id)} size={38} />
              {showBadge && typeof n === "number" && (
                <View style={[styles.count, { backgroundColor: !quiz && n <= 1 ? "#E5484D" : c.accent }]}>
                  <Text allowFontScaling={false} style={styles.countText}>
                    {n}
                  </Text>
                </View>
              )}
            </View>
            <Text maxFontSizeMultiplier={1.2} numberOfLines={1} style={{ color: c.text, fontWeight: "600", fontSize: 12, marginTop: 5, maxWidth: 68 }}>
              {nameOf(id)}
            </Text>
            {!!roleOf(id) && (
              <Text maxFontSizeMultiplier={1.2} style={{ color: roleOf(id) === "отбивается" ? "#2563EB" : c.textMuted, fontSize: 11, fontWeight: "700", marginTop: 1 }}>
                {roleOf(id)}
              </Text>
            )}
          </View>
        );
      })}
      {Array.from({ length: empty }, (_, i) => (
        <View key={`e${i}`} style={[styles.chip, { borderColor: c.border, borderStyle: "dashed", backgroundColor: "transparent" }]}>
          <View style={[styles.slot, { borderColor: c.border }]}>
            <Text style={{ color: c.textMuted, fontSize: 18, fontWeight: "700" }}>?</Text>
          </View>
          <Text style={{ color: c.textMuted, fontSize: 12, marginTop: 5 }}>свободно</Text>
        </View>
      ))}
      {game.status === "playing" && !quiz && !crowd && !durak && ids.length > 2 && (
        <Text style={{ color: c.textMuted, fontSize: 12, width: "100%", textAlign: "center" }}>Ходим по кругу {dir}</Text>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 8, marginBottom: 14 },
  chip: { alignItems: "center", paddingVertical: 8, paddingHorizontal: 8, borderRadius: 14, borderWidth: 2, minWidth: 76 },
  count: { position: "absolute", right: -7, bottom: -5, minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 4, alignItems: "center", justifyContent: "center", borderWidth: 1.5, borderColor: "#fff" },
  countText: { color: "#fff", fontSize: 11, fontWeight: "800", includeFontPadding: false },
  slot: { width: 38, height: 38, borderRadius: 19, borderWidth: 1.5, borderStyle: "dashed", alignItems: "center", justifyContent: "center" },
});
