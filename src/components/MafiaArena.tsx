import React, { useEffect, useRef, useState } from "react";
import { Animated, StyleSheet, Text, View } from "react-native";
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
  /** выполнить действие на сервере и показать результат (общая обвязка окна игры) */
  run: (fn: () => Promise<Game>) => Promise<void>;
  nameOf: (id?: string | null) => string;
  avatarOf: (id?: string | null) => Profile | undefined;
}

const GOOD = "#2FB36B";
const BAD = "#E5484D";

type IconName = React.ComponentProps<typeof Ionicons>["name"];

const ROLES: Record<string, { name: string; color: string; icon: IconName; text: string }> = {
  mafia: { name: "Мафия", color: BAD, icon: "skull", text: "Ночью вы с напарниками выбираете, кого убрать. Днём притворяйтесь мирным." },
  doctor: { name: "Доктор", color: GOOD, icon: "medkit", text: "Каждую ночь вы спасаете одного игрока. Одного и того же два раза подряд нельзя." },
  sheriff: { name: "Шериф", color: "#3B82F6", icon: "shield-checkmark", text: "Каждую ночь вы проверяете одного игрока и узнаёте, мафия он или нет." },
  town: { name: "Мирный житель", color: "#8B93A7", icon: "people", text: "Ночью вы спите. Днём ищите мафию и голосуйте." },
};

const PHASE: Record<string, { colors: [string, string]; icon: IconName }> = {
  night: { colors: ["#181B45", "#3B2F8F"], icon: "moon" },
  dawn: { colors: ["#F59E0B", "#EF6A3A"], icon: "partly-sunny" },
  day: { colors: ["#2F78E0", "#5B9BFF"], icon: "sunny" },
  dusk: { colors: ["#7C3AED", "#DB2777"], icon: "hourglass" },
  end: { colors: ["#16A34A", "#0F766E"], icon: "trophy" },
};

/** Плавное появление блока при смене фазы. */
const FadeIn: React.FC<{ k: string; children: React.ReactNode }> = ({ k, children }) => {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    v.setValue(0);
    Animated.timing(v, { toValue: 1, duration: 320, useNativeDriver: true }).start();
  }, [k]);
  return <Animated.View style={{ opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }] }}>{children}</Animated.View>;
};

type PickMode = "mafia" | "doctor" | "sheriff" | "vote" | null;

/**
 * Мафия. Роли знает только сервер: у каждого игрока на телефоне лежит лишь его собственная роль.
 * Ночь и день идут по времени сервера, телефон показывает секундомер и по сигналу просит сервер перейти к следующей фазе.
 */
