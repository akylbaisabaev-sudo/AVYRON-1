import React, { useEffect, useMemo, useState } from "react";
import { ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Game, Profile } from "../types";
import { useTheme } from "../theme/ThemeContext";
import { PressableScale } from "./PressableScale";
import { PlayingCard } from "./PlayingCard";
import * as api from "../lib/api";
import { durakBeats, durakTitle, rankChar, sortDurak, SUIT_COLOR, SUIT_NAME, SUIT_SYMBOL, TablePair } from "../lib/durak";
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

const cardsWord = (n: number) => (n % 10 === 1 && n % 100 !== 11 ? "карта" : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? "карты" : "карт");

/** Дурак (подкидной): стол с парами «атака и ответ», колода с козырем и ваша рука. Правила и чужие карты держит сервер. */
export const DurakArena: React.FC<Props> = ({ game, myId, busy, run, nameOf }) => {
  const { c } = useTheme();
  const { width } = useWindowDimensions();
  const s = game.state || {};
  const players: string[] = Array.isArray(s.players) ? s.players : [];
  const cnt: number[] = Array.isArray(s.cnt) ? s.cnt : [];
  const trump: string = typeof s.trump === "string" ? s.trump : "";
  const tcard: string = typeof s.tcard === "string" ? s.tcard : "";
  const deckn = Number(s.deckn) || 0;
  const att: string | null = typeof s.att === "string" ? s.att : null;
  const def: string | null = typeof s.def === "string" ? s.def : null;
  const taking = !!s.taking;
  const tbl: TablePair[] = Array.isArray(s.tbl) ? (s.tbl as any[]).filter((p) => p && typeof p.a === "string") : [];
  const last = s.last as any;
  const iAmPlayer = !!myId && players.includes(myId);
  const myTurn = game.status === "playing" && game.turn === myId;
  const started = game.status === "playing" || game.status === "finished";
  const imDef = !!myId && myId === def;

  const [mine, setMine] = useState<string[] | null>(null);
  const [sel, setSel] = useState<number[]>([]);
  const [defPick, setDefPick] = useState<number | null>(null);

  // Свои карты знает только сервер: достаём их после каждого хода.
  useEffect(() => {
    if (!iAmPlayer || !started) return;
    let alive = true;
    api
      .partyMyHand(game.id)
      .then((m) => alive && m && setMine(m.hand))
      .catch(() => null);
    return () => {
      alive = false;
    };
  }, [game.id, game.move_no, iAmPlayer, started]);

  // Ход прошёл (наш или чужой): выбор больше не нужен.
  useEffect(() => {
    setSel([]);
    setDefPick(null);
  }, [game.move_no]);

  const hand = useMemo(() => sortDurak(mine || [], trump), [mine, trump]);

  const uncovered = tbl.map((p, i) => ({ p, i })).filter((x) => !x.p.d);
  const ranksOnTable = new Set(tbl.flatMap((p) => [p.a, p.d].filter(Boolean) as string[]).map(rankChar));
  const defN = def ? Number(cnt[players.indexOf(def)]) || 0 : 0;
  const cap = Math.max(0, Math.min(6 - tbl.length, defN - uncovered.length));
  const phase: "lead" | "defend" | "throw" | null = !myTurn ? null : imDef && !taking ? "defend" : tbl.length === 0 ? "lead" : "throw";

  const targetsFor = (card: string) => uncovered.filter((u) => durakBeats(u.p.a, card, trump)).map((u) => u.i);
  const canUse = (card: string) => {
    if (busy || !phase) return false;
    if (phase === "lead") return true;
    if (phase === "throw") return cap > 0 && ranksOnTable.has(rankChar(card));
    return targetsFor(card).length > 0;
  };
  const maxGroup = phase === "lead" ? Math.max(1, Math.min(6, defN)) : Math.max(1, cap);

  const send = (mv: Record<string, unknown>) => {
    setSel([]);
    setDefPick(null);
    run(() => api.gameMove(game.id, mv));
  };
  const beat = (i: number, card: string) => send({ act: "beat", i, card });
  const play = (cards: string[]) => send({ act: "play", cards });

  const tapHand = (idx: number) => {
    if (!phase || busy) return;
    const card = hand[idx];
    if (phase === "defend") {
      if (defPick === idx) {
        setDefPick(null);
        return;
      }
      const t = targetsFor(card);
      if (t.length === 0) return;
      hapticTap();
      if (t.length === 1) beat(t[0], card);
      else setDefPick(idx);
      return;
    }
    // нападение и подкидывание: можно выбрать сразу несколько карт одного достоинства
    if (sel.includes(idx)) {
      setSel(sel.filter((x) => x !== idx));
      return;
    }
    if (sel.length > 0 && rankChar(hand[sel[0]]) === rankChar(card) && sel.length < maxGroup) {
      hapticTap();
      setSel([...sel, idx]);
      return;
    }
    if (!canUse(card)) return;
    hapticTap();
    const same = hand.some((x, j) => j !== idx && rankChar(x) === rankChar(card));
    if (same && maxGroup > 1) setSel([idx]);
    else play([card]);
  };

  const tapTable = (i: number) => {
    if (phase !== "defend" || defPick == null || busy) return;
    const card = hand[defPick];
    if (!card || !targetsFor(card).includes(i)) return;
    hapticTap();
    beat(i, card);
  };

  const lastText = (() => {
    if (!last) return "";
    const who = nameOf(last.by);
    const cards: string[] = Array.isArray(last.cards) ? last.cards : [];
    switch (last.act) {
      case "attack":
        return `${who} атакует: ${cards.map(durakTitle).join(", ")}`;
      case "throw":
        return `${who} подкидывает: ${cards.map(durakTitle).join(", ")}`;
      case "beat":
        return `${who} бьёт: ${durakTitle(String(last.card || ""))}`;
      case "take":
        return `${who} берёт карты`;
      case "pass":
        return `${who} не подкидывает`;
      case "took":
        return `${who} взял(а) ${Number(last.n) || ""} ${cardsWord(Number(last.n) || 0)}`.replace("  ", " ");
      case "bito":
        return `Бито: ${Number(last.n) || ""} ${cardsWord(Number(last.n) || 0)} в сбросе`.replace("  ", " ");
      case "left":
        return `${who} вышел(ла) из игры`;
      default:
        return "";
    }
  })();

  const passLabel = taking ? "Хватит" : myId === att ? "Бито" : "Не подкидывать";
  const cw = Math.round(Math.max(48, Math.min(64, (width - 32) / 6.2)));
  const tw = Math.round(Math.min(68, Math.max(52, (width - 56) / 4.4)));
  const th = Math.round(tw * 1.42);
  const ink = SUIT_COLOR[trump] || c.text;

  return (
    <View style={{ alignSelf: "stretch", alignItems: "center" }}>
      {started && !!trump && (
        <View style={styles.deckRow}>
          <View style={{ flexDirection: "row", alignItems: "center" }}>
            {deckn > 0 ? (
              <View style={{ width: tw + th * 0.62, height: th + 4, justifyContent: "center" }}>
                {!!tcard && deckn > 0 && (
                  <View style={{ position: "absolute", left: tw * 0.55, top: (th - tw) / 2 + 2, transform: [{ rotate: "90deg" }] }}>
                    <PlayingCard card={tcard} width={tw} />
                  </View>
                )}
                <View>
                  <PlayingCard width={tw} />
                  <View style={[styles.badge, { backgroundColor: c.accent }]}>
                    <Text allowFontScaling={false} style={styles.badgeText}>
                      {deckn}
                    </Text>
                  </View>
                </View>
              </View>
            ) : (
              <View style={[styles.trumpOnly, { backgroundColor: c.surfaceAlt }]}>
                <Text allowFontScaling={false} style={{ color: ink, fontSize: 34, lineHeight: 40, includeFontPadding: false }}>
                  {SUIT_SYMBOL[trump]}
                </Text>
              </View>
            )}
          </View>
          <View style={{ marginLeft: 14 }}>
            <Text maxFontSizeMultiplier={1.2} style={{ color: c.textSecondary, fontSize: 12.5 }}>
              Козырь
            </Text>
            <Text maxFontSizeMultiplier={1.2} style={{ color: ink, fontSize: 18, fontWeight: "800" }}>
              {SUIT_SYMBOL[trump]} {SUIT_NAME[trump]}
            </Text>
            <Text maxFontSizeMultiplier={1.2} style={{ color: c.textMuted, fontSize: 12.5, marginTop: 2 }}>
              {deckn > 0 ? `В колоде ${deckn} ${cardsWord(deckn)}` : "Колода кончилась"}
            </Text>
            {Number(s.disc) > 0 && (
              <Text maxFontSizeMultiplier={1.2} style={{ color: c.textMuted, fontSize: 12.5 }}>
                В бите {Number(s.disc)}
              </Text>
            )}
          </View>
        </View>
      )}

      {game.status === "playing" && (
        <View style={[styles.table, { backgroundColor: c.surfaceAlt, minHeight: th + 36 }]}>
          {tbl.length === 0 ? (
            <Text maxFontSizeMultiplier={1.2} style={{ color: c.textMuted, fontSize: 14, textAlign: "center", alignSelf: "center", flex: 1 }}>
              {game.turn === att ? `${nameOf(att)} начинает круг` : "Стол пуст"}
            </Text>
          ) : (
            tbl.map((p, i) => {
              const target = phase === "defend" && defPick != null && !p.d && targetsFor(hand[defPick] || "").includes(i);
              return (
                <PressableScale
                  key={`${i}-${p.a}`}
                  scaleTo={0.97}
                  disabled={!target}
                  onPress={() => tapTable(i)}
                  accessibilityLabel={p.d ? `${durakTitle(p.a)}, побита` : `${durakTitle(p.a)}${target ? ", побить этой картой" : ""}`}
                  style={{ width: tw + 16, height: th + 14, margin: 4 }}
                >
                  <View style={{ position: "absolute", left: 0, top: 10 }}>
                    <PlayingCard card={p.a} width={tw} glow={target ? c.accent : undefined} />
                  </View>
                  {!!p.d && (
                    <View style={{ position: "absolute", left: 14, top: 0, transform: [{ rotate: "9deg" }] }}>
                      <PlayingCard card={p.d} width={tw} />
                    </View>
                  )}
                </PressableScale>
              );
            })
          )}
        </View>
      )}

      {!!lastText && game.status === "playing" && (
        <Text maxFontSizeMultiplier={1.2} numberOfLines={2} style={{ color: c.textMuted, fontSize: 13, textAlign: "center", marginTop: 10, paddingHorizontal: 12 }}>
          {lastText}
        </Text>
      )}

      {iAmPlayer && game.status === "playing" && (
        <>
          {phase === "defend" && (
            <Text maxFontSizeMultiplier={1.2} style={{ color: c.textSecondary, fontSize: 13.5, textAlign: "center", marginTop: 8, paddingHorizontal: 16 }}>
              {defPick != null ? "Выберите на столе карту, которую побьёте" : hand.some((x) => targetsFor(x).length > 0) ? "Побейте карты на столе или возьмите" : "Нечем бить: придётся взять карты"}
            </Text>
          )}
          {phase === "throw" && (
            <Text maxFontSizeMultiplier={1.2} style={{ color: c.textSecondary, fontSize: 13.5, textAlign: "center", marginTop: 8, paddingHorizontal: 16 }}>
              {taking ? "Защитник берёт карты: можно подкинуть ещё" : "Можно подкинуть карту с таким же достоинством"}
              {cap > 0 ? ` (ещё до ${cap})` : ""}
            </Text>
          )}
          {phase === "lead" && (
            <Text maxFontSizeMultiplier={1.2} style={{ color: c.textSecondary, fontSize: 13.5, textAlign: "center", marginTop: 8 }}>
              Ваша атака: выберите карту (можно несколько одного достоинства)
            </Text>
          )}

          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ alignSelf: "stretch", marginTop: 6 }} contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 22, paddingBottom: 8 }}>
            {hand.map((card, i) => {
              const picked = sel.includes(i) || defPick === i;
              const addable = sel.length > 0 && !picked && sel.length < maxGroup && rankChar(card) === rankChar(hand[sel[0]]);
              const ok = canUse(card) || addable || picked;
              return (
                <View
                  key={`${card}-${i}`}
                  style={{ marginLeft: i === 0 ? 0 : -Math.round(cw * (hand.length > 9 ? 0.5 : 0.34)), transform: [{ translateY: picked ? -18 : 0 }] }}
                >
                  <PressableScale onPress={() => tapHand(i)} scaleTo={0.96} accessibilityLabel={durakTitle(card)}>
                    <PlayingCard card={card} width={cw} glow={picked ? c.accent : undefined} dim={!!phase && !ok} />
                  </PressableScale>
                </View>
              );
            })}
          </ScrollView>

          {sel.length > 0 && (
            <View style={styles.row}>
              <PressableScale onPress={() => play(sel.map((i) => hand[i]))} disabled={busy} scaleTo={0.97} containerStyle={{ flex: 1 }} style={[styles.btn, { backgroundColor: c.accent }]}>
                <Text style={styles.btnText}>{phase === "lead" ? "Атаковать" : "Подкинуть"}{sel.length > 1 ? `: ${sel.length} ${cardsWord(sel.length)}` : ""}</Text>
              </PressableScale>
              <PressableScale onPress={() => setSel([])} scaleTo={0.97} style={[styles.btn, { backgroundColor: c.surfaceAlt }]}>
                <Text style={{ color: c.text, fontWeight: "700", fontSize: 15 }}>Отмена</Text>
              </PressableScale>
            </View>
          )}

          {phase === "defend" && sel.length === 0 && (
            <View style={styles.row}>
              <PressableScale onPress={() => send({ act: "take" })} disabled={busy} scaleTo={0.97} containerStyle={{ flex: 1 }} style={[styles.btn, { backgroundColor: "#E5484D" }]}>
                <Ionicons name="hand-left" size={18} color="#fff" style={{ marginRight: 8 }} />
                <Text style={styles.btnText}>Беру</Text>
              </PressableScale>
            </View>
          )}
          {phase === "throw" && sel.length === 0 && (
            <View style={styles.row}>
              <PressableScale onPress={() => send({ act: "pass" })} disabled={busy} scaleTo={0.97} containerStyle={{ flex: 1 }} style={[styles.btn, { backgroundColor: myId === att && !taking ? "#16A34A" : c.surfaceAlt }]}>
                <Text style={{ color: myId === att && !taking ? "#fff" : c.text, fontWeight: "700", fontSize: 15 }}>{passLabel}</Text>
              </PressableScale>
            </View>
          )}
        </>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  deckRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", marginTop: 2, marginBottom: 12 },
  trumpOnly: { width: 64, height: 64, borderRadius: 32, alignItems: "center", justifyContent: "center" },
  badge: { position: "absolute", right: -6, bottom: -6, minWidth: 24, height: 24, borderRadius: 12, paddingHorizontal: 5, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: "#fff" },
  badgeText: { color: "#fff", fontSize: 12, fontWeight: "800", includeFontPadding: false },
  table: { alignSelf: "stretch", marginHorizontal: 8, borderRadius: 20, paddingVertical: 10, paddingHorizontal: 6, flexDirection: "row", flexWrap: "wrap", justifyContent: "center" },
  row: { flexDirection: "row", gap: 10, alignSelf: "stretch", paddingHorizontal: 16, marginTop: 6 },
  btn: { height: 46, borderRadius: 14, alignItems: "center", justifyContent: "center", paddingHorizontal: 18, flexDirection: "row" },
  btnText: { color: "#fff", fontWeight: "700", fontSize: 15 },
});
