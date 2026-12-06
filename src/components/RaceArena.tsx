import React, { useEffect, useRef, useState } from "react";
import { Animated, Easing, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Game, Profile } from "../types";
import { useTheme } from "../theme/ThemeContext";
import { PressableScale } from "./PressableScale";
import { Avatar } from "./Avatar";
import * as api from "../lib/api";
import { publishGame } from "../lib/gameStore";
import { hapticTap } from "../lib/haptics";

interface Props {
  game: Game;
  myId?: string;
  busy: boolean;
  run: (fn: () => Promise<Game>) => Promise<void>;
  nameOf: (id?: string | null) => string;
  avatarOf: (id?: string | null) => Profile | undefined;
}

const GOOD = "#2FB36B";
const BAD = "#E5484D";
const LANE = ["#7C5CFF", "#EC4899", "#0EA5E9", "#F59E0B", "#14B8A6", "#EF4444"];

const GEARS: { g: number; title: string; sub: string; icon: "walk" | "car-sport" | "rocket"; color: string }[] = [
  { g: 1, title: "1-я", sub: "+3 клетки, без риска", icon: "walk", color: "#2FB36B" },
  { g: 2, title: "2-я", sub: "+5, но 1 из 5 — занос", icon: "car-sport", color: "#F59E0B" },
  { g: 3, title: "3-я", sub: "+8, но почти 1 из 2 — вылет", icon: "rocket", color: "#E5484D" },
];

