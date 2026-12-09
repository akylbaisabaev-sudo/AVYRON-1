import React, { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { GameKind, GameStat, LeaderRow, TourneyMatchMine } from "../types";
import { useTheme } from "../theme/ThemeContext";
import { useAuth } from "../context/AuthContext";
import { BottomSheet } from "./BottomSheet";
import { PressableScale } from "./PressableScale";
import { Avatar } from "./Avatar";
import { GameIcon } from "./GameIcon";
import { TournamentPanel } from "./TournamentPanel";
import * as api from "../lib/api";
import { GAMES, gameMeta } from "../lib/games";
import { ACHIEVEMENTS, isRatedKind, ratingTitle, RATED_KINDS } from "../lib/gameStats";
import { FONT_DISPLAY } from "../lib/anim";
import { hapticTap } from "../lib/haptics";

interface Props {
  visible: boolean;
  onClose: () => void;
  /** сыграть партию соревнования: окно игры открывает родитель, когда эта шторка закроется */
  onOpenGame?: (m: TourneyMatchMine) => void;
}

type Tab = "season" | "me" | "top";
type Board = "all" | GameKind;

const BOARDS: { key: Board; label: string }[] = [{ key: "all", label: "Все игры" }, ...RATED_KINDS.map((k) => ({ key: k as Board, label: gameMeta(k).title }))];

const winsWord = (n: number) => (n % 10 === 1 && n % 100 !== 11 ? "победа" : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? "победы" : "побед");

/** «Рейтинг и достижения»: мои результаты по играм, значки и таблица лидеров. */
export const GameStatsSheet: React.FC<Props> = ({ visible, onClose, onOpenGame }) => {
  const { c } = useTheme();
  const { user } = useAuth();
  const [tab, setTab] = useState<Tab>("season");
  const [board, setBoard] = useState<Board>("all");
  const [stats, setStats] = useState<GameStat[]>([]);
  const [earned, setEarned] = useState<string[]>([]);
  const [rows, setRows] = useState<LeaderRow[]>([]);
  const [loadingMe, setLoadingMe] = useState(false);
  const [loadingTop, setLoadingTop] = useState(false);

  useEffect(() => {
    if (!visible || !user?.id) return;
    let alive = true;
    setLoadingMe(true);
    Promise.all([api.gameStatsOf([user.id]), api.gameAchievementsOf(user.id)])
      .then(([s, a]) => {
        if (!alive) return;
        setStats(s);
        setEarned(a);
      })
      .catch(() => null)
      .finally(() => alive && setLoadingMe(false));
    return () => {
      alive = false;
    };
  }, [visible, user?.id]);

  useEffect(() => {
    if (!visible || tab !== "top") return;
    let alive = true;
    setLoadingTop(true);
    api
      .gameLeaderboard(board === "all" ? null : board, 30)
      .then((r) => alive && setRows(r))
      .catch(() => alive && setRows([]))
      .finally(() => alive && setLoadingTop(false));
    return () => {
      alive = false;
    };
  }, [visible, tab, board]);

  const totals = useMemo(() => {
    let played = 0;
    let won = 0;
    let best = 0;
    for (const s of stats) {
      played += s.played;
      won += s.won;
      best = Math.max(best, s.best_streak);
    }
    return { played, won, best };
  }, [stats]);

  const byKind = (k: GameKind) => stats.find((s) => s.kind === k);
  const played = GAMES.filter((g) => g.ready && (byKind(g.kind)?.played || 0) > 0);

  const seg = (key: Tab, label: string) => {
    const on = tab === key;
    return (
      <PressableScale
        key={key}
        scaleTo={0.97}
        onPress={() => {
          hapticTap();
          setTab(key);
        }}
        accessibilityRole="button"
        accessibilityState={{ selected: on }}
        containerStyle={{ flex: 1 }}
        style={[styles.seg, { backgroundColor: on ? c.accent : "transparent" }]}
      >
        <Text style={{ color: on ? "#fff" : c.textSecondary, fontWeight: "700", fontSize: 14.5 }}>{label}</Text>
      </PressableScale>
    );
  };

  return (
    <BottomSheet visible={visible} onClose={onClose} heightRatio={0.92}>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Text maxFontSizeMultiplier={1.2} style={{ color: c.text, fontFamily: FONT_DISPLAY, fontSize: 26, lineHeight: 32 }}>
          Рейтинг и соревнования
        </Text>
        <View style={[styles.segWrap, { backgroundColor: c.surfaceAlt }]}>
          {seg("season", "Турнир")}
          {seg("me", "Результаты")}
          {seg("top", "Лидеры")}
        </View>

        {tab === "season" ? (
          <TournamentPanel active={visible} onOpenGame={onOpenGame} />
        ) : tab === "me" ? (
          <>
            <View style={styles.hero}>
              <LinearGradient colors={["#5B2FE8", "#3B5FEA", "#2F78E0"]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
              <Ionicons name="trophy" size={130} color="rgba(255,255,255,0.15)" style={{ position: "absolute", right: -10, top: -6 }} />
              <Text style={{ color: "rgba(255,255,255,0.8)", fontSize: 12, fontWeight: "800", letterSpacing: 0.6 }}>ВСЕГО</Text>
              <Text maxFontSizeMultiplier={1.2} style={{ color: "#fff", fontFamily: FONT_DISPLAY, fontSize: 34, lineHeight: 42, marginTop: 2 }}>
                {totals.won} {winsWord(totals.won)}
              </Text>
              <Text style={{ color: "rgba(255,255,255,0.9)", fontSize: 14, marginTop: 2 }}>
                Сыграно партий: {totals.played}
                {totals.best >= 2 ? `. Лучшая серия: ${totals.best}` : ""}
              </Text>
            </View>

            {loadingMe && stats.length === 0 ? (
              <ActivityIndicator color={c.accent} style={{ marginTop: 24 }} />
            ) : played.length === 0 ? (
              <Text style={{ color: c.textSecondary, fontSize: 14.5, lineHeight: 21, marginTop: 18 }}>
                Здесь появятся ваши результаты. Сыграйте партию в чате: рейтинг ведётся в шахматах, морском бое, крестиках-ноликах и бильярде.
              </Text>
            ) : (
              <>
                <Text style={[styles.section, { color: c.text, fontFamily: FONT_DISPLAY }]}>По играм</Text>
                <View style={{ gap: 10 }}>
                  {played.map((g) => {
                    const s = byKind(g.kind)!;
                    return (
                      <View key={g.kind} style={[styles.row, { backgroundColor: c.surfaceAlt }]}>
                        <LinearGradient colors={[g.color, g.color2]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.tile}>
                          <GameIcon meta={g} />
                        </LinearGradient>
                        <View style={{ flex: 1, marginLeft: 12 }}>
                          <Text maxFontSizeMultiplier={1.2} style={{ color: c.text, fontWeight: "700", fontSize: 15.5 }}>
                            {g.title}
                          </Text>
                          <Text maxFontSizeMultiplier={1.2} style={{ color: c.textSecondary, fontSize: 13, marginTop: 2 }}>
                            Побед {s.won} · поражений {s.lost}
                            {s.drawn > 0 ? ` · ничьих ${s.drawn}` : ""}
                          </Text>
                        </View>
                        {isRatedKind(g.kind) && s.rating != null && (
                          <View style={{ alignItems: "flex-end" }}>
                            <Text maxFontSizeMultiplier={1.2} style={{ color: c.accent, fontFamily: FONT_DISPLAY, fontSize: 20 }}>
                              {s.rating}
                            </Text>
                            <Text style={{ color: c.textMuted, fontSize: 11.5 }}>{ratingTitle(s.rating)}</Text>
                          </View>
                        )}
                      </View>
                    );
                  })}
                </View>
              </>
            )}

            <View style={styles.sectionHead}>
              <Text style={[styles.section, { color: c.text, fontFamily: FONT_DISPLAY, marginTop: 0 }]}>Достижения</Text>
              <Text style={{ color: c.textSecondary, fontSize: 13 }}>
                {earned.filter((code) => ACHIEVEMENTS.some((a) => a.code === code)).length} из {ACHIEVEMENTS.length}
              </Text>
            </View>
            <View style={styles.grid}>
              {ACHIEVEMENTS.map((a) => {
                const got = earned.includes(a.code);
                return (
                  <View
                    key={a.code}
                    accessible
                    accessibilityLabel={`${a.title}. ${a.text}. ${got ? "Получено" : "Ещё не получено"}`}
                    style={[styles.ach, { backgroundColor: c.surfaceAlt, borderColor: got ? a.color : "transparent", opacity: got ? 1 : 0.62 }]}
                  >
                    <View style={[styles.achIcon, { backgroundColor: got ? a.color : c.border }]}>
                      <Ionicons name={got ? a.icon : "lock-closed"} size={22} color={got ? "#fff" : c.textMuted} />
                    </View>
                    <Text maxFontSizeMultiplier={1.15} numberOfLines={1} style={{ color: c.text, fontWeight: "700", fontSize: 14, marginTop: 8 }}>
                      {a.title}
                    </Text>
                    <Text maxFontSizeMultiplier={1.15} style={{ color: c.textSecondary, fontSize: 12, lineHeight: 16, marginTop: 2 }}>
                      {a.text}
                    </Text>
                  </View>
                );
              })}
            </View>
          </>
        ) : (
          <>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -20, marginTop: 14 }} contentContainerStyle={{ paddingHorizontal: 20, gap: 8 }}>
              {BOARDS.map((b) => {
                const on = board === b.key;
                return (
                  <PressableScale
                    key={b.key}
                    scaleTo={0.96}
                    onPress={() => {
                      hapticTap();
                      setBoard(b.key);
                    }}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                    style={[styles.chip, { backgroundColor: on ? c.accent : c.surfaceAlt }]}
                  >
                    <Text style={{ color: on ? "#fff" : c.textSecondary, fontWeight: "600", fontSize: 14 }}>{b.label}</Text>
                  </PressableScale>
                );
              })}
            </ScrollView>

            {loadingTop && rows.length === 0 ? (
              <ActivityIndicator color={c.accent} style={{ marginTop: 28 }} />
            ) : rows.length === 0 ? (
              <Text style={{ color: c.textSecondary, fontSize: 14.5, lineHeight: 21, marginTop: 22 }}>Пока никто не сыграл здесь. Станьте первым.</Text>
            ) : (
              <View style={{ gap: 8, marginTop: 14 }}>
                {rows.map((r) => {
                  const me = r.user_id === user?.id;
                  const medal = r.place === 1 ? "#F59E0B" : r.place === 2 ? "#94A3B8" : r.place === 3 ? "#C2410C" : null;
                  return (
                    <View key={r.user_id} style={[styles.leader, { backgroundColor: me ? c.accentSoft : c.surfaceAlt, borderColor: me ? c.accent : "transparent" }]}>
                      <View style={[styles.place, { backgroundColor: medal || "transparent" }]}>
                        <Text allowFontScaling={false} style={{ color: medal ? "#fff" : c.textMuted, fontWeight: "800", fontSize: 13 }}>
                          {r.place}
                        </Text>
                      </View>
                      <Avatar url={r.avatar_url} name={r.display_name} size={38} />
                      <View style={{ flex: 1, marginLeft: 10 }}>
                        <Text maxFontSizeMultiplier={1.2} numberOfLines={1} style={{ color: c.text, fontWeight: "700", fontSize: 15 }}>
                          {me ? "Вы" : r.display_name}
                        </Text>
                        <Text maxFontSizeMultiplier={1.2} numberOfLines={1} style={{ color: c.textSecondary, fontSize: 12.5 }}>
                          @{r.username} · партий {r.played}
                        </Text>
                      </View>
                      <Text maxFontSizeMultiplier={1.2} style={{ color: c.accent, fontFamily: FONT_DISPLAY, fontSize: 18 }}>
                        {r.rating != null ? r.rating : `${r.won}`}
                      </Text>
                      {r.rating == null && <Text style={{ color: c.textMuted, fontSize: 11.5, marginLeft: 4 }}>{winsWord(r.won)}</Text>}
                    </View>
                  );
                })}
              </View>
            )}
            <Text style={{ color: c.textMuted, fontSize: 12.5, lineHeight: 18, marginTop: 16 }}>
              В таблицу попадают те, кто уже сыграл хотя бы одну партию. Рейтинг считается по системе Эло, старт 1000.
            </Text>
          </>
        )}
      </ScrollView>
    </BottomSheet>
  );
};

const styles = StyleSheet.create({
  content: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 30 },
  segWrap: { flexDirection: "row", padding: 4, borderRadius: 16, marginTop: 16 },
  seg: { height: 40, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  hero: { borderRadius: 26, padding: 20, overflow: "hidden", marginTop: 16 },
  section: { fontSize: 17, marginTop: 24, marginBottom: 12 },
  sectionHead: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", marginTop: 26, marginBottom: 12 },
  row: { flexDirection: "row", alignItems: "center", padding: 12, borderRadius: 18 },
  tile: { width: 46, height: 46, borderRadius: 15, alignItems: "center", justifyContent: "center" },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  ach: { width: "48%", flexGrow: 1, padding: 12, borderRadius: 18, borderWidth: 1.5 },
  achIcon: { width: 44, height: 44, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  chip: { height: 40, paddingHorizontal: 16, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  leader: { flexDirection: "row", alignItems: "center", paddingVertical: 10, paddingHorizontal: 10, borderRadius: 16, borderWidth: 1.5 },
  place: { width: 28, height: 28, borderRadius: 14, alignItems: "center", justifyContent: "center", marginRight: 8 },
});
