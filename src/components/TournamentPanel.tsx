import React, { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import { PrizeStep, TourneyBracket, TourneyGame, TourneyGameInfo, TourneyInfo, TourneyKind, TourneyMatchMine, TourneyPrizeNote } from "../types";
import { useTheme } from "../theme/ThemeContext";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { Avatar } from "./Avatar";
import { BracketView } from "./BracketView";
import { PressableScale } from "./PressableScale";
import * as api from "../lib/api";
import { AVIX, avixText, leftText, planLines, prizeText, roundName, TOURNEY_KINDS, TOURNEY_MIN, TOURNEY_SIGNUP_DAYS } from "../lib/avix";
import { gameMeta } from "../lib/games";
import { FONT_DISPLAY } from "../lib/anim";
import { hapticHeavy, hapticTap } from "../lib/haptics";
import { formatClock, formatDayLabel, pluralRu } from "../lib/format";

/** Данные соревнования. Время считаем по часам сервера, чтобы неверные часы телефона ничего не сломали. */
export const useTourney = (active: boolean) => {
  const [info, setInfo] = useState<TourneyInfo | null>(null);
  const [loading, setLoading] = useState(false);
  const fetchedAt = useRef(0);
  const [, setTick] = useState(0);

  const apply = useCallback((r: TourneyInfo | null) => {
    if (!r) return;
    fetchedAt.current = Date.now();
    setInfo(r);
    // сервер сам уведомления не шлёт: просим его разослать то, что накопилось
    if (r.pending_notices > 0) api.tourneyPush();
  }, []);

  const reload = useCallback(async () => {
    const r = await api.tourneyCurrent().catch(() => null);
    apply(r);
    return r;
  }, [apply]);

  useEffect(() => {
    if (!active) return;
    let alive = true;
    setLoading(true);
    reload().finally(() => alive && setLoading(false));
    const tick = setInterval(() => setTick((x) => x + 1), 30000);
    const poll = setInterval(() => reload(), 60000);
    return () => {
      alive = false;
      clearInterval(tick);
      clearInterval(poll);
    };
  }, [active, reload]);

  /** «6 дн 4 ч», «3 ч 12 мин»: сколько осталось до срока */
  const left = (iso: string | null | undefined) => (info && iso ? leftText(iso, info.now, Date.now() - fetchedAt.current) : "");
  return { info, loading, reload, apply, left };
};

const medalColor = (place: number) => (place === 1 ? "#F59E0B" : place === 2 ? "#94A3B8" : place === 3 ? "#C2410C" : place === 5 ? "#64748B" : null);
const placeText = (n: number) => (n === 1 ? "1 место" : n === 2 ? "2 место" : n === 3 ? "3–4 место" : "5–8 место");
const gameTitle = (k: TourneyGame) => gameMeta(k).title;
const whenText = (iso: string | null | undefined) => (iso ? `${formatDayLabel(iso)}, ${formatClock(iso)}` : "");

/** Круглый значок игры: шахматный конь в наборе Ionicons отсутствует, поэтому для шахмат берём другой набор. */
const GameDot: React.FC<{ kind: TourneyGame; size: number }> = ({ kind, size }) => {
  const gm = gameMeta(kind);
  const icon = Math.round(size * 0.55);
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: gm.color, alignItems: "center", justifyContent: "center" }}>
      {kind === "chess" ? <MaterialCommunityIcons name="chess-knight" size={icon + 2} color="#fff" /> : <Ionicons name={gm.icon} size={icon} color="#fff" />}
    </View>
  );
};

