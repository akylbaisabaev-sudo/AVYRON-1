import React, { useEffect, useRef, useState } from "react";
import { Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { Game, Profile } from "../types";
import { useTheme } from "../theme/ThemeContext";
import { Avatar } from "./Avatar";
import * as api from "../lib/api";
import { publishGame } from "../lib/gameStore";
import { hapticImpact } from "../lib/haptics";

interface Props {
  game: Game;
  myId?: string;
  busy: boolean;
  /** выполнить действие на сервере и показать результат (общая обвязка окна игры) */
  run: (fn: () => Promise<Game>) => Promise<void>;
  nameOf: (id?: string | null) => string;
  avatarOf: (id?: string | null) => Profile | undefined;
}

const GOOD = "#2FB36B";
const BAD = "#E5484D";

/**
 * Реакция: экран красный, в момент, который выбрал сервер, он становится зелёным, и надо нажать как можно быстрее.
 * Время реакции считает сервер, телефон лишь показывает цвет и отправляет нажатие.
 */
export const ReactArena: React.FC<Props> = ({ game, myId, busy, run, nameOf, avatarOf }) => {
  const { c } = useTheme();
  const { height } = useWindowDimensions();
  const s = game.state || {};
  const players: string[] = Array.isArray(s.players) ? s.players : [];
  const scores: number[] = Array.isArray(s.scores) ? s.scores : [];
  const bests: number[] = Array.isArray(s.bests) ? s.bests : [];
  const got: string[] = Array.isArray(s.got) ? s.got : [];
  const ph = s.ph as string | undefined;
  const rn = Number(s.rn) || 1;
  const total = Number(s.total) || 5;
  const go = Number(s.go) || 0;
  const win = Number(s.win) || 3000;
  const nxt = Number(s.nxt) || 0;
  const show = s.show as { ms?: Record<string, number>; fs?: string[]; gain?: Record<string, number> } | undefined;
  const live = game.status === "playing";
  const iAmPlayer = !!myId && players.includes(myId);

  // сдвиг часов телефона относительно сервера (как в викторине): сравниваем время записи игры с моментом её получения
  const skew = useRef<number | null>(null);
  useEffect(() => {
    const d = Date.now() - Date.parse(game.updated_at);
    if (Number.isFinite(d) && (skew.current === null || d < skew.current)) skew.current = d;
  }, [game.updated_at]);
  const srvNow = () => Date.now() - (skew.current ?? 0);

  const [, setClock] = useState(0);
  useEffect(() => {
    if (!live) return;
    const t = setInterval(() => setClock((x) => x + 1), 250);
    return () => clearInterval(t);
  }, [live]);
  // зелёный должен загореться точно вовремя, а не при ближайшем тике секундомера
  useEffect(() => {
    if (!live || ph !== "wait") return;
    const d = go - srvNow();
    if (d <= 0) return;
    const t = setTimeout(() => setClock((x) => x + 1), d + 3);
    return () => clearTimeout(t);
  }, [live, ph, go, rn]);

  // Когда раунд кончился по времени или пора начинать следующий, спрашиваем у сервера (решает он, а не наши часы)
  const [retry, setRetry] = useState(0);
  useEffect(() => setRetry(0), [game.move_no]);
  useEffect(() => {
    if (!live || !iAmPlayer || retry > 40) return;
    const due = ph === "wait" ? go + win + 1600 : ph === "show" ? nxt + 200 : 0;
    if (!due) return;
    const timer = setTimeout(() => {
      api
        .gameMove(game.id, { act: "tick" })
        .then((g) => {
          publishGame(g);
          if (g.move_no === game.move_no) setRetry((r) => r + 1);
        })
        .catch(() => setRetry((r) => r + 1));
    }, Math.max(retry ? 1200 : 400, due - srvNow()));
    return () => clearTimeout(timer);
  }, [live, iAmPlayer, ph, rn, go, win, nxt, game.id, game.move_no, retry]);

  // моё нажатие в этом раунде: сервер подтвердит его через got, но на экране оно видно сразу
  const [tapped, setTapped] = useState(0);
  const iTapped = tapped === rn || (!!myId && got.includes(myId));

  const isGo = live && ph === "wait" && srvNow() >= go;
  const wasGo = useRef(false);
  useEffect(() => {
    if (isGo && !wasGo.current && !iTapped) hapticImpact();
    wasGo.current = isGo;
  }, [isGo]);

  if (ph !== "wait" && ph !== "show") return null;

  const canTap = live && iAmPlayer && ph === "wait" && !iTapped && !busy;
  const tap = () => {
    if (!canTap) return;
    hapticImpact();
    setTapped(rn);
    run(() => api.gameMove(game.id, { act: "tap" }));
  };

  const padH = Math.max(220, Math.min(340, height * 0.38));
  const nextIn = ph === "show" && live ? Math.max(0, Math.ceil((nxt - srvNow()) / 1000)) : 0;

  const results = players
    .map((id, k) => ({
      id,
      score: Number(scores[k]) || 0,
      best: Number(bests[k]) || 0,
      ms: show?.ms?.[id],
      fs: !!show?.fs?.includes(id),
      gain: show?.gain?.[id] ?? 0,
    }))
    .sort((a, b) => (a.ms ?? 1e9) - (b.ms ?? 1e9));
  const standings = [...results].sort((a, b) => b.score - a.score || (a.best || 1e9) - (b.best || 1e9));
  const fastest = results.find((r) => typeof r.ms === "number");

  const padColors: [string, string] = !iAmPlayer ? ["#64748B", "#475569"] : iTapped ? ["#3B82F6", "#1D4ED8"] : isGo ? ["#2FB36B", "#15803D"] : ["#E5484D", "#9F1239"];
  const padTitle = !iAmPlayer ? (isGo ? "Зелёный!" : "Ждут сигнал") : iTapped ? "Нажато" : isGo ? "ЖМИТЕ!" : "Ждите…";
  const padSub = !iAmPlayer
    ? "Вы наблюдаете за игрой"
    : iTapped
    ? `Ждём остальных: нажали ${got.length} из ${players.length}`
    : isGo
    ? "Быстрее!"
    : "Нажмёте раньше зелёного: минус очко";

  return (
    <View style={styles.wrap}>
      <View style={styles.head}>
        <Text maxFontSizeMultiplier={1.2} style={{ color: c.textSecondary, fontWeight: "700", fontSize: 14 }}>
          Раунд {rn} из {total}
        </Text>
        {ph === "show" && live && (
          <Text maxFontSizeMultiplier={1.2} style={{ color: c.textMuted, fontSize: 13 }}>
            Дальше через {nextIn}
          </Text>
        )}
      </View>

      {ph === "wait" ? (
        <Pressable
          onPressIn={tap}
          disabled={!canTap}
          accessibilityRole="button"
          accessibilityLabel={isGo ? "Жмите!" : "Ждите зелёного"}
          style={[styles.pad, { height: padH }, Platform.OS === "web" ? ({ cursor: canTap ? "pointer" : "default", userSelect: "none" } as any) : null]}
        >
          <LinearGradient colors={padColors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
          <Ionicons name={iTapped ? "checkmark-circle" : isGo ? "flash" : "hand-left"} size={56} color="rgba(255,255,255,0.92)" />
          <Text allowFontScaling={false} style={styles.padTitle}>
            {padTitle}
          </Text>
          <Text maxFontSizeMultiplier={1.2} style={styles.padSub}>
            {padSub}
          </Text>
        </Pressable>
      ) : (
        <View style={[styles.board, { backgroundColor: c.surfaceAlt }]}>
          <Text maxFontSizeMultiplier={1.2} style={{ color: c.textSecondary, fontWeight: "700", fontSize: 13, marginBottom: 6 }}>
            Результаты раунда
          </Text>
          {results.map((r) => (
            <View key={r.id} style={styles.row}>
              <View style={{ width: 22, alignItems: "center" }}>{fastest?.id === r.id && <Ionicons name="trophy" size={16} color="#F59E0B" />}</View>
              <Avatar url={avatarOf(r.id)?.avatar_url} name={nameOf(r.id)} size={28} />
              <Text maxFontSizeMultiplier={1.2} numberOfLines={1} style={{ color: c.text, fontWeight: r.id === myId ? "800" : "600", fontSize: 15, flex: 1 }}>
                {r.id === myId ? "Вы" : nameOf(r.id)}
              </Text>
              <Text
                maxFontSizeMultiplier={1.2}
                style={{ color: r.fs ? BAD : typeof r.ms === "number" ? c.text : c.textMuted, fontWeight: "800", fontSize: 15 }}
              >
                {r.fs ? "Фальстарт" : typeof r.ms === "number" ? `${r.ms} мс` : "Не успел"}
              </Text>
              <Text allowFontScaling={false} style={{ color: r.gain > 0 ? GOOD : r.gain < 0 ? BAD : c.textMuted, fontWeight: "800", fontSize: 14, width: 30, textAlign: "right" }}>
                {r.gain > 0 ? `+${r.gain}` : r.gain < 0 ? `−${-r.gain}` : "0"}
              </Text>
            </View>
          ))}
        </View>
      )}

      {ph === "show" && players.length > 1 && (
        <View style={[styles.board, { backgroundColor: c.surfaceAlt, marginTop: 14 }]}>
          <Text maxFontSizeMultiplier={1.2} style={{ color: c.textSecondary, fontWeight: "700", fontSize: 13, marginBottom: 6 }}>
            {game.status === "finished" ? "Итоги игры" : "Очки"}
          </Text>
          {standings.map((r, rank) => (
            <View key={r.id} style={styles.row}>
              <Text allowFontScaling={false} style={{ color: rank === 0 ? c.accent : c.textMuted, fontWeight: "800", width: 22, textAlign: "center" }}>
                {rank + 1}
              </Text>
              <Avatar url={avatarOf(r.id)?.avatar_url} name={nameOf(r.id)} size={28} />
              <Text maxFontSizeMultiplier={1.2} numberOfLines={1} style={{ color: c.text, fontWeight: r.id === myId ? "800" : "600", fontSize: 15, flex: 1 }}>
                {r.id === myId ? "Вы" : nameOf(r.id)}
              </Text>
              {r.best > 0 && (
                <Text maxFontSizeMultiplier={1.2} style={{ color: c.textMuted, fontSize: 12.5 }}>
                  лучшее {r.best} мс
                </Text>
              )}
              <Text allowFontScaling={false} style={{ color: c.text, fontWeight: "800", fontSize: 16, minWidth: 30, textAlign: "right" }}>
                {r.score}
              </Text>
            </View>
          ))}
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: { alignSelf: "stretch", paddingHorizontal: 4 },
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 10 },
  pad: { alignSelf: "stretch", borderRadius: 26, overflow: "hidden", alignItems: "center", justifyContent: "center", gap: 6, paddingHorizontal: 20 },
  padTitle: { color: "#fff", fontSize: 34, fontWeight: "900", letterSpacing: 0.5, marginTop: 4 },
  padSub: { color: "rgba(255,255,255,0.88)", fontSize: 14.5, textAlign: "center" },
  board: { alignSelf: "stretch", borderRadius: 16, padding: 14 },
  row: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 5 },
});