/** Одна дорожка: машинка плавно едет к своей отметке. */
const Lane: React.FC<{ id: string; idx: number; pos: number; len: number; me: boolean; name: string; avatar?: string | null }> = ({ id, idx, pos, len, me, name, avatar }) => {
  const { c } = useTheme();
  const [w, setW] = useState(0);
  const x = useRef(new Animated.Value(0)).current;
  const frac = Math.min(1, pos / len);
  useEffect(() => {
    Animated.timing(x, { toValue: frac, duration: 900, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
  }, [frac]);
  const color = LANE[idx % LANE.length];
  const size = 34;
  return (
    <View style={styles.laneRow}>
      <View style={[styles.lane, { backgroundColor: c.surfaceAlt }]} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
        <View style={[styles.flag, { backgroundColor: c.border }]} />
        <Animated.View style={[styles.fillBar, { backgroundColor: color + "33", width: x.interpolate({ inputRange: [0, 1], outputRange: [size / 2, Math.max(size / 2, w)] }) }]} />
        <Animated.View style={{ position: "absolute", left: 0, top: 3, transform: [{ translateX: x.interpolate({ inputRange: [0, 1], outputRange: [0, Math.max(0, w - size)] }) }] }}>
          <View style={{ borderWidth: 2, borderColor: color, borderRadius: size / 2 }}>
            <Avatar url={avatar} name={name} size={size - 4} />
          </View>
        </Animated.View>
      </View>
      <View style={{ width: 56, alignItems: "flex-end" }}>
        <Text allowFontScaling={false} style={{ color: me ? c.accent : c.text, fontWeight: "800", fontSize: 14 }}>
          {Math.min(pos, len)}/{len}
        </Text>
      </View>
    </View>
  );
};

/**
 * Гонки: каждый заезд все одновременно выбирают передачу, а сервер бросает кубик риска.
 * Чужой выбор виден только после заезда.
 */
export const RaceArena: React.FC<Props> = ({ game, myId, busy, run, nameOf, avatarOf }) => {
  const { c } = useTheme();
  const s = game.state || {};
  const players: string[] = Array.isArray(s.players) ? s.players : [];
  const pos: number[] = Array.isArray(s.pos) ? s.pos : [];
  const nit: number[] = Array.isArray(s.nit) ? s.nit : [];
  const got: string[] = Array.isArray(s.got) ? s.got : [];
  const ph = s.ph as string | undefined;
  const rn = Number(s.rn) || 1;
  const len = Number(s.len) || 40;
  const secs = Number(s.secs) || 12;
  const t0 = Number(s.t0) || 0;
  const nxt = Number(s.nxt) || 0;
  const show = s.show as { g?: Record<string, number>; d?: Record<string, number>; ev?: Record<string, string>; n?: string[] } | undefined;
  const live = game.status === "playing";
  const myIdx = myId ? players.indexOf(myId) : -1;
  const iAmPlayer = myIdx >= 0;
  const myNitro = iAmPlayer && nit[myIdx] === 1;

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

  const [retry, setRetry] = useState(0);
  useEffect(() => setRetry(0), [game.move_no]);
  useEffect(() => {
    if (!live || !iAmPlayer || retry > 40) return;
    const due = ph === "pick" ? t0 + secs * 1000 + 1600 : ph === "show" ? nxt + 200 : 0;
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
  }, [live, iAmPlayer, ph, rn, t0, nxt, game.id, game.move_no, secs, retry]);

  // выбранная передача и нитро на экране (сервер скрывает чужой выбор, да и наш, пока заезд не кончится)
  const [pick, setPick] = useState<{ rn: number; g: number; n: boolean } | null>(null);
  const [nitroOn, setNitroOn] = useState(false);
  useEffect(() => setNitroOn(false), [rn]);
  const myPick = pick && pick.rn === rn ? pick : null;
  const iPicked = !!myPick || (!!myId && got.includes(myId));

  if (ph !== "pick" && ph !== "show") return null;
  const left = ph === "pick" ? Math.max(0, t0 + secs * 1000 - srvNow()) : 0;
  const leftSec = Math.ceil(left / 1000);
  const nextIn = ph === "show" && live ? Math.max(0, Math.ceil((nxt - srvNow()) / 1000)) : 0;
  const canPick = live && iAmPlayer && ph === "pick" && !iPicked && !busy && left > 0;

  const choose = (g: number) => {
    if (!canPick) return;
    hapticTap();
    const n = nitroOn && myNitro;
    setPick({ rn, g, n });
    run(() => api.gameMove(game.id, { act: "pick", g, n }));
  };

  const evText = (id: string) => {
    const ev = show?.ev?.[id];
    const g = show?.g?.[id] || 0;
    const d = show?.d?.[id] ?? 0;
    if (ev === "idle") return { text: "не успел: +3", color: c.textMuted };
    if (ev === "crash") return { text: `вылет${show?.n?.includes(id) ? ", нитро сгорело" : ""}`, color: BAD };
    if (ev === "slip") return { text: `занос: +${d}`, color: "#F59E0B" };
    return { text: `${g}-я: +${d}${show?.n?.includes(id) ? " с нитро" : ""}`, color: GOOD };
  };

  const order = players.map((id, k) => ({ id, k, p: Number(pos[k]) || 0 })).sort((a, b) => b.p - a.p);

  return (
    <View style={styles.wrap}>
      <View style={styles.head}>
        <Text maxFontSizeMultiplier={1.2} style={{ color: c.textSecondary, fontWeight: "700", fontSize: 14 }}>
          Заезд {rn}
        </Text>
        <Text maxFontSizeMultiplier={1.2} style={{ color: c.textMuted, fontSize: 13 }}>
          Финиш: {len} клеток
        </Text>
      </View>

      <View style={{ gap: 8 }}>
        {players.map((id, k) => (
          <Lane key={id} id={id} idx={k} pos={Number(pos[k]) || 0} len={len} me={id === myId} name={nameOf(id)} avatar={avatarOf(id)?.avatar_url} />
        ))}
      </View>

      {ph === "pick" ? (
        <View style={{ marginTop: 16 }}>
          <View style={styles.timerRow}>
            <View style={[styles.track, { backgroundColor: c.surfaceAlt }]}>
              <View style={[styles.fill, { width: `${Math.min(100, (left / (secs * 1000)) * 100)}%`, backgroundColor: leftSec <= 4 ? c.danger : c.accent }]} />
            </View>
            <Text allowFontScaling={false} style={{ color: leftSec <= 4 ? c.danger : c.textSecondary, fontWeight: "800", fontSize: 15, width: 26, textAlign: "right" }}>
              {leftSec}
            </Text>
          </View>
          {iAmPlayer ? (
            <>
              <View style={{ gap: 8, marginTop: 10 }}>
                {GEARS.map((gr) => {
                  const chosen = myPick?.g === gr.g;
                  return (
                    <PressableScale
                      key={gr.g}
                      onPress={() => choose(gr.g)}
                      disabled={!canPick}
                      scaleTo={0.98}
                      accessibilityLabel={`${gr.title} передача: ${gr.sub}`}
                      style={[styles.gear, { backgroundColor: chosen ? gr.color + "26" : c.surfaceAlt, borderColor: chosen ? gr.color : "transparent", opacity: iPicked && !chosen ? 0.5 : 1 }]}
                    >
                      <View style={[styles.gearIcon, { backgroundColor: gr.color }]}>
                        <Ionicons name={gr.icon} size={22} color="#fff" />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text maxFontSizeMultiplier={1.2} style={{ color: c.text, fontWeight: "800", fontSize: 16 }}>
                          {gr.title} передача
                        </Text>
                        <Text maxFontSizeMultiplier={1.2} style={{ color: c.textSecondary, fontSize: 13 }}>
                          {gr.sub}
                        </Text>
                      </View>
                    </PressableScale>
                  );
                })}
              </View>
              <PressableScale
                onPress={() => {
                  hapticTap();
                  setNitroOn((v) => !v);
                }}
                disabled={!myNitro || iPicked}
                scaleTo={0.97}
                accessibilityLabel="Нитро"
                style={[styles.nitro, { borderColor: nitroOn && myNitro ? "#3B82F6" : c.border, backgroundColor: nitroOn && myNitro ? "rgba(59,130,246,0.16)" : "transparent", opacity: myNitro ? 1 : 0.45 }]}
              >
                <Ionicons name="flash" size={18} color={myNitro ? "#3B82F6" : c.textMuted} />
                <Text maxFontSizeMultiplier={1.2} style={{ color: myNitro ? c.text : c.textMuted, fontWeight: "700", fontSize: 14 }}>
                  {myNitro ? (nitroOn ? "Нитро включено: +3 к удачному заезду" : "Включить нитро (один раз за гонку)") : "Нитро уже потрачено"}
                </Text>
              </PressableScale>
              <Text maxFontSizeMultiplier={1.2} style={{ color: c.textSecondary, fontWeight: "600", fontSize: 14, textAlign: "center", marginTop: 12 }}>
                {iPicked ? `Выбор сделан · готовы ${Math.max(got.length, myPick && !(myId && got.includes(myId)) ? got.length + 1 : 0)} из ${players.length}` : left <= 0 ? "Время вышло, подводим итог…" : "Выберите передачу"}
              </Text>
            </>
          ) : (
            <Text maxFontSizeMultiplier={1.2} style={{ color: c.textSecondary, textAlign: "center", marginTop: 12 }}>
              Выбрали {got.length} из {players.length}
            </Text>
          )}
        </View>
      ) : (
        <View style={[styles.board, { backgroundColor: c.surfaceAlt }]}>
          <Text maxFontSizeMultiplier={1.2} style={{ color: c.textSecondary, fontWeight: "700", fontSize: 13, marginBottom: 6 }}>
            {game.status === "finished" ? "Итоги гонки" : `Итоги заезда${live ? ` · дальше через ${nextIn}` : ""}`}
          </Text>
          {order.map((o, rank) => {
            const ev = evText(o.id);
            return (
              <View key={o.id} style={styles.row}>
                <Text allowFontScaling={false} style={{ color: rank === 0 ? c.accent : c.textMuted, fontWeight: "800", width: 20, textAlign: "center" }}>
                  {rank + 1}
                </Text>
                <Avatar url={avatarOf(o.id)?.avatar_url} name={nameOf(o.id)} size={26} />
                <Text maxFontSizeMultiplier={1.2} numberOfLines={1} style={{ color: c.text, fontWeight: o.id === myId ? "800" : "600", fontSize: 15, flex: 1 }}>
                  {o.id === myId ? "Вы" : nameOf(o.id)}
                </Text>
                <Text maxFontSizeMultiplier={1.2} style={{ color: ev.color, fontWeight: "700", fontSize: 13 }}>
                  {ev.text}
                </Text>
              </View>
            );
          })}
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: { alignSelf: "stretch", paddingHorizontal: 4 },
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 10 },
  laneRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  lane: { flex: 1, height: 40, borderRadius: 20, overflow: "hidden", justifyContent: "center" },
  flag: { position: "absolute", right: 6, top: 6, bottom: 6, width: 3, borderRadius: 2 },
  fillBar: { position: "absolute", left: 0, top: 0, bottom: 0, borderRadius: 20 },
  timerRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  track: { flex: 1, height: 8, borderRadius: 4, overflow: "hidden" },
  fill: { height: 8, borderRadius: 4 },
  gear: { flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 16, borderWidth: 2, padding: 10 },
  gearIcon: { width: 42, height: 42, borderRadius: 21, alignItems: "center", justifyContent: "center" },
  nitro: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, height: 46, borderRadius: 14, borderWidth: 1.5, marginTop: 10, paddingHorizontal: 10 },
  board: { alignSelf: "stretch", borderRadius: 16, padding: 14, marginTop: 16 },
  row: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 5 },
});
