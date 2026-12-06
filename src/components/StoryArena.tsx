import React, { useEffect, useRef, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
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

/**
 * Кооперативное приключение: в каждой сцене команда голосует, что делать. Решает большинство,
 * последствия считает сервер. Здоровье общее: кончилось здоровье или история свернула не туда, проигрывают все вместе.
 */
export const StoryArena: React.FC<Props> = ({ game, myId, busy, run, nameOf, avatarOf }) => {
  const { c } = useTheme();
  const s = game.state || {};
  const players: string[] = Array.isArray(s.players) ? s.players : [];
  const votes: Record<string, number> = s.votes && typeof s.votes === "object" ? s.votes : {};
  const scene = s.scene as { t?: string; o?: string[] } | undefined;
  const ph = s.ph as string | undefined;
  const rn = Number(s.rn) || 1;
  const hp = Number(s.hp) || 0;
  const hpMax = Number(s.hpmax) || 8;
  const secs = Number(s.secs) || 45;
  const t0 = Number(s.t0) || 0;
  const nxt = Number(s.nxt) || 0;
  const show = s.show as { pick?: number; r?: string; hp?: number; alt?: boolean; tally?: number[] } | undefined;
  const live = game.status === "playing";
  const iAmPlayer = !!myId && players.includes(myId);
  const myVote = myId && typeof votes[myId] === "number" ? votes[myId] : null;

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
    const due = ph === "vote" ? t0 + secs * 1000 + 1600 : ph === "show" ? nxt + 200 : 0;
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

  // мой голос на экране сразу, не дожидаясь ответа сервера
  const [mine, setMine] = useState<{ rn: number; i: number } | null>(null);
  const shownVote = myVote !== null ? myVote : mine && mine.rn === rn ? mine.i : null;

  if (!scene || !ph) return null;
  const options = Array.isArray(scene.o) ? scene.o : [];
  const left = ph === "vote" ? Math.max(0, t0 + secs * 1000 - srvNow()) : 0;
  const leftSec = Math.ceil(left / 1000);
  const nextIn = ph === "show" && live ? Math.max(0, Math.ceil((nxt - srvNow()) / 1000)) : 0;
  const canVote = live && iAmPlayer && ph === "vote" && !busy && left > 0;
  const outcome = s.outcome as string | undefined;

  const vote = (i: number) => {
    if (!canVote) return;
    hapticTap();
    setMine({ rn, i });
    run(() => api.gameMove(game.id, { act: "vote", i }));
  };
  const votersOf = (i: number) => players.filter((id) => votes[id] === i);

  const chosenLabel = show && typeof show.pick === "number" ? options[show.pick] : undefined;

  return (
    <View style={styles.wrap}>
      <View style={styles.head}>
        <Text maxFontSizeMultiplier={1.2} numberOfLines={1} style={{ color: c.textSecondary, fontWeight: "700", fontSize: 14, flex: 1 }}>
          {s.title ? `${s.title} · ` : ""}сцена {rn}
        </Text>
        <View style={styles.hearts}>
          {Array.from({ length: hpMax }, (_, k) => (
            <Ionicons key={k} name={k < hp ? "heart" : "heart-outline"} size={16} color={k < hp ? BAD : c.textMuted} />
          ))}
        </View>
      </View>

      {ph === "vote" && (
        <View style={styles.timerRow}>
          <View style={[styles.track, { backgroundColor: c.surfaceAlt }]}>
            <View style={[styles.fill, { width: `${Math.min(100, (left / (secs * 1000)) * 100)}%`, backgroundColor: leftSec <= 8 ? c.danger : c.accent }]} />
          </View>
          <Text allowFontScaling={false} style={{ color: leftSec <= 8 ? c.danger : c.textSecondary, fontWeight: "800", fontSize: 15, width: 30, textAlign: "right" }}>
            {leftSec}
          </Text>
        </View>
      )}

      {ph === "show" && (
        <View style={[styles.result, { backgroundColor: c.surfaceAlt }]}>
          {!!chosenLabel && (
            <Text maxFontSizeMultiplier={1.2} style={{ color: c.textSecondary, fontSize: 13, fontWeight: "700" }}>
              Команда выбрала: {chosenLabel}
            </Text>
          )}
          {!!show?.r && (
            <Text maxFontSizeMultiplier={1.25} style={{ color: c.text, fontSize: 18, lineHeight: 26, fontWeight: "600", marginTop: 8 }}>
              {show.r}
            </Text>
          )}
          <View style={styles.chips}>
            {typeof show?.hp === "number" && show.hp !== 0 && (
              <View style={[styles.chip, { backgroundColor: show.hp > 0 ? "rgba(47,179,107,0.16)" : "rgba(229,72,77,0.14)" }]}>
                <Ionicons name="heart" size={14} color={show.hp > 0 ? GOOD : BAD} />
                <Text style={{ color: show.hp > 0 ? GOOD : BAD, fontWeight: "800", fontSize: 13 }}>
                  {show.hp > 0 ? `+${show.hp}` : `−${-show.hp}`}
                </Text>
              </View>
            )}
            {!!show?.alt && (
              <View style={[styles.chip, { backgroundColor: c.accentSoft }]}>
                <Ionicons name="dice" size={14} color={c.accent} />
                <Text style={{ color: c.accent, fontWeight: "700", fontSize: 13 }}>Вмешался случай</Text>
              </View>
            )}
          </View>
          {live && (
            <Text maxFontSizeMultiplier={1.2} style={{ color: c.textMuted, fontSize: 13, marginTop: 10 }}>
              Дальше через {nextIn}
            </Text>
          )}
        </View>
      )}

      {ph === "end" && (
        <>
          {!!show?.r && (
            <View style={[styles.result, { backgroundColor: c.surfaceAlt, marginBottom: 12 }]}>
              {!!chosenLabel && (
                <Text maxFontSizeMultiplier={1.2} style={{ color: c.textSecondary, fontSize: 13, fontWeight: "700" }}>
                  Команда выбрала: {chosenLabel}
                </Text>
              )}
              <Text maxFontSizeMultiplier={1.25} style={{ color: c.text, fontSize: 16, lineHeight: 23, marginTop: 6 }}>
                {show.r}
              </Text>
            </View>
          )}
          <LinearGradient colors={outcome === "win" ? ["#16A34A", "#0F766E"] : ["#B91C1C", "#7F1D1D"]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.ending}>
            <Ionicons name={outcome === "win" ? "trophy" : "skull"} size={100} color="rgba(255,255,255,0.16)" style={styles.endingIcon} />
            <Text maxFontSizeMultiplier={1.2} style={{ color: "#fff", fontWeight: "800", fontSize: 20 }}>
              {outcome === "win" ? "Вы справились!" : "Не получилось"}
            </Text>
            <Text maxFontSizeMultiplier={1.25} style={{ color: "rgba(255,255,255,0.94)", fontSize: 15, lineHeight: 22, marginTop: 8 }}>
              {scene.t}
            </Text>
          </LinearGradient>
        </>
      )}

      {ph === "vote" && (
        <View style={[styles.sceneBox, { backgroundColor: c.surfaceAlt }]}>
          <Text maxFontSizeMultiplier={1.25} style={{ color: c.text, fontSize: 18, lineHeight: 26, fontWeight: "600" }}>
            {scene.t}
          </Text>
        </View>
      )}

      {ph === "vote" && (
        <View style={{ gap: 10 }}>
          {options.map((label, i) => {
            const who = votersOf(i);
            const mineNow = shownVote === i;
            return (
              <PressableScale
                key={i}
                onPress={() => vote(i)}
                disabled={!canVote}
                scaleTo={0.98}
                accessibilityLabel={`Вариант ${i + 1}: ${label}`}
                style={[styles.opt, { backgroundColor: mineNow ? c.accentSoft : c.surfaceAlt, borderColor: mineNow ? c.accent : "transparent", opacity: !canVote && !mineNow ? 0.7 : 1 }]}
              >
                <View style={[styles.num, { backgroundColor: mineNow ? c.accent : c.surface }]}>
                  <Text allowFontScaling={false} style={{ color: mineNow ? "#fff" : c.textSecondary, fontWeight: "800", fontSize: 14 }}>
                    {i + 1}
                  </Text>
                </View>
                <Text maxFontSizeMultiplier={1.25} style={{ color: c.text, fontWeight: "600", fontSize: 15.5, flex: 1 }}>
                  {label}
                </Text>
                {who.length > 0 && (
                  <View style={{ flexDirection: "row", marginLeft: 4 }}>
                    {who.map((id, k) => (
                      <View key={id} style={{ marginLeft: k === 0 ? 0 : -8 }}>
                        <Avatar url={avatarOf(id)?.avatar_url} name={nameOf(id)} size={24} />
                      </View>
                    ))}
                  </View>
                )}
              </PressableScale>
            );
          })}
        </View>
      )}

      {ph === "vote" && (
        <Text maxFontSizeMultiplier={1.2} style={{ color: c.textSecondary, fontWeight: "600", fontSize: 14, textAlign: "center", marginTop: 14 }}>
          {!iAmPlayer
            ? `Проголосовали ${Object.keys(votes).length} из ${players.length}`
            : left <= 0
            ? "Время вышло, подводим итог…"
            : shownVote !== null
            ? `Голос принят · проголосовали ${Math.max(Object.keys(votes).length, 1)} из ${players.length}. Можно передумать`
            : "Выберите, что делать. Решит большинство"}
        </Text>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: { alignSelf: "stretch", paddingHorizontal: 4 },
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 8, gap: 10 },
  hearts: { flexDirection: "row", gap: 2 },
  timerRow: { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 12 },
  track: { flex: 1, height: 8, borderRadius: 4, overflow: "hidden" },
  fill: { height: 8, borderRadius: 4 },
  sceneBox: { borderRadius: 18, padding: 18, marginBottom: 14 },
  result: { borderRadius: 18, padding: 16, marginBottom: 6 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 10 },
  chip: { flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  ending: { borderRadius: 22, padding: 18, overflow: "hidden" },
  endingIcon: { position: "absolute", right: -8, bottom: -14 },
  opt: { flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 14, borderWidth: 2, paddingVertical: 11, paddingHorizontal: 12, minHeight: 54 },
  num: { width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center" },
});
