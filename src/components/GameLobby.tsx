import React, { useEffect, useRef, useState } from "react";
import { Animated, StyleSheet, Text, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { Game, GameStat, Profile } from "../types";
import { useTheme } from "../theme/ThemeContext";
import { Avatar } from "./Avatar";
import { GameIcon } from "./GameIcon";
import { PartyPlayers } from "./PartyPlayers";
import * as api from "../lib/api";
import { gameMeta, isPartyKind } from "../lib/games";
import { isRatedKind } from "../lib/gameStats";
import { FONT_DISPLAY, ND } from "../lib/anim";

interface Props {
  game: Game;
  nameOf: (id?: string | null) => string;
  avatarOf: (id?: string | null) => Profile | undefined;
}

const TIPS: Record<string, string> = {
  tictactoe: "Создатель играет крестиками и ходит первым.",
  battleship: "Каждый сам расставит свои корабли, потом вы стреляете по очереди.",
  chess: "Создатель играет белыми. Ничью можно предложить в любой момент.",
  cards: "Кладите карту того же цвета или с тем же числом, у особых карт своя сила. Выигрывает тот, кто первым избавится от всех карт.",
  durak: "Отбивайтесь старшими картами той же масти или козырем, подкидывайте подходящие. Дураком становится тот, кто остался с картами последним.",
};

/** Экран ожидания: что за игра, кто уже за столом и кого не хватает. */
export const GameLobby: React.FC<Props> = ({ game, nameOf, avatarOf }) => {
  const { c } = useTheme();
  const meta = gameMeta(game.kind);
  const party = isPartyKind(game.kind);
  const rated = isRatedKind(game.kind);
  const [stats, setStats] = useState<GameStat[]>([]);
  const blink = useRef(new Animated.Value(0.35)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(blink, { toValue: 1, duration: 800, useNativeDriver: ND }),
        Animated.timing(blink, { toValue: 0.35, duration: 800, useNativeDriver: ND }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [blink]);

  // рейтинг игроков показываем только там, где он ведётся
  useEffect(() => {
    if (!rated) return;
    const ids = [game.host_id, game.guest_id].filter(Boolean) as string[];
    let alive = true;
    api.gameStatsOf(ids).then((s) => alive && setStats(s)).catch(() => null);
    return () => {
      alive = false;
    };
  }, [rated, game.host_id, game.guest_id, game.kind]);

  const ratingOf = (id?: string | null) => stats.find((s) => s.user_id === id && s.kind === game.kind)?.rating ?? 1000;

  const slot = (id: string | null) => {
    const p = avatarOf(id);
    return (
      <View style={[styles.slot, { backgroundColor: c.surfaceAlt, borderColor: id ? "transparent" : c.border, borderStyle: id ? "solid" : "dashed" }]}>
        {id ? (
          <Avatar url={p?.avatar_url} name={nameOf(id)} size={52} />
        ) : (
          <Animated.View style={[styles.empty, { backgroundColor: c.accentSoft, opacity: blink }]}>
            <Ionicons name="person-add-outline" size={22} color={c.accent} />
          </Animated.View>
        )}
        <Text maxFontSizeMultiplier={1.2} numberOfLines={2} style={{ color: id ? c.text : c.textMuted, fontWeight: "700", fontSize: 14, marginTop: 8, maxWidth: 124, textAlign: "center" }}>
          {id ? nameOf(id) : "Ждём соперника"}
        </Text>
        {!!id && rated && (
          <Text style={{ color: c.textSecondary, fontSize: 12.5, marginTop: 2 }}>Рейтинг {ratingOf(id)}</Text>
        )}
      </View>
    );
  };

  return (
    <View style={{ alignSelf: "stretch", alignItems: "center" }}>
      <View style={styles.hero}>
        <LinearGradient colors={[meta.color, meta.color2]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
        <View style={styles.tile}>
          <GameIcon meta={meta} />
        </View>
        <Text maxFontSizeMultiplier={1.2} style={{ color: "#fff", fontFamily: FONT_DISPLAY, fontSize: 24, lineHeight: 30, marginTop: 14 }}>
          {meta.title}
        </Text>
        <Text maxFontSizeMultiplier={1.2} style={{ color: "rgba(255,255,255,0.92)", fontSize: 14.5, lineHeight: 20, marginTop: 4 }}>
          {meta.blurb}
        </Text>
        <View style={styles.who}>
          <Text style={{ color: "#fff", fontSize: 12, fontWeight: "800", letterSpacing: 0.4 }}>{meta.who.toUpperCase()}</Text>
        </View>
      </View>

      <Text style={{ color: c.textSecondary, fontSize: 13, fontWeight: "700", letterSpacing: 0.5, alignSelf: "flex-start", marginTop: 20, marginBottom: 10 }}>
        ЗА СТОЛОМ
      </Text>
      {party ? (
        <PartyPlayers game={game} nameOf={nameOf} avatarOf={avatarOf} />
      ) : (
        <View style={styles.slots}>
          {slot(game.host_id)}
          <Text style={{ color: c.textMuted, fontWeight: "700", fontSize: 14 }}>против</Text>
          {slot(game.guest_id)}
        </View>
      )}

      {!!TIPS[game.kind] && (
        <Text maxFontSizeMultiplier={1.2} style={{ color: c.textSecondary, fontSize: 13.5, lineHeight: 19, textAlign: "center", marginTop: 16, paddingHorizontal: 12 }}>
          {TIPS[game.kind]}
        </Text>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  hero: { alignSelf: "stretch", borderRadius: 26, padding: 20, overflow: "hidden" },
  tile: { width: 56, height: 56, borderRadius: 18, backgroundColor: "rgba(255,255,255,0.2)", alignItems: "center", justifyContent: "center" },
  who: { alignSelf: "flex-start", paddingHorizontal: 10, paddingVertical: 5, borderRadius: 10, backgroundColor: "rgba(255,255,255,0.2)", marginTop: 14 },
  slots: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 12 },
  slot: { alignItems: "center", justifyContent: "flex-start", paddingVertical: 14, paddingHorizontal: 10, borderRadius: 20, borderWidth: 1.5, width: 140, minHeight: 138 },
  empty: { width: 52, height: 52, borderRadius: 26, alignItems: "center", justifyContent: "center" },
});
