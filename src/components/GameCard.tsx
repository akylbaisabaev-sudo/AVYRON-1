import React from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { Attachment } from "../types";
import { useTheme } from "../theme/ThemeContext";
import { PressableScale } from "./PressableScale";
import { GameIcon } from "./GameIcon";
import * as api from "../lib/api";
import { publishGame, useGame } from "../lib/gameStore";
import { pushGameTurn } from "../lib/push";
import { gameIsOver, gameMeta, gamePlayers, gameStatusText } from "../lib/games";
import { hapticTap } from "../lib/haptics";

interface Props {
  att: Attachment;
  isMine: boolean;
  myId?: string;
  onOpen?: (gameId: string) => void;
}

/** Игра в сообщении: название, кто ходит или чем всё кончилось, и кнопка «Играть» / «Открыть». */
export const GameCard: React.FC<Props> = ({ att, isMine, myId, onOpen }) => {
  const { c } = useTheme();
  const { game, loading, missing } = useGame(att.game_id);
  const meta = gameMeta(att.game_kind || game?.kind);
  const st = gameStatusText(game, myId);
  const sub = isMine ? "rgba(255,255,255,0.8)" : c.textSecondary;
  const tone = isMine
    ? "#fff"
    : st.tone === "mine"
    ? c.accent
    : st.tone === "good"
    ? "#16A34A"
    : st.tone === "bad"
    ? c.danger
    : c.textSecondary;
  const canOpen = !!att.game_id && !!onOpen && !missing;
  const join = !!game && game.status === "waiting" && !(!!myId && gamePlayers(game).includes(myId));
  const label = join ? "Играть" : game && !gameIsOver(game) ? "Открыть" : "Посмотреть";

  const open = () => {
    if (!canOpen) return;
    hapticTap();
    onOpen!(att.game_id!);
  };

  // «Играть» сразу присоединяет к игре и открывает её; остальная карточка только открывает.
  const joinAndOpen = async () => {
    if (!canOpen) return;
    hapticTap();
    try {
      const g = await api.gameJoin(att.game_id!);
      publishGame(g);
      pushGameTurn(g.id);
    } catch {
      // не вышло (например, уже заняли место): окно игры покажет, что происходит
    }
    onOpen!(att.game_id!);
  };

  return (
    <PressableScale
      onPress={open}
      disabled={!canOpen}
      scaleTo={0.98}
      accessibilityLabel={`${meta.title}. ${st.text}`}
      style={[styles.card, { backgroundColor: isMine ? "rgba(255,255,255,0.12)" : c.surfaceAlt }]}
    >
      <View style={styles.row}>
        <View style={[styles.tile, { backgroundColor: meta.color }]}>
          <GameIcon meta={meta} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text maxFontSizeMultiplier={1.2} style={[styles.title, { color: isMine ? "#fff" : c.text }]} numberOfLines={1}>
            {meta.title}
          </Text>
          {loading && !game ? (
            <ActivityIndicator size="small" color={sub} style={{ alignSelf: "flex-start", marginTop: 4 }} />
          ) : (
            <Text maxFontSizeMultiplier={1.2} style={{ color: tone, fontSize: 13, marginTop: 2, fontWeight: st.tone === "neutral" ? "400" : "700" }} numberOfLines={2}>
              {missing ? "Игра недоступна" : st.text}
            </Text>
          )}
        </View>
      </View>
      {canOpen && game && (
        <PressableScale
          onPress={join ? joinAndOpen : open}
          scaleTo={0.97}
          accessibilityLabel={label}
          style={[styles.btn, { backgroundColor: isMine ? "rgba(255,255,255,0.2)" : join ? c.accent : c.accentSoft }]}
        >
          <Text maxFontSizeMultiplier={1.2} style={{ color: isMine || join ? "#fff" : c.accent, fontWeight: "700", fontSize: 14 }}>
            {label}
          </Text>
        </PressableScale>
      )}
    </PressableScale>
  );
};

const styles = StyleSheet.create({
  card: { borderRadius: 14, padding: 10, minWidth: 230, maxWidth: 280, marginBottom: 2 },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  tile: { width: 48, height: 48, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 15, fontWeight: "700" },
  btn: { marginTop: 10, height: 36, borderRadius: 10, alignItems: "center", justifyContent: "center" },
});
