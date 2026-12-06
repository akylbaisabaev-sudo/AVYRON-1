import React, { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { Game } from "../types";
import { useTheme } from "../theme/ThemeContext";
import * as api from "../lib/api";
import { DARK_SQ, isPromotion, isWhitePiece, LIGHT_SQ, movesFrom, PIECE_ICON, pieceLabel, squareName, START_BOARD } from "../lib/chess";
import { hapticTap } from "../lib/haptics";

interface Props {
  game: Game;
  myId?: string;
  busy: boolean;
  /** выполнить действие на сервере и показать результат (общая обвязка окна игры) */
  run: (fn: () => Promise<Game>) => Promise<void>;
}

const INK = "#1b1b1b";

const Piece: React.FC<{ p: string; size: number }> = ({ p, size }) => {
  const white = isWhitePiece(p);
  const name = PIECE_ICON[p.toLowerCase()];
  if (!name) return null;
  return (
    <View style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
      {/* у белых фигур тёмный контур: два одинаковых значка, нижний чуть больше */}
      {white && <MaterialCommunityIcons name={name} size={size + 5} color={INK} style={{ position: "absolute" }} />}
      <MaterialCommunityIcons name={name} size={size} color={white ? "#fff" : INK} />
    </View>
  );
};

/** Шахматы: доска, выбор фигуры с подсказками ходов, превращение пешки. Правила и список разрешённых ходов держит сервер. */
export const ChessArena: React.FC<Props> = ({ game, myId, busy, run }) => {
  const { c } = useTheme();
  const { width, height } = useWindowDimensions();
  const s = game.state || {};
  const board: string = typeof s.b === "string" && s.b.length === 64 ? s.b : START_BOARD;
  const lm: number[] = Array.isArray(s.lm) ? s.lm : [];
  const last = s.last as { f: number; t: number } | undefined;
  const iAmHost = game.host_id === myId;
  const iAmPlayer = iAmHost || game.guest_id === myId;
  const flipped = iAmPlayer && !iAmHost;
  const myTurn = game.status === "playing" && game.turn === myId;

  const [sel, setSel] = useState<number | null>(null);
  const [promo, setPromo] = useState<{ from: number; to: number } | null>(null);

  // Пришёл новый ход (наш или соперника): выбор больше не нужен.
  useEffect(() => {
    setSel(null);
    setPromo(null);
  }, [game.move_no]);

  const dests = sel !== null ? movesFrom(lm, sel) : [];
  const size = Math.floor(Math.max(240, Math.min(width - 24, height * 0.56, 440)) / 8) * 8;
  const sq = size / 8;

  // Чей король под шахом: у того, кто сейчас ходит, а после мата — у проигравшего.
  let checkedWhite: boolean | null = null;
  if (s.chk) {
    if (game.status === "playing") checkedWhite = game.turn === game.host_id;
    else if (game.status === "finished" && s.why === "mate") checkedWhite = game.winner !== game.host_id;
  }
  const checkSq = checkedWhite === null ? -1 : board.indexOf(checkedWhite ? "K" : "k");

  const tap = (idx: number) => {
    if (!myTurn || busy || promo) return;
    const p = board[idx];
    if (sel !== null && dests.includes(idx)) {
      hapticTap();
      if (isPromotion(board, sel, idx)) {
        setPromo({ from: sel, to: idx });
        return;
      }
      const from = sel;
      setSel(null);
      run(() => api.gameMove(game.id, { from, to: idx }));
      return;
    }
    if (p !== "." && isWhitePiece(p) === iAmHost && movesFrom(lm, idx).length > 0) {
      hapticTap();
      setSel(sel === idx ? null : idx);
      return;
    }
    setSel(null);
  };

  const choose = (piece: string) => {
    if (!promo) return;
    const { from, to } = promo;
    setPromo(null);
    setSel(null);
    run(() => api.gameMove(game.id, { from, to, promo: piece }));
  };

  const rows = [];
  for (let r = 0; r < 8; r++) {
    const cells = [];
    for (let col = 0; col < 8; col++) {
      const idx = flipped ? (7 - r) * 8 + (7 - col) : r * 8 + col;
      const light = (Math.floor(idx / 8) + (idx % 8)) % 2 === 0;
      const p = board[idx];
      const isDest = dests.includes(idx);
      const overlay =
        idx === checkSq ? "rgba(239,68,68,0.6)" : idx === sel ? "rgba(255,214,10,0.7)" : last && (idx === last.f || idx === last.t) ? "rgba(255,214,10,0.38)" : null;
      const coord = light ? DARK_SQ : LIGHT_SQ;
      cells.push(
        <Pressable
          key={idx}
          onPress={() => tap(idx)}
          accessibilityLabel={`${squareName(idx)}, ${pieceLabel(p)}${isDest ? ", сюда можно сходить" : ""}`}
          style={{ width: sq, height: sq, backgroundColor: light ? LIGHT_SQ : DARK_SQ, alignItems: "center", justifyContent: "center" }}
        >
          {!!overlay && <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: overlay }]} />}
          {p !== "." && <Piece p={p} size={Math.round(sq * 0.82)} />}
          {isDest &&
            (p === "." ? (
              <View pointerEvents="none" style={{ position: "absolute", width: sq * 0.3, height: sq * 0.3, borderRadius: sq, backgroundColor: "rgba(0,0,0,0.28)" }} />
            ) : (
              <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: sq, borderWidth: sq * 0.09, borderColor: "rgba(0,0,0,0.28)" }]} />
            ))}
          {col === 0 && (
            <Text allowFontScaling={false} pointerEvents="none" style={[styles.coord, { top: 1, left: 2, color: coord }]}>
              {flipped ? r + 1 : 8 - r}
            </Text>
          )}
          {r === 7 && (
            <Text allowFontScaling={false} pointerEvents="none" style={[styles.coord, { bottom: 0, right: 2, color: coord }]}>
              {"abcdefgh"[idx % 8]}
            </Text>
          )}
        </Pressable>
      );
    }
    rows.push(
      <View key={r} style={{ flexDirection: "row" }}>
        {cells}
      </View>
    );
  }

  const myColorWhite = iAmHost;
  return (
    <View style={{ alignItems: "center" }}>
      <View style={{ width: size, height: size, borderRadius: 6, overflow: "hidden" }}>
        {rows}
        {!!promo && (
          <Pressable style={[StyleSheet.absoluteFill, styles.promoBack]} onPress={() => setPromo(null)} accessibilityLabel="Отменить выбор">
            <View style={[styles.promoBox, { backgroundColor: c.surface }]}>
              <Text maxFontSizeMultiplier={1.2} style={{ color: c.textSecondary, fontSize: 13, fontWeight: "600", marginBottom: 8 }}>
                Во что превратить пешку?
              </Text>
              <View style={{ flexDirection: "row", gap: 8 }}>
                {(["q", "r", "b", "n"] as const).map((k) => (
                  <Pressable
                    key={k}
                    onPress={() => choose(k)}
                    accessibilityLabel={pieceLabel(myColorWhite ? k.toUpperCase() : k)}
                    style={[styles.promoBtn, { width: sq * 1.05, height: sq * 1.05, backgroundColor: LIGHT_SQ }]}
                  >
                    <Piece p={myColorWhite ? k.toUpperCase() : k} size={Math.round(sq * 0.8)} />
                  </Pressable>
                ))}
              </View>
            </View>
          </Pressable>
        )}
      </View>
      {!!last && (
        <Text maxFontSizeMultiplier={1.2} style={{ color: c.textMuted, fontSize: 13, marginTop: 10 }}>
          Последний ход: {squareName(last.f)} → {squareName(last.t)}
        </Text>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  coord: { position: "absolute", fontSize: 9, fontWeight: "700", includeFontPadding: false },
  promoBack: { backgroundColor: "rgba(0,0,0,0.55)", alignItems: "center", justifyContent: "center" },
  promoBox: { paddingHorizontal: 14, paddingVertical: 12, borderRadius: 16, alignItems: "center" },
  promoBtn: { borderRadius: 10, alignItems: "center", justifyContent: "center" },
});
