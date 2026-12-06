import React, { useEffect, useMemo, useState } from "react";
import { ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { Game, Profile } from "../types";
import { useTheme } from "../theme/ThemeContext";
import { PressableScale } from "./PressableScale";
import { UnoCard } from "./UnoCard";
import { Avatar } from "./Avatar";
import * as api from "../lib/api";
import { CARD_COLORS, cardCol, cardFace, cardTitle, COLOR_RU, isDigit, PICK_COLORS, sortHand, unoCan } from "../lib/cards";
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

interface Mine {
  hand: string[];
  drew: string | null;
}

/** Карточная игра: стол, колода и ваша рука. Правила, колоду и чужие карты держит сервер. */
export const CardsArena: React.FC<Props> = ({ game, myId, busy, run, nameOf, avatarOf }) => {
  const { c } = useTheme();
  const { width } = useWindowDimensions();
  const s = game.state || {};
  const players: string[] = Array.isArray(s.players) ? s.players : [];
  const top: string = typeof s.top === "string" ? s.top : "";
  const color: string = typeof s.color === "string" ? s.color : top[0] || "R";
  const dir = s.dir === -1 ? -1 : 1;
  const drew = !!s.drew;
  const deckn = Number(s.deckn) || 0;
  const last = s.last as any;
  const iAmPlayer = !!myId && players.includes(myId);
  const myTurn = game.status === "playing" && game.turn === myId;
  const started = game.status === "playing" || game.status === "finished";

  const [mine, setMine] = useState<Mine | null>(null);
  const [sel, setSel] = useState<number[]>([]);
  const [pick, setPick] = useState<{ cards: string[]; color?: string } | null>(null);

  // Свои карты знает только сервер: достаём их после каждого хода.
  useEffect(() => {
    if (!iAmPlayer || !started) return;
    let alive = true;
    api
      .partyMyHand(game.id)
      .then((m) => alive && m && setMine(m))
      .catch(() => null);
    return () => {
      alive = false;
    };
  }, [game.id, game.move_no, iAmPlayer, started]);

  // Ход прошёл (наш или чужой): выбор и подсказки больше не нужны.
  useEffect(() => {
    setSel([]);
    setPick(null);
  }, [game.move_no]);

  const hand = useMemo(() => sortHand(mine?.hand || []), [mine]);
  const drewCard = mine?.drew || null;

  const canPlay = (card: string) => {
    if (!myTurn || busy) return false;
    if (drew) return card === drewCard;
    if (card === "WX" && hand.length === 1) return false;   // «Обмен» последней картой класть нельзя
    return unoCan(top, color, card);
  };
  const anyPlayable = hand.some(canPlay);
  const canDraw = myTurn && !busy && !drew;

  const play = (cards: string[], pickedColor?: string, target?: string) => {
    const mv: Record<string, unknown> = { act: "play", cards };
    if (pickedColor) mv.color = pickedColor;
    if (target) mv.target = target;
    setSel([]);
    setPick(null);
    run(() => api.gameMove(game.id, mv));
  };

  const tap = (i: number) => {
    if (!myTurn || busy || pick) return;
    const card = hand[i];
    if (sel.length > 0) {
      if (sel.includes(i)) {
        setSel(sel.filter((x) => x !== i));
        return;
      }
      const f = cardFace(hand[sel[0]]);
      if (isDigit(f) && cardFace(card) === f && sel.length < 4) {
        hapticTap();
        setSel([...sel, i]);
        return;
      }
      setSel([]);
    }
    if (!canPlay(card)) return;
    hapticTap();
    if (cardCol(card) === "W") {
      setPick({ cards: [card] });
      return;
    }
    // есть такое же число на руке — даём положить сразу несколько
    if (isDigit(cardFace(card)) && !drew && hand.some((x, j) => j !== i && cardFace(x) === cardFace(card))) {
      setSel([i]);
      return;
    }
    play([card]);
  };

  const chooseColor = (k: string) => {
    if (!pick) return;
    hapticTap();
    if (pick.cards[0] === "WX") setPick({ ...pick, color: k });
    else play(pick.cards, k);
  };

  const lastText = (() => {
    if (!last) return "";
    const who = nameOf(last.by);
    if (last.act === "draw") return `${who} взял(а) карту`;
    if (last.act === "pass") return `${who} пропустил(а) ход`;
    if (last.act === "left") return `${who} вышел(ла) из игры`;
    const cards: string[] = Array.isArray(last.cards) ? last.cards : [];
    const t = cards[cards.length - 1];
    if (!t) return "";
    let txt = `${who}: ${cardTitle(t)}${cards.length > 1 ? ` ×${cards.length}` : ""}`;
    if (cardCol(t) === "W" && COLOR_RU[last.color]) txt += `, цвет — ${COLOR_RU[last.color]}`;
    if (t === "WX" && last.target) txt += `, обмен с ${nameOf(last.target)}`;
    if (last.extra) txt += ` (+${last.extra} карт)`;
    return txt;
  })();

  const cw = Math.round(Math.max(54, Math.min(74, (width - 32) / 5)));
  const tw = Math.round(cw * 1.12);
  const others = players.filter((id) => id !== myId);

  return (
    <View style={{ alignSelf: "stretch", alignItems: "center" }}>
      {started && !!top && (
        <View style={styles.table}>
          <PressableScale onPress={() => canDraw && (hapticTap(), run(() => api.gameMove(game.id, { act: "draw" })))} disabled={!canDraw} scaleTo={0.95} accessibilityLabel="Взять карту из колоды">
            <View style={{ opacity: canDraw ? 1 : 0.85 }}>
              <UnoCard width={tw} />
              <View style={[styles.deckBadge, { backgroundColor: canDraw ? c.accent : "#566" }]}>
                <Text allowFontScaling={false} style={styles.deckBadgeText}>
                  {deckn}
                </Text>
              </View>
            </View>
          </PressableScale>
          <UnoCard card={top} width={Math.round(tw * 1.08)} />
          <View style={styles.side}>
            <View style={[styles.colorDot, { backgroundColor: CARD_COLORS[color] || "#999", borderColor: c.surface }]} accessibilityLabel={`Цвет: ${COLOR_RU[color] || ""}`} />
            <Text maxFontSizeMultiplier={1.2} style={{ color: c.textSecondary, fontSize: 12, marginTop: 4 }}>
              {COLOR_RU[color] || ""}
            </Text>
            {players.length > 2 && <MaterialCommunityIcons name={dir === 1 ? "rotate-right" : "rotate-left"} size={22} color={c.textMuted} style={{ marginTop: 8 }} />}
          </View>
        </View>
      )}

      {!!lastText && (
        <Text maxFontSizeMultiplier={1.2} numberOfLines={2} style={{ color: c.textMuted, fontSize: 13, textAlign: "center", marginTop: 12, paddingHorizontal: 12 }}>
          {lastText}
        </Text>
      )}

      {iAmPlayer && game.status === "playing" && (
        <>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ alignSelf: "stretch", marginTop: 8 }} contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 24, paddingBottom: 8 }}>
            {hand.map((card, i) => {
              const picked = sel.includes(i);
              const addable = sel.length > 0 && !picked && sel.length < 4 && isDigit(cardFace(card)) && cardFace(card) === cardFace(hand[sel[0]]);
              const ok = canPlay(card) || addable;
              return (
                <View key={`${card}-${i}`} style={{ marginLeft: i === 0 ? 0 : -Math.round(cw * 0.36), transform: [{ translateY: picked ? -18 : 0 }], opacity: myTurn && !ok && !picked ? 0.45 : 1 }}>
                  <PressableScale onPress={() => tap(i)} scaleTo={0.96} accessibilityLabel={cardTitle(card)}>
                    <UnoCard card={card} width={cw} />
                  </PressableScale>
                </View>
              );
            })}
          </ScrollView>

          {sel.length > 0 && !pick && (
            <View style={styles.row}>
              <PressableScale onPress={() => play(sel.map((i) => hand[i]))} disabled={busy} scaleTo={0.97} style={[styles.btn, { backgroundColor: c.accent, flex: 1 }]}>
                <Text style={styles.btnText}>{sel.length > 1 ? `Положить ${sel.length} карты` : "Положить"}</Text>
              </PressableScale>
              <PressableScale onPress={() => setSel([])} scaleTo={0.97} style={[styles.btn, { backgroundColor: c.surfaceAlt }]}>
                <Text style={{ color: c.text, fontWeight: "700", fontSize: 15 }}>Отмена</Text>
              </PressableScale>
            </View>
          )}
          {sel.length === 1 && !pick && (
            <Text maxFontSizeMultiplier={1.2} style={{ color: c.textMuted, fontSize: 12, marginTop: 8, textAlign: "center" }}>
              Можно добавить карты с таким же числом
            </Text>
          )}

          {myTurn && drew && !pick && (
            <View style={{ alignItems: "center", marginTop: 6 }}>
              <Text maxFontSizeMultiplier={1.2} style={{ color: c.textSecondary, fontSize: 13, marginBottom: 8 }}>
                Вы взяли карту: сходите ею или пропустите ход
              </Text>
              <PressableScale onPress={() => run(() => api.gameMove(game.id, { act: "pass" }))} disabled={busy} scaleTo={0.97} style={[styles.btn, { backgroundColor: c.surfaceAlt, paddingHorizontal: 22 }]}>
                <Text style={{ color: c.text, fontWeight: "700", fontSize: 15 }}>Пропустить ход</Text>
              </PressableScale>
            </View>
          )}
          {myTurn && !drew && hand.length > 0 && !anyPlayable && !busy && (
            <Text maxFontSizeMultiplier={1.2} style={{ color: c.textSecondary, fontSize: 13, marginTop: 6, textAlign: "center" }}>
              Подходящей карты нет: возьмите из колоды
            </Text>
          )}

          {!!pick && (
            <View style={[styles.pickBox, { backgroundColor: c.surfaceAlt }]}>
              {!pick.color ? (
                <>
                  <Text maxFontSizeMultiplier={1.2} style={{ color: c.text, fontWeight: "700", fontSize: 15, marginBottom: 12 }}>
                    Выберите цвет
                  </Text>
                  <View style={{ flexDirection: "row", gap: 14 }}>
                    {PICK_COLORS.map((k) => (
                      <PressableScale key={k} onPress={() => chooseColor(k)} scaleTo={0.9} accessibilityLabel={COLOR_RU[k]} style={[styles.colorBtn, { backgroundColor: CARD_COLORS[k] }]}>
                        <View />
                      </PressableScale>
                    ))}
                  </View>
                </>
              ) : (
                <>
                  <Text maxFontSizeMultiplier={1.2} style={{ color: c.text, fontWeight: "700", fontSize: 15, marginBottom: 10 }}>
                    С кем поменяться картами?
                  </Text>
                  <View style={{ gap: 8, alignSelf: "stretch" }}>
                    {others.map((id) => (
                      <PressableScale key={id} onPress={() => play(pick.cards, pick.color, id)} scaleTo={0.98} style={[styles.targetRow, { backgroundColor: c.surface }]}>
                        <Avatar url={avatarOf(id)?.avatar_url} name={nameOf(id)} size={32} />
                        <Text maxFontSizeMultiplier={1.2} numberOfLines={1} style={{ color: c.text, fontWeight: "600", fontSize: 15, flex: 1 }}>
                          {nameOf(id)}
                        </Text>
                        <Text style={{ color: c.textMuted, fontSize: 13 }}>{players.indexOf(id) >= 0 && Array.isArray(s.cnt) ? `${s.cnt[players.indexOf(id)]} карт` : ""}</Text>
                      </PressableScale>
                    ))}
                  </View>
                </>
              )}
              <PressableScale onPress={() => setPick(null)} scaleTo={0.97} style={{ marginTop: 12, paddingVertical: 6, paddingHorizontal: 14 }}>
                <Text style={{ color: c.textSecondary, fontWeight: "600", fontSize: 14 }}>Отмена</Text>
              </PressableScale>
            </View>
          )}
        </>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  table: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 18, marginTop: 4 },
  side: { alignItems: "center", minWidth: 56 },
  colorDot: { width: 30, height: 30, borderRadius: 15, borderWidth: 3 },
  deckBadge: { position: "absolute", right: -6, bottom: -6, minWidth: 24, height: 24, borderRadius: 12, paddingHorizontal: 5, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: "#fff" },
  deckBadgeText: { color: "#fff", fontSize: 12, fontWeight: "800", includeFontPadding: false },
  row: { flexDirection: "row", gap: 10, alignSelf: "stretch", paddingHorizontal: 16, marginTop: 6 },
  btn: { height: 46, borderRadius: 14, alignItems: "center", justifyContent: "center", paddingHorizontal: 18 },
  btnText: { color: "#fff", fontWeight: "700", fontSize: 15 },
  pickBox: { alignSelf: "stretch", marginHorizontal: 16, marginTop: 10, borderRadius: 18, padding: 16, alignItems: "center" },
  colorBtn: { width: 54, height: 54, borderRadius: 27, borderWidth: 3, borderColor: "#fff", boxShadow: "0 2px 6px rgba(0,0,0,0.25)" },
  targetRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 8, paddingHorizontal: 12, borderRadius: 12 },
});