export const MafiaArena: React.FC<Props> = ({ game, myId, busy, run, nameOf, avatarOf }) => {
  const { c } = useTheme();
  const s = game.state || {};
  const players: string[] = Array.isArray(s.players) ? s.players : [];
  const dead: string[] = Array.isArray(s.dead) ? s.dead : [];
  const got: string[] = Array.isArray(s.got) ? s.got : [];
  const rev: Record<string, string> = s.rev && typeof s.rev === "object" ? s.rev : {};
  const allRoles: Record<string, string> = s.roles && typeof s.roles === "object" ? s.roles : {};
  const ph = s.ph as string | undefined;
  const rn = Number(s.rn) || 1;
  const secs = Number(s.secs) || 45;
  const t0 = Number(s.t0) || 0;
  const nxt = Number(s.nxt) || 0;
  const live = game.status === "playing";
  const ended = game.status === "finished";
  const iAmPlayer = !!myId && players.includes(myId);
  const alive = players.filter((id) => !dead.includes(id));
  const iAlive = !!myId && alive.includes(myId);

  // что знает про игру именно этот игрок (роль, напарники, результаты проверок шерифа)
  const [me, setMe] = useState<api.MafiaMe | null>(null);
  useEffect(() => {
    if (!iAmPlayer) return;
    let off = false;
    api
      .partyMyRole(game.id)
      .then((r) => !off && setMe(r))
      .catch(() => null);
    return () => {
      off = true;
    };
  }, [game.id, game.move_no, iAmPlayer]);
  const myRole = iAmPlayer ? me?.role || (ended && myId ? allRoles[myId] : undefined) : undefined;
  const mates = myRole === "mafia" ? me?.mates || [] : [];
  const acted = !!me && me.act === rn && ph === "night";

  // сдвиг часов телефона относительно сервера (как в викторине)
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

  // Когда время фазы вышло, спрашиваем у сервера, пора ли дальше. Решает он: если ещё рано, мы чуть позже спросим снова.
  const [retry, setRetry] = useState(0);
  useEffect(() => setRetry(0), [game.move_no]);
  useEffect(() => {
    if (!live || !iAmPlayer || retry > 40) return;
    const due = ph === "night" || ph === "day" ? t0 + secs * 1000 + 1600 : ph === "dawn" || ph === "dusk" ? nxt + 200 : 0;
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

  // выбор игрока на экране; в каждой фазе он свой
  const curKey = `${ph}-${rn}`;
  const [selState, setSelState] = useState<{ key: string; id: string } | null>(null);
  const [sentKey, setSentKey] = useState("");
  const sel = selState && selState.key === curKey ? selState.id : null;
  const sent = sentKey === curKey;

  if (!ph) {
    if (game.status !== "waiting") return null;
    // пока собирается компания: коротко о правилах
    const lines: { icon: IconName; color: string; text: string }[] = [
      { icon: "skull", color: BAD, text: "Мафия ночью убирает игроков, а днём прикидывается мирной" },
      { icon: "medkit", color: GOOD, text: "Доктор каждую ночь спасает одного игрока" },
      { icon: "shield-checkmark", color: "#3B82F6", text: "Шериф каждую ночь проверяет одного игрока" },
      { icon: "chatbubbles", color: c.accent, text: "Днём все обсуждают в чате и голосуют, кого исключить" },
    ];
    return (
      <View style={[styles.lobby, { backgroundColor: c.surfaceAlt }]}>
        <Text maxFontSizeMultiplier={1.2} style={{ color: c.text, fontWeight: "800", fontSize: 16, marginBottom: 8 }}>
          Как играть
        </Text>
        {lines.map((l, k) => (
          <View key={k} style={styles.lobbyRow}>
            <Ionicons name={l.icon} size={20} color={l.color} />
            <Text maxFontSizeMultiplier={1.25} style={{ color: c.textSecondary, fontSize: 14, lineHeight: 19, flex: 1 }}>
              {l.text}
            </Text>
          </View>
        ))}
        <Text maxFontSizeMultiplier={1.2} style={{ color: c.textMuted, fontSize: 13, marginTop: 6 }}>
          Играют от 5 до 12 человек. Роли раздаст сервер, их видит только владелец.
        </Text>
      </View>
    );
  }

  const left = ph === "night" || ph === "day" ? Math.max(0, t0 + secs * 1000 - srvNow()) : 0;
  const leftSec = Math.ceil(left / 1000);

  const pickMode: PickMode = (() => {
    if (!live || !iAlive || busy || sent) return null;
    if (ph === "night" && !acted && left > 0) return myRole === "mafia" ? "mafia" : myRole === "doctor" ? "doctor" : myRole === "sheriff" ? "sheriff" : null;
    if (ph === "day" && !got.includes(myId as string) && left > 0) return "vote";
    return null;
  })();
  const canPick = (id: string) => {
    if (!pickMode || !alive.includes(id)) return false;
    if (pickMode === "mafia") return !mates.includes(id);
    if (pickMode === "doctor") return id !== me?.last;
    return id !== myId;
  };

  const dawnOut = s.night?.out as string | undefined | null;
  const duskOut = s.day?.out as string | undefined | null;
  const votes: Record<string, string> = s.day?.votes && typeof s.day.votes === "object" ? s.day.votes : {};
  const votesFor: Record<string, number> = {};
  if (ph === "dusk") for (const t of Object.values(votes)) if (t !== "skip") votesFor[t] = (votesFor[t] || 0) + 1;
  const skipped = ph === "dusk" ? Object.values(votes).filter((t) => t === "skip").length : 0;

  const roleName = (id?: string | null) => (id && (rev[id] || allRoles[id]) ? ROLES[rev[id] || allRoles[id]]?.name || "" : "");

  const win = s.win as string | undefined;
  const myTeamWon = !!myRole && ((win === "town" && myRole !== "mafia") || (win === "mafia" && myRole === "mafia"));

  const title = (() => {
    if (ph === "night") return `Ночь ${rn}`;
    if (ph === "dawn") return "Наступило утро";
    if (ph === "day") return `День ${rn}`;
    if (ph === "dusk") return "Итоги голосования";
    return win === "town" ? "Победили мирные жители" : win === "mafia" ? "Победила мафия" : "Ничья";
  })();
  const hint = (() => {
    if (ph === "night") {
      if (!iAmPlayer) return "Город спит, мафия выбирает жертву";
      if (!iAlive) return "Вы выбыли: наблюдайте за игрой";
      if (myRole === "mafia") return mates.length > 1 ? "Выберите жертву вместе с напарниками: решает большинство" : "Выберите, кого убрать этой ночью";
      if (myRole === "doctor") return "Выберите, кого спасти. Одного и того же два раза подряд нельзя";
      if (myRole === "sheriff") return "Выберите, кого проверить: узнаете, мафия ли это";
      return "Город спит. Дождитесь утра";
    }
    if (ph === "dawn") return dawnOut ? `Этой ночью убит: ${nameOf(dawnOut)}${roleName(dawnOut) ? ` (${roleName(dawnOut)})` : ""}` : "Этой ночью никто не погиб";
    if (ph === "day") return "Обсудите в чате, кто мафия, и проголосуйте. Если голоса разделятся, никого не исключат";
    if (ph === "dusk")
      return duskOut ? `Город исключил: ${nameOf(duskOut)}${roleName(duskOut) ? ` (${roleName(duskOut)})` : ""}` : "Город не договорился: никого не исключили";
    if (win === "draw") return "Долго никто ничего не делал, игра закончилась вничью";
    return iAmPlayer ? (myTeamWon ? "Ваша команда победила" : "Ваша команда проиграла") : "Игра окончена";
  })();

  const submit = () => {
    if (!pickMode || !sel || busy) return;
    hapticTap();
    setSentKey(curKey);
    if (pickMode === "vote") run(() => api.gameMove(game.id, { act: "vote", target: sel }));
    else run(() => api.gameMove(game.id, { act: "night", target: sel }));
  };
  const skip = () => {
    if (pickMode !== "vote" || busy) return;
    hapticTap();
    setSentKey(curKey);
    run(() => api.gameMove(game.id, { act: "vote", target: "skip" }));
  };

  const actionLabel = pickMode === "mafia" ? "Убрать" : pickMode === "doctor" ? "Вылечить" : pickMode === "sheriff" ? "Проверить" : "Голосовать";
  const status = (() => {
    if (!live || !iAmPlayer) return "";
    if (!iAlive) return "";
    if (ph === "night") {
      if (myRole === "mafia" || myRole === "doctor" || myRole === "sheriff") return acted || sent ? "Выбор сделан. Ждём остальных…" : "";
      return "";
    }
    if (ph === "day") return got.includes(myId as string) || sent ? `Голос принят · проголосовали ${Math.max(got.length, sent && !got.includes(myId as string) ? got.length + 1 : 0)} из ${alive.length}` : "";
    return "";
  })();

  const tagsOf = (id: string): { text: string; color: string }[] => {
    const out: { text: string; color: string }[] = [];
    const isDead = dead.includes(id);
    const known = ended ? allRoles[id] : rev[id];
    if (isDead && !ended) out.push({ text: "Выбыл", color: c.textMuted });
    if (known && ROLES[known]) out.push({ text: ROLES[known].name, color: ROLES[known].color });
    else if (mates.includes(id) && id !== myId) out.push({ text: "Мафия", color: BAD });
    else if (me?.checks && id in me.checks && myRole === "sheriff") out.push({ text: me.checks[id] ? "Мафия" : "Мирный", color: me.checks[id] ? BAD : GOOD });
    if (ph === "night" && myRole === "mafia" && me?.mp && Object.entries(me.mp).some(([m, t]) => m !== myId && t === id)) out.push({ text: "цель напарника", color: BAD });
    if (ph === "dusk" && votesFor[id]) out.push({ text: `голосов: ${votesFor[id]}`, color: c.accent });
    return out;
  };

  const row = (id: string) => {
    const isDead = dead.includes(id);
    const pickable = canPick(id);
    const chosen = sel === id || (ph === "night" && acted && me?.pick === id);
    const voted = ph === "day" && got.includes(id) && live;
    const tags = tagsOf(id);
    return (
      <PressableScale
        key={id}
        disabled={!pickable}
        scaleTo={0.98}
        onPress={() => {
          hapticTap();
          setSelState({ key: curKey, id });
        }}
        accessibilityLabel={`${id === myId ? "Вы" : nameOf(id)}${isDead ? ", выбыл" : ""}`}
        style={[
          styles.row,
          {
            backgroundColor: chosen ? c.accentSoft : c.surfaceAlt,
            borderColor: chosen ? c.accent : "transparent",
            opacity: isDead && !ended ? 0.5 : pickMode && !pickable ? 0.6 : 1,
          },
        ]}
      >
        <Avatar url={avatarOf(id)?.avatar_url} name={nameOf(id)} size={36} />
        <View style={{ flex: 1 }}>
          <Text maxFontSizeMultiplier={1.2} numberOfLines={1} style={{ color: c.text, fontWeight: id === myId ? "800" : "600", fontSize: 15, textDecorationLine: isDead && !ended ? "line-through" : "none" }}>
            {id === myId ? "Вы" : nameOf(id)}
          </Text>
          {tags.length > 0 && (
            <View style={styles.tags}>
              {tags.map((t, k) => (
                <View key={k} style={[styles.tag, { backgroundColor: t.color + "22" }]}>
                  <Text allowFontScaling={false} style={{ color: t.color, fontSize: 11.5, fontWeight: "700" }}>
                    {t.text}
                  </Text>
                </View>
              ))}
            </View>
          )}
        </View>
        {voted && <Ionicons name="checkmark-circle" size={22} color={GOOD} />}
        {chosen && !voted && <Ionicons name="radio-button-on" size={20} color={c.accent} />}
      </PressableScale>
    );
  };

  const role = myRole ? ROLES[myRole] : undefined;
  const g = PHASE[ph] || PHASE.night;
  const endColors: [string, string] = win === "mafia" ? ["#B91C1C", "#7F1D1D"] : win === "draw" ? ["#64748B", "#475569"] : g.colors;

  return (
    <View style={styles.wrap}>
      <FadeIn k={curKey}>
        <LinearGradient colors={ph === "end" ? endColors : g.colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.hero}>
          <Ionicons name={g.icon} size={110} color="rgba(255,255,255,0.16)" style={styles.heroIcon} />
          <Text maxFontSizeMultiplier={1.2} style={{ color: "#fff", fontWeight: "800", fontSize: 22 }}>
            {title}
          </Text>
          <Text maxFontSizeMultiplier={1.25} style={{ color: "rgba(255,255,255,0.92)", fontSize: 14.5, lineHeight: 20, marginTop: 6, maxWidth: "88%" }}>
            {hint}
          </Text>
          {(ph === "night" || ph === "day") && (
            <View style={styles.timerRow}>
              <View style={styles.track}>
                <View style={[styles.fill, { width: `${Math.min(100, (left / (secs * 1000)) * 100)}%`, backgroundColor: leftSec <= 8 ? "#FFD2D2" : "#fff" }]} />
              </View>
              <Text allowFontScaling={false} style={{ color: "#fff", fontWeight: "800", fontSize: 15, width: 34, textAlign: "right" }}>
                {leftSec}
              </Text>
            </View>
          )}
        </LinearGradient>
      </FadeIn>

      {iAmPlayer && !!role && (
        <View style={[styles.role, { backgroundColor: c.surfaceAlt, borderColor: role.color + "55" }]}>
          <View style={[styles.roleIcon, { backgroundColor: role.color }]}>
            <Ionicons name={role.icon} size={20} color="#fff" />
          </View>
          <View style={{ flex: 1 }}>
            <Text maxFontSizeMultiplier={1.2} style={{ color: c.text, fontWeight: "800", fontSize: 15 }}>
              Ваша роль: {role.name}
            </Text>
            <Text maxFontSizeMultiplier={1.25} style={{ color: c.textSecondary, fontSize: 13, lineHeight: 18, marginTop: 2 }}>
              {!iAlive && !ended ? "Вы выбыли из игры, но можете наблюдать." : role.text}
            </Text>
          </View>
        </View>
      )}

      <Text maxFontSizeMultiplier={1.2} style={{ color: c.textSecondary, fontWeight: "700", fontSize: 13, marginTop: 16, marginBottom: 8 }}>
        {ended ? "Все роли" : `Игроки · в игре ${alive.length} из ${players.length}`}
      </Text>
      <View style={{ gap: 8 }}>{[...players].sort((a, b) => Number(dead.includes(a)) - Number(dead.includes(b))).map(row)}</View>

      {ph === "dusk" && skipped > 0 && (
        <Text maxFontSizeMultiplier={1.2} style={{ color: c.textMuted, fontSize: 13, textAlign: "center", marginTop: 10 }}>
          Пропустили голосование: {skipped}
        </Text>
      )}

      {!!pickMode && (
        <View style={{ marginTop: 14, gap: 8 }}>
          <PressableScale
            onPress={submit}
            disabled={!sel || busy}
            scaleTo={0.97}
            accessibilityLabel={actionLabel}
            style={[styles.btn, { backgroundColor: sel ? (pickMode === "mafia" ? BAD : c.accent) : c.surfaceAlt }]}
          >
            <Text maxFontSizeMultiplier={1.2} style={{ color: sel ? "#fff" : c.textMuted, fontWeight: "800", fontSize: 16 }}>
              {sel ? `${actionLabel}: ${nameOf(sel)}` : "Выберите игрока"}
            </Text>
          </PressableScale>
          {pickMode === "vote" && (
            <PressableScale onPress={skip} disabled={busy} scaleTo={0.97} accessibilityLabel="Пропустить голосование" style={[styles.btn, { backgroundColor: c.surfaceAlt }]}>
              <Text style={{ color: c.textSecondary, fontWeight: "700", fontSize: 15 }}>Пропустить голосование</Text>
            </PressableScale>
          )}
        </View>
      )}
      {!!status && (
        <Text maxFontSizeMultiplier={1.2} style={{ color: c.textSecondary, fontWeight: "600", fontSize: 14, textAlign: "center", marginTop: 14 }}>
          {status}
        </Text>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: { alignSelf: "stretch", paddingHorizontal: 4 },
  hero: { borderRadius: 22, padding: 18, overflow: "hidden", minHeight: 124, justifyContent: "center" },
  heroIcon: { position: "absolute", right: -10, bottom: -18 },
  timerRow: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 14 },
  track: { flex: 1, height: 8, borderRadius: 4, overflow: "hidden", backgroundColor: "rgba(255,255,255,0.25)" },
  fill: { height: 8, borderRadius: 4 },
  role: { flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 16, borderWidth: 1.5, padding: 12, marginTop: 12 },
  roleIcon: { width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center" },
  row: { flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 14, borderWidth: 2, paddingVertical: 8, paddingHorizontal: 12, minHeight: 54 },
  tags: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 3 },
  tag: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 },
  lobby: { alignSelf: "stretch", borderRadius: 18, padding: 16, marginBottom: 6 },
  lobbyRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 5 },
  btn: { height: 50, borderRadius: 14, alignItems: "center", justifyContent: "center", paddingHorizontal: 12 },
});