/** Список призов по местам: «1 место: Premium на 30 дн + 1 000 Avix». Призы выдают в каждой игре отдельно. */
export const PrizeList: React.FC<{ plan: PrizeStep[] | null | undefined }> = ({ plan }) => {
  const { c } = useTheme();
  return (
    <View style={{ gap: 8 }}>
      {planLines(plan).map((l) => {
        const medal = medalColor(l.place);
        return (
          <View key={l.place} style={[styles.prizeRow, { backgroundColor: c.surfaceAlt }]}>
            <View style={[styles.medalPill, { backgroundColor: medal || c.surface }]}>
              <Text allowFontScaling={false} style={{ color: "#fff", fontWeight: "800", fontSize: 12.5 }}>
                {l.label}
              </Text>
            </View>
            <Text maxFontSizeMultiplier={1.2} style={{ color: c.text, fontWeight: "700", fontSize: 14.5, flex: 1, marginLeft: 12 }}>
              {l.text}
            </Text>
          </View>
        );
      })}
    </View>
  );
};

interface Props {
  active: boolean;
  /** открыть партию матча (окно игры показывает родитель: шторка к этому времени закрыта) */
  onOpenGame?: (m: TourneyMatchMine) => void;
}

/** Вкладка «Соревнование»: запись и выбор игры, повторный выбор, мой матч, сетка, призы и победители. */
export const TournamentPanel: React.FC<Props> = ({ active, onOpenGame }) => {
  const { c } = useTheme();
  const { user, refreshProfile } = useAuth();
  const { showToast } = useToast();
  const { info, loading, reload, apply, left } = useTourney(active);
  const [balance, setBalance] = useState<number | null>(null);
  const [won, setWon] = useState<TourneyPrizeNote[]>([]);
  const [busy, setBusy] = useState<TourneyGame | "leave" | null>(null);
  const [bracketGame, setBracketGame] = useState<TourneyGame | null>(null);
  const [bracket, setBracket] = useState<TourneyBracket | null>(null);
  const [bracketLoading, setBracketLoading] = useState(false);

  useEffect(() => {
    if (!active) return;
    let alive = true;
    api.avixBalance().then((b) => alive && setBalance(b));
    api.tourneyPrizesUnseen().then((list) => {
      if (!alive || list.length === 0) return;
      setWon(list);
      api.tourneyPrizesSeen();
      // Premium или Avix уже начислены сервером: подтягиваем свежий профиль
      refreshProfile().catch(() => null);
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  const playing = info?.status === "playing";
  const myGame = info?.my?.game_kind || null;
  const bracketsOpen = info?.games.filter((g) => g.bracket && g.bracket.status !== "cancelled") || [];
  // какую сетку показать: свою, а если её нет, первую
  const wantGame: TourneyGame | null = bracketGame && bracketsOpen.some((g) => g.kind === bracketGame) ? bracketGame : myGame && bracketsOpen.some((g) => g.kind === myGame) ? myGame : bracketsOpen[0]?.kind || null;
  const stamp = info ? `${info.id}-${info.my?.match?.id ?? 0}-${info.games.map((g) => g.bracket?.status).join()}` : "";

  useEffect(() => {
    if (!active || !playing || !wantGame) {
      setBracket(null);
      return;
    }
    let alive = true;
    setBracketLoading(true);
    api
      .tourneyBracket(wantGame)
      .then((b) => alive && setBracket(b))
      .finally(() => alive && setBracketLoading(false));
    return () => {
      alive = false;
    };
  }, [active, playing, wantGame, stamp]);

  const join = async (g: TourneyGame) => {
    if (busy) return;
    hapticTap();
    setBusy(g);
    try {
      apply(await api.tourneyJoin(g));
      showToast(`Вы участвуете: ${gameTitle(g)}`, "trophy");
    } catch (err: any) {
      showToast(err?.message || "Не получилось записаться", "alert-circle");
      reload();
    } finally {
      setBusy(null);
    }
  };

  const leave = async () => {
    if (busy) return;
    hapticHeavy();
    setBusy("leave");
    try {
      apply(await api.tourneyLeave());
      showToast("Вы больше не участвуете", "exit-outline");
    } catch (err: any) {
      showToast(err?.message || "Не получилось", "alert-circle");
    } finally {
      setBusy(null);
    }
  };

  if (loading && !info) return <ActivityIndicator color={c.accent} style={{ marginTop: 28 }} />;
  if (!info) {
    return (
      <Text style={{ color: c.textSecondary, fontSize: 14.5, lineHeight: 21, marginTop: 22 }}>
        Соревнования пока недоступны. Проверьте интернет и откройте раздел ещё раз.
      </Text>
    );
  }

  const kind: TourneyKind = info.kind || "biweek";
  const meta = TOURNEY_KINDS[kind];
  const status = info.status;
  const my = info.my;
  const total = info.games.reduce((s, g) => s + (g.bracket && g.bracket.status !== "playing" ? 0 : g.players), 0);
  const hours = info.round_hours || 48;
  const gameLeft = (g: TourneyGameInfo) => Math.max(0, info.min_players - g.players);
  const anyViable = info.games.some((g) => g.viable);

  const renderGameRow = (g: TourneyGameInfo) => {
    const gm = gameMeta(g.kind);
    const mine = myGame === g.kind;
    const inRepick = status === "repick";
    const canPick = !inRepick || (!!my && my.orphan && (g.viable || !anyViable));
    const dead = inRepick && !g.viable && anyViable;
    const pct = Math.min(1, g.players / info.min_players);
    let label = "Участвовать";
    let tone: "go" | "mine" | "off" = "go";
    if (mine && inRepick && my?.orphan) {
      label = "Ваша игра отменена";
      tone = "off";
    } else if (mine) {
      label = inRepick ? "Ваша игра" : "Вы участвуете";
      tone = "mine";
    } else if (dead) {
      label = "Не состоится";
      tone = "off";
    } else if (!canPick) {
      label = inRepick && !my ? "Запись закрыта" : "Нельзя менять";
      tone = "off";
    } else if (myGame) {
      label = "Выбрать эту";
    }
    return (
      <View key={g.kind} style={[styles.gameRow, { backgroundColor: c.surfaceAlt, borderColor: mine ? c.accent : "transparent", opacity: dead ? 0.7 : 1 }]}>
        <View style={{ flexDirection: "row", alignItems: "center" }}>
          <GameDot kind={g.kind} size={42} />
          <View style={{ flex: 1, marginLeft: 12 }}>
            <Text maxFontSizeMultiplier={1.2} style={{ color: c.text, fontWeight: "800", fontSize: 15.5 }}>
              {gm.title}
            </Text>
            <Text maxFontSizeMultiplier={1.2} style={{ color: g.viable ? "#16A34A" : dead ? c.danger : c.textSecondary, fontSize: 12.5, marginTop: 1 }}>
              {g.viable
                ? `Состоится: ${g.players} ${pluralRu(g.players, "участник", "участника", "участников")}`
                : dead
                  ? `Отменена: ${g.players} из ${info.min_players}`
                  : `${g.players} из ${info.min_players}: нужно ещё ${gameLeft(g)}`}
            </Text>
          </View>
        </View>
        <View style={[styles.bar, { backgroundColor: c.surface }]}>
          <View style={[styles.barFill, { width: `${Math.round(pct * 100)}%`, backgroundColor: g.viable ? "#16A34A" : gm.color }]} />
        </View>
        <PressableScale
          onPress={() => join(g.kind)}
          disabled={tone !== "go" || !!busy}
          scaleTo={0.98}
          containerStyle={{ marginTop: 10 }}
          accessibilityRole="button"
          accessibilityLabel={`${label}: ${gm.title}`}
          style={[styles.joinBtn, { backgroundColor: tone === "go" ? c.accent : tone === "mine" ? c.accentSoft : c.surface }]}
        >
          {busy === g.kind ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <View style={{ flexDirection: "row", alignItems: "center" }}>
              {tone === "mine" && <Ionicons name="checkmark-circle" size={17} color={c.accent} style={{ marginRight: 6 }} />}
              <Text maxFontSizeMultiplier={1.2} style={{ color: tone === "go" ? "#fff" : tone === "mine" ? c.accent : c.textMuted, fontWeight: "800", fontSize: 14.5 }}>
                {label}
              </Text>
            </View>
          )}
        </PressableScale>
      </View>
    );
  };

  const m = my?.match || null;
  const lastKind = info.last ? TOURNEY_KINDS[info.last.kind] : null;

  return (
    <>
      {won.map((w) => (
        <View key={`${w.tournament_id}`} style={[styles.congrats, { backgroundColor: c.accentSoft, borderColor: c.accent }]}>
          <Ionicons name="trophy" size={26} color="#F59E0B" />
          <View style={{ flex: 1, marginLeft: 12 }}>
            <Text maxFontSizeMultiplier={1.2} style={{ color: c.text, fontWeight: "800", fontSize: 15.5 }}>
              {gameTitle(w.game_kind)}: {placeText(w.place)}!
            </Text>
            <Text maxFontSizeMultiplier={1.2} style={{ color: c.textSecondary, fontSize: 13.5, marginTop: 2 }}>
              Ваш приз: {prizeText(w)}. Он уже на вашем аккаунте.
            </Text>
          </View>
        </View>
      ))}

      {/* ───── шапка ───── */}
      {info.active && status ? (
        <View style={styles.hero}>
          <LinearGradient colors={meta.colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
          <Ionicons name="trophy" size={130} color="rgba(255,255,255,0.18)" style={{ position: "absolute", right: -8, top: -6 }} />
          <Text style={styles.heroKicker}>
            {kind === "month" ? "МЕСЯЧНОЕ" : "ДВУХНЕДЕЛЬНОЕ"} СОРЕВНОВАНИЕ №{info.id} · ВЕСЬ МИР
          </Text>
          <Text maxFontSizeMultiplier={1.2} style={styles.heroTitle}>
            {status === "signup" ? `Запись: ещё ${left(info.signup_ends_at)}` : status === "repick" ? `Выбор: ещё ${left(info.repick_ends_at)}` : "Турнир идёт"}
          </Text>
          <Text maxFontSizeMultiplier={1.2} style={styles.heroText}>
            {status === "signup"
              ? `Выберите одну игру и нажмите «Участвовать». Потом турнир на вылет: на партию ${hours} ч. Запись закончится ${whenText(info.signup_ends_at)}.`
              : status === "repick"
                ? `Игры, где не набралось ${info.min_players} человек, отменены. Их участники выбирают другую игру из тех, что состоятся. Старт ${whenText(info.repick_ends_at)}.`
                : `Проиграли — выбываете. Победа даёт путь к финалу и призу. На партию ${hours} ч: не успели — проигрыш.`}
          </Text>
          {status === "signup" && (
            <Text style={[styles.heroText, { marginTop: 6, fontWeight: "700" }]}>
              Уже записались: {total} {pluralRu(total, "человек", "человека", "человек")}
            </Text>
          )}
        </View>
      ) : (
        <View style={styles.hero}>
          <LinearGradient colors={["#475569", "#6D28D9"]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
          <Ionicons name="trophy" size={130} color="rgba(255,255,255,0.14)" style={{ position: "absolute", right: -8, top: -6 }} />
          <Text style={styles.heroKicker}>СОРЕВНОВАНИЯ AVYRON · ВЕСЬ МИР</Text>
          <Text maxFontSizeMultiplier={1.2} style={styles.heroTitle}>
            Скоро новое
          </Text>
          <Text maxFontSizeMultiplier={1.2} style={styles.heroText}>
            Команда AVYRON объявит следующее. Сначала {TOURNEY_SIGNUP_DAYS} дней запись: вы выберете игру. Потом турнир на вылет по олимпийской системе, а призы получат лучшие в каждой игре.
          </Text>
        </View>
      )}

      {/* ───── что со мной ───── */}
      {info.active && status === "repick" && my?.orphan && (
        <View style={[styles.note, { backgroundColor: "rgba(245,158,11,0.14)", borderColor: "#F59E0B", borderWidth: 1.5 }]}>
          <Ionicons name="alert-circle" size={22} color="#F59E0B" />
          <Text maxFontSizeMultiplier={1.2} style={{ color: c.text, fontSize: 14, lineHeight: 20, marginLeft: 10, flex: 1 }}>
            «{gameTitle(my.game_kind)}» не состоится: записалось меньше {info.min_players} человек. Выберите другую игру из тех, что состоятся, пока идёт выбор.
          </Text>
        </View>
      )}
      {info.active && status === "repick" && !my && (
        <View style={[styles.note, { backgroundColor: c.surfaceAlt }]}>
          <Ionicons name="lock-closed-outline" size={20} color={c.textMuted} />
          <Text maxFontSizeMultiplier={1.2} style={{ color: c.textSecondary, fontSize: 13.5, lineHeight: 19, marginLeft: 10, flex: 1 }}>
            Запись уже закрыта. В следующем соревновании запишитесь вовремя.
          </Text>
        </View>
      )}

      {playing && (
        <View style={{ marginTop: 14 }}>
          {m ? (
            <View style={[styles.matchCard, { backgroundColor: c.surface, borderColor: c.accent }]}>
              <Text maxFontSizeMultiplier={1.2} style={{ color: c.accent, fontWeight: "800", fontSize: 12.5, letterSpacing: 0.4 }}>
                ВАШ МАТЧ · {gameTitle(m.game_kind).toUpperCase()} · {roundName(m.round, m.rounds).toUpperCase()}
              </Text>
              <View style={{ flexDirection: "row", alignItems: "center", marginTop: 10 }}>
                <Avatar url={m.opponent.avatar_url} name={m.opponent.display_name} size={44} />
                <View style={{ flex: 1, marginLeft: 12 }}>
                  <Text maxFontSizeMultiplier={1.2} numberOfLines={1} style={{ color: c.text, fontWeight: "800", fontSize: 16 }}>
                    {m.opponent.display_name}
                  </Text>
                  <Text maxFontSizeMultiplier={1.2} style={{ color: c.textSecondary, fontSize: 13, marginTop: 1 }}>
                    Осталось на партию: {left(m.deadline) || "меньше минуты"}
                  </Text>
                </View>
              </View>
              <PressableScale
                onPress={() => {
                  hapticTap();
                  onOpenGame?.(m);
                }}
                scaleTo={0.98}
                containerStyle={{ marginTop: 12 }}
                accessibilityRole="button"
                accessibilityLabel="Играть матч"
                style={[styles.joinBtn, { backgroundColor: c.accent }]}
              >
                <Text maxFontSizeMultiplier={1.2} style={{ color: "#fff", fontWeight: "800", fontSize: 15 }}>
                  Играть
                </Text>
              </PressableScale>
              <Text maxFontSizeMultiplier={1.2} style={{ color: c.textMuted, fontSize: 12.5, lineHeight: 17, marginTop: 8 }}>
                Партия также лежит карточкой в вашем личном чате с соперником. Ничья: переигровка с обменом сторон.
              </Text>
            </View>
          ) : my?.place ? (
            <View style={[styles.note, { backgroundColor: c.accentSoft, marginTop: 0 }]}>
              <Ionicons name="medal" size={22} color={medalColor(my.place) || c.accent} />
              <Text maxFontSizeMultiplier={1.2} style={{ color: c.text, fontSize: 14.5, fontWeight: "700", marginLeft: 10, flex: 1 }}>
                {gameTitle(my.game_kind)}: вы заняли {placeText(my.place)}. Приз уже у вас.
              </Text>
            </View>
          ) : my?.waiting ? (
            <View style={[styles.note, { backgroundColor: c.surfaceAlt, marginTop: 0 }]}>
              <Ionicons name="hourglass-outline" size={22} color={c.accent} />
              <Text maxFontSizeMultiplier={1.2} style={{ color: c.text, fontSize: 14, lineHeight: 20, marginLeft: 10, flex: 1 }}>
                Вы прошли дальше. Ждём соперника из соседней пары, матч начнётся сам, и придёт уведомление.
              </Text>
            </View>
          ) : my ? (
            <View style={[styles.note, { backgroundColor: c.surfaceAlt, marginTop: 0 }]}>
              <Ionicons name="flag-outline" size={22} color={c.textMuted} />
              <Text maxFontSizeMultiplier={1.2} style={{ color: c.textSecondary, fontSize: 14, lineHeight: 20, marginLeft: 10, flex: 1 }}>
                Вы выбыли из турнира. Сетку можно смотреть ниже, а в следующий раз получится лучше.
              </Text>
            </View>
          ) : (
            <View style={[styles.note, { backgroundColor: c.surfaceAlt, marginTop: 0 }]}>
              <Ionicons name="eye-outline" size={22} color={c.textMuted} />
              <Text maxFontSizeMultiplier={1.2} style={{ color: c.textSecondary, fontSize: 14, lineHeight: 20, marginLeft: 10, flex: 1 }}>
                Вы не участвуете в этом соревновании, но сетку смотреть можно.
              </Text>
            </View>
          )}
        </View>
      )}

      {/* ───── выбор игры ───── */}
      {info.active && (status === "signup" || status === "repick") && (
        <>
          <Text style={[styles.section, { color: c.text, fontFamily: FONT_DISPLAY }]}>{status === "signup" ? "В какой игре соревноваться" : "Игры, которые состоятся"}</Text>
          <View style={{ gap: 10 }}>{info.games.map(renderGameRow)}</View>
          <Text maxFontSizeMultiplier={1.2} style={{ color: c.textMuted, fontSize: 12.5, lineHeight: 18, marginTop: 10 }}>
            Играть можно только в одной игре. Если к концу записи в игре не наберётся {info.min_players} человек, её отменят, а участникам дадут сутки выбрать другую.
          </Text>
          {!!my && (
            <PressableScale onPress={leave} disabled={!!busy} scaleTo={0.98} containerStyle={{ marginTop: 10 }} style={[styles.joinBtn, { backgroundColor: c.surfaceAlt }]}>
              {busy === "leave" ? (
                <ActivityIndicator color={c.danger} />
              ) : (
                <Text maxFontSizeMultiplier={1.2} style={{ color: c.danger, fontWeight: "700", fontSize: 14.5 }}>
                  Отказаться от участия
                </Text>
              )}
            </PressableScale>
          )}
        </>
      )}

      {/* ───── сетка ───── */}
      {playing && (
        <>
          <Text style={[styles.section, { color: c.text, fontFamily: FONT_DISPLAY }]}>Сетка</Text>
          {bracketsOpen.length > 1 && (
            <View style={styles.chips}>
              {bracketsOpen.map((g) => {
                const on = wantGame === g.kind;
                return (
                  <PressableScale
                    key={g.kind}
                    scaleTo={0.96}
                    onPress={() => {
                      hapticTap();
                      setBracketGame(g.kind);
                    }}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                    style={[styles.chip, { backgroundColor: on ? c.accent : c.surfaceAlt }]}
                  >
                    <Text maxFontSizeMultiplier={1.2} style={{ color: on ? "#fff" : c.textSecondary, fontWeight: "700", fontSize: 13.5 }}>
                      {gameTitle(g.kind)}
                    </Text>
                  </PressableScale>
                );
              })}
            </View>
          )}
          {bracketLoading && !bracket ? (
            <ActivityIndicator color={c.accent} style={{ marginTop: 16 }} />
          ) : bracket ? (
            <>
              <Text maxFontSizeMultiplier={1.2} style={{ color: c.textSecondary, fontSize: 13, marginBottom: 10 }}>
                {gameTitle(bracket.game_kind)} · {bracket.players} {pluralRu(bracket.players, "участник", "участника", "участников")}
                {bracket.status === "done" ? " · турнир сыгран" : ""}
              </Text>
              <BracketView bracket={bracket} myId={user?.id} />
            </>
          ) : (
            <Text style={{ color: c.textSecondary, fontSize: 14, lineHeight: 20 }}>Сетка пока недоступна.</Text>
          )}
          {info.games.some((g) => g.bracket?.status === "cancelled") && (
            <Text maxFontSizeMultiplier={1.2} style={{ color: c.textMuted, fontSize: 12.5, lineHeight: 18, marginTop: 12 }}>
              Не состоялись из-за малого числа участников: {info.games.filter((g) => g.bracket?.status === "cancelled").map((g) => gameTitle(g.kind)).join(", ")}.
            </Text>
          )}
        </>
      )}

      {/* ───── призы ───── */}
      {info.active ? (
        <>
          <Text style={[styles.section, { color: c.text, fontFamily: FONT_DISPLAY }]}>Призы</Text>
          <Text maxFontSizeMultiplier={1.2} style={{ color: c.textSecondary, fontSize: 13, marginBottom: 10 }}>
            Свои призы в каждой игре, у каждой игры своя сетка.
          </Text>
          <PrizeList plan={info.plan} />
        </>
      ) : (
        (["biweek", "month"] as TourneyKind[]).map((k) => (
          <View key={k}>
            <Text style={[styles.section, { color: c.text, fontFamily: FONT_DISPLAY }]}>
              {TOURNEY_KINDS[k].title}
              <Text style={{ color: c.textMuted, fontSize: 13.5, fontFamily: undefined, fontWeight: "600" }}> · {info.hours[k]} ч на партию</Text>
            </Text>
            <PrizeList plan={info.plans[k]} />
          </View>
        ))
      )}

      <View style={[styles.note, { backgroundColor: c.surfaceAlt, marginTop: 12 }]}>
        <Ionicons name="diamond" size={20} color="#14B8A6" />
        <View style={{ marginLeft: 10, flex: 1 }}>
          <Text maxFontSizeMultiplier={1.2} style={{ color: c.text, fontSize: 14.5 }}>
            Ваш баланс: <Text style={{ fontWeight: "800" }}>{balance == null ? "—" : avixText(balance)}</Text>
          </Text>
          <Text maxFontSizeMultiplier={1.2} style={{ color: c.textMuted, fontSize: 12.5, marginTop: 2 }}>
            Обменять на Pro можно в разделе Premium
          </Text>
        </View>
      </View>

      {/* ───── победители прошлого ───── */}
      {info.last && info.last.champions.length > 0 && (
        <>
          <Text style={[styles.section, { color: c.text, fontFamily: FONT_DISPLAY }]}>
            Победители {lastKind ? `${lastKind.adj} соревнования` : "соревнования"} №{info.last.id}
          </Text>
          <View style={{ gap: 8 }}>
            {info.last.champions.map((r) => (
              <View key={r.game_kind} style={[styles.leader, { backgroundColor: c.surfaceAlt }]}>
                <View style={{ marginRight: 8 }}>
                  <GameDot kind={r.game_kind} size={26} />
                </View>
                <Avatar url={r.avatar_url} name={r.display_name} size={38} />
                <View style={{ flex: 1, marginLeft: 10 }}>
                  <Text maxFontSizeMultiplier={1.2} numberOfLines={1} style={{ color: c.text, fontWeight: "700", fontSize: 15 }}>
                    {r.user_id === user?.id ? "Вы" : r.display_name}
                  </Text>
                  <Text maxFontSizeMultiplier={1.2} numberOfLines={1} style={{ color: c.textSecondary, fontSize: 12.5 }}>
                    Чемпион: {gameTitle(r.game_kind)}
                  </Text>
                </View>
                <Ionicons name="trophy" size={20} color="#F59E0B" />
              </View>
            ))}
          </View>
        </>
      )}
      {info.last && info.last.status === "cancelled" && !info.active && (
        <Text maxFontSizeMultiplier={1.2} style={{ color: c.textMuted, fontSize: 12.5, lineHeight: 18, marginTop: 14 }}>
          Прошлое соревнование №{info.last.id} отменено{info.last.reason ? `: ${info.last.reason}` : ""}
        </Text>
      )}

      <Text style={[styles.section, { color: c.text, fontFamily: FONT_DISPLAY }]}>Как это работает</Text>
      <View style={{ gap: 6 }}>
        {[
          "Соревнование запускает команда AVYRON, оно общее для всех. Двухнедельное или месячное (призы побольше).",
          `Сначала ${TOURNEY_SIGNUP_DAYS} дней запись. Вы выбираете одну игру: шахматы, морской бой, крестики-нолики или бильярд.`,
          `Игра состоится, если в ней записалось не меньше ${TOURNEY_MIN} человек. Если нет, её участникам дают сутки выбрать другую из тех, что состоятся.`,
          "Дальше турнир на вылет: проиграли партию — выбыли. Если игроков не степень двойки, сильнейшие по рейтингу проходят первый круг без игры.",
          "Партия идёт в вашем личном чате с соперником. Не сыграли вовремя — проигрыш (кому ходить, тот и не успел). Ничья — переигровка, вторая ничья — жребий.",
          `Призы за 1, 2, 3–4 и 5–8 места выдаются сразу после финала. У каждой игры своя сетка и свои призы. ${AVIX} можно обменять на Pro в разделе Premium.`,
        ].map((t) => (
          <View key={t} style={{ flexDirection: "row" }}>
            <Text style={{ color: c.textMuted, fontSize: 14, lineHeight: 20, width: 16 }}>•</Text>
            <Text style={{ color: c.textSecondary, fontSize: 13.5, lineHeight: 20, flex: 1 }}>{t}</Text>
          </View>
        ))}
      </View>
    </>
  );
};

const styles = StyleSheet.create({
  hero: { borderRadius: 26, padding: 20, overflow: "hidden", marginTop: 16 },
  heroKicker: { color: "rgba(255,255,255,0.88)", fontSize: 12, fontWeight: "800", letterSpacing: 0.6 },
  heroTitle: { color: "#fff", fontFamily: FONT_DISPLAY, fontSize: 28, lineHeight: 36, marginTop: 4 },
  heroText: { color: "rgba(255,255,255,0.93)", fontSize: 14, lineHeight: 20, marginTop: 8 },
  congrats: { flexDirection: "row", alignItems: "center", padding: 14, borderRadius: 18, borderWidth: 1.5, marginTop: 16 },
  note: { flexDirection: "row", alignItems: "center", padding: 14, borderRadius: 16, marginTop: 14 },
  section: { fontSize: 17, marginTop: 24, marginBottom: 12 },
  gameRow: { borderRadius: 18, borderWidth: 1.5, padding: 14 },
  bar: { height: 6, borderRadius: 3, marginTop: 12, overflow: "hidden" },
  barFill: { height: 6, borderRadius: 3 },
  joinBtn: { minHeight: 46, borderRadius: 14, alignItems: "center", justifyContent: "center", paddingHorizontal: 14, paddingVertical: 9 },
  matchCard: { borderRadius: 20, borderWidth: 2, padding: 16 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 12 },
  chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 16 },
  leader: { flexDirection: "row", alignItems: "center", paddingVertical: 10, paddingHorizontal: 10, borderRadius: 16 },
  prizeRow: { flexDirection: "row", alignItems: "center", padding: 10, borderRadius: 16 },
  medalPill: { height: 30, borderRadius: 15, paddingHorizontal: 12, alignItems: "center", justifyContent: "center", minWidth: 84 },
});
