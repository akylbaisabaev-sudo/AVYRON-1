import React, { useEffect, useRef, useState } from "react";
import { Animated, StyleSheet, Text, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { Game, GameResultRow } from "../types";
import { useTheme } from "../theme/ThemeContext";
import * as api from "../lib/api";
import { GameTone } from "../lib/games";
import { achievementDef, ratingTitle } from "../lib/gameStats";
import { FONT_DISPLAY, ND } from "../lib/anim";

interface Props {
  game: Game;
  myId: string;
  /** подпись из gameStatusText: «Мат: вы победили», «Соперник сдался» и так далее */
  text: string;
  tone: GameTone;
}

const PALETTE: Record<GameTone, [string, string]> = {
  good: ["#16A34A", "#0F766E"],
  bad: ["#E5484D", "#9F1239"],
  mine: ["#7C5CFF", "#4F8CFF"],
  neutral: ["#475569", "#334155"],
};

/** Итог партии: победа, поражение или ничья, изменение рейтинга и новые достижения. */
export const GameResultCard: React.FC<Props> = ({ game, myId, text, tone }) => {
  const { c } = useTheme();
  const [row, setRow] = useState<GameResultRow | null>(null);
  const pop = useRef(new Animated.Value(0)).current;

  // Итог записывает сервер в тот же миг, что и конец игры; на случай задержки спрашиваем ещё пару раз.
  useEffect(() => {
    let alive = true;
    let tries = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const load = () => {
      api
        .gameResultOf(game.id, myId)
        .then((r) => {
          if (!alive) return;
          if (r) setRow(r);
          else if (++tries < 3) timer = setTimeout(load, 1300 * tries);
        })
        .catch(() => null);
    };
    load();
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
  }, [game.id, myId]);

  useEffect(() => {
    Animated.spring(pop, { toValue: 1, useNativeDriver: ND, speed: 12, bounciness: 9 }).start();
  }, [pop]);

  const kind: GameTone = row ? (row.outcome === "win" ? "good" : row.outcome === "loss" ? "bad" : "neutral") : tone;
  const draw = game.result === "draw" || row?.outcome === "draw";
  const title = kind === "good" ? "Победа!" : kind === "bad" ? "Поражение" : draw ? "Ничья" : "Игра окончена";
  const icon: React.ComponentProps<typeof Ionicons>["name"] = kind === "good" ? "trophy" : kind === "bad" ? "sad-outline" : "swap-horizontal";
  const colors = PALETTE[kind];
  const delta = row?.delta ?? 0;
  const gained = (row?.ach || []).map((code) => achievementDef(code)).filter(Boolean) as NonNullable<ReturnType<typeof achievementDef>>[];

  return (
    <Animated.View
      accessibilityLiveRegion="polite"
      style={{ alignSelf: "stretch", marginBottom: 16, opacity: pop, transform: [{ scale: pop.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] }) }] }}
    >
      <View style={styles.card}>
        <LinearGradient colors={colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
        <Ionicons name={icon} size={150} color="rgba(255,255,255,0.14)" style={styles.bigIcon} />
        <View style={styles.badge}>
          <Ionicons name={icon} size={26} color="#fff" />
        </View>
        <Text maxFontSizeMultiplier={1.2} style={{ color: "#fff", fontFamily: FONT_DISPLAY, fontSize: 26, lineHeight: 32, marginTop: 12 }}>
          {title}
        </Text>
        {!!text && (
          <Text maxFontSizeMultiplier={1.2} style={{ color: "rgba(255,255,255,0.9)", fontSize: 14.5, lineHeight: 20, marginTop: 4 }}>
            {text}
          </Text>
        )}

        {row?.rating != null && row.counted && (
          <View style={styles.ratingRow}>
            <View>
              <Text style={{ color: "rgba(255,255,255,0.75)", fontSize: 12, fontWeight: "700", letterSpacing: 0.5 }}>РЕЙТИНГ</Text>
              <Text maxFontSizeMultiplier={1.2} style={{ color: "#fff", fontFamily: FONT_DISPLAY, fontSize: 30, lineHeight: 36 }}>
                {row.rating}
              </Text>
            </View>
            <View style={{ flex: 1 }} />
            <View style={styles.delta}>
              <Ionicons name={delta > 0 ? "arrow-up" : delta < 0 ? "arrow-down" : "remove"} size={16} color="#fff" />
              <Text style={{ color: "#fff", fontWeight: "800", fontSize: 16, marginLeft: 3 }}>{delta > 0 ? `+${delta}` : delta < 0 ? `−${Math.abs(delta)}` : "0"}</Text>
            </View>
          </View>
        )}
        {row?.rating != null && row.counted && (
          <Text style={{ color: "rgba(255,255,255,0.8)", fontSize: 13, marginTop: 2 }}>{ratingTitle(row.rating)}</Text>
        )}
        {!!row && !row.counted && (
          <Text style={{ color: "rgba(255,255,255,0.85)", fontSize: 13, lineHeight: 18, marginTop: 12 }}>
            Эта партия не пошла в зачёт: она закончилась слишком быстро или вы уже много сыграли с этим соперником сегодня.
          </Text>
        )}
      </View>

      {gained.length > 0 && (
        <View style={{ gap: 8, marginTop: 10 }}>
          {gained.map((a) => (
            <View key={a.code} style={[styles.ach, { backgroundColor: c.surfaceAlt, borderColor: a.color }]}>
              <View style={[styles.achIcon, { backgroundColor: a.color }]}>
                <Ionicons name={a.icon} size={20} color="#fff" />
              </View>
              <View style={{ flex: 1, marginLeft: 12 }}>
                <Text style={{ color: a.color, fontSize: 11.5, fontWeight: "800", letterSpacing: 0.5 }}>НОВОЕ ДОСТИЖЕНИЕ</Text>
                <Text maxFontSizeMultiplier={1.2} style={{ color: c.text, fontSize: 16, fontWeight: "700", marginTop: 1 }}>
                  {a.title}
                </Text>
                <Text maxFontSizeMultiplier={1.2} style={{ color: c.textSecondary, fontSize: 13, marginTop: 1 }}>
                  {a.text}
                </Text>
              </View>
            </View>
          ))}
        </View>
      )}
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  card: { borderRadius: 26, padding: 20, overflow: "hidden" },
  bigIcon: { position: "absolute", right: -18, top: -10 },
  badge: { width: 48, height: 48, borderRadius: 16, backgroundColor: "rgba(255,255,255,0.2)", alignItems: "center", justifyContent: "center" },
  ratingRow: { flexDirection: "row", alignItems: "flex-end", marginTop: 16 },
  delta: { flexDirection: "row", alignItems: "center", height: 36, paddingHorizontal: 12, borderRadius: 18, backgroundColor: "rgba(255,255,255,0.22)" },
  ach: { flexDirection: "row", alignItems: "center", padding: 12, borderRadius: 18, borderWidth: 1.5 },
  achIcon: { width: 42, height: 42, borderRadius: 14, alignItems: "center", justifyContent: "center" },
});
