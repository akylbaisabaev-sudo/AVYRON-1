import React, { useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Game } from "../types";
import { useTheme } from "../theme/ThemeContext";
import { BattleBoard } from "./BattleBoard";
import { GradientButton } from "./GradientButton";
import { PressableScale } from "./PressableScale";
import * as api from "../lib/api";
import { LastShot, randomFleet } from "../lib/battleship";
import { hapticTap } from "../lib/haptics";

interface Props {
  game: Game;
  myId?: string;
  busy: boolean;
  /** выполнить действие на сервере и показать результат (общая обвязка окна игры) */
  run: (fn: () => Promise<Game>) => Promise<void>;
  nameOf: (id?: string | null) => string;
}

const dotsFor = (res: LastShot["res"]) => (res === "miss" ? "мимо" : res === "hit" ? "попадание" : "корабль потоплен");

/** Морской бой: расстановка кораблей, потом стрельба по полю соперника. Правила и тайну расстановки держит сервер. */
export const BattleshipArena: React.FC<Props> = ({ game, myId, busy, run, nameOf }) => {
  const { c } = useTheme();
  const { width, height } = useWindowDimensions();
  const s = game.state || {};
  const iAmHost = game.host_id === myId;
  const iAmPlayer = iAmHost || game.guest_id === myId;
  const mySide: "h" | "g" = iAmHost ? "h" : "g";
  const oppSide: "h" | "g" = iAmHost ? "g" : "h";
  const phase: string = s.phase || "placing";
  const readyMe = !!s.ready?.[mySide];
  const myTurn = game.status === "playing" && game.turn === myId;
  const last = s.last as LastShot | undefined;

  const [draft, setDraft] = useState<number[][]>(() => randomFleet());
  const [myFleet, setMyFleet] = useState<number[][] | null>(null);

  // Свою расстановку знает только сервер: достаём её, когда она уже сохранена.
  useEffect(() => {
    if (!iAmPlayer || myFleet || (!readyMe && phase === "placing")) return;
    let alive = true;
    api
      .gameMyFleet(game.id)
      .then((f) => alive && f && setMyFleet(f))
      .catch(() => null);
    return () => {
      alive = false;
    };
  }, [game.id, game.move_no, iAmPlayer, readyMe, phase, myFleet]);

  const big = Math.max(220, Math.min(width - 32, height * 0.42, 380));
  const small = Math.max(150, Math.min(big * 0.6, 200));

  const shoot = (cell: number) => {
    if (!myTurn || busy) return;
    hapticTap();
    run(() => api.gameMove(game.id, { cell }));
  };

  const lastLine = (() => {
    if (!last) return "";
    if (iAmPlayer) {
      const mine = last.by === mySide;
      if (mine) return last.res === "miss" ? "Вы промахнулись" : last.res === "hit" ? "Вы попали! Стреляйте ещё" : "Вы потопили корабль! Стреляйте ещё";
      return last.res === "miss" ? "Соперник промахнулся" : last.res === "hit" ? "Соперник попал по вашему кораблю" : "Соперник потопил ваш корабль";
    }
    return `${nameOf(last.by === "h" ? game.host_id : game.guest_id)}: ${dotsFor(last.res)}`;
  })();

  const label = (text: string) => <Text style={{ color: c.textSecondary, fontSize: 13, fontWeight: "600", marginBottom: 6, marginTop: 4 }}>{text}</Text>;

  // ─── расстановка ───
  if (game.status === "playing" && phase === "placing") {
    if (!iAmPlayer) {
      return <Text style={{ color: c.textSecondary }}>Игроки расставляют корабли</Text>;
    }
    if (!readyMe) {
      return (
        <View style={{ alignItems: "center" }}>
          {label("Ваши корабли")}
          <BattleBoard size={big} ships={draft} />
          <Text style={{ color: c.textSecondary, textAlign: "center", marginTop: 10, maxWidth: 320 }}>
            Корабли расставлены случайно. Не нравится — нажмите «Перемешать».
          </Text>
          <View style={styles.row}>
            <PressableScale
              onPress={() => {
                hapticTap();
                setDraft(randomFleet());
              }}
              scaleTo={0.97}
              disabled={busy}
              accessibilityLabel="Перемешать корабли"
              style={[styles.shuffle, { backgroundColor: c.surfaceAlt }]}
            >
              <Ionicons name="shuffle" size={20} color={c.text} />
              <Text style={{ color: c.text, fontWeight: "700", fontSize: 15, marginLeft: 8 }}>Перемешать</Text>
            </PressableScale>
            <GradientButton title="Готов к бою" icon="checkmark" loading={busy} onPress={() => run(() => api.gamePlace(game.id, draft))} style={{ flex: 1 }} />
          </View>
        </View>
      );
    }
    return (
      <View style={{ alignItems: "center" }}>
        {label("Ваши корабли")}
        <BattleBoard size={big} ships={myFleet || draft} />
        <View style={{ flexDirection: "row", alignItems: "center", marginTop: 14, gap: 10 }}>
          <ActivityIndicator color={c.accent} />
          <Text style={{ color: c.textSecondary }}>Ждём, пока соперник расставит корабли</Text>
        </View>
      </View>
    );
  }

  const over = game.status === "finished";

  // ─── зритель: оба поля ───
  if (!iAmPlayer) {
    return (
      <View style={{ alignItems: "center" }}>
        {!!lastLine && <Text style={[styles.lastLine, { color: c.text }]}>{lastLine}</Text>}
        {label(nameOf(game.host_id))}
        <BattleBoard size={small} view={s.h} ships={over ? s.fh : null} last={last?.by === "g" ? last.cell : null} />
        {label(nameOf(game.guest_id))}
        <BattleBoard size={small} view={s.g} ships={over ? s.fg : null} last={last?.by === "h" ? last.cell : null} />
      </View>
    );
  }

  // ─── бой ───
  const enemyShips = over ? (s[`f${oppSide}`] as number[][] | undefined) : null;
  return (
    <View style={{ alignItems: "center" }}>
      {!!lastLine && <Text style={[styles.lastLine, { color: c.text }]}>{lastLine}</Text>}
      {label(myTurn ? "Поле соперника: стреляйте" : "Поле соперника")}
      <View style={{ opacity: myTurn || over ? 1 : 0.85 }}>
        <BattleBoard
          size={big}
          view={s[oppSide]}
          ships={enemyShips}
          last={last?.by === mySide ? last.cell : null}
          onPress={myTurn && !busy ? shoot : undefined}
          accessibilityLabel="Поле соперника"
        />
      </View>
      {label("Ваше поле")}
      <BattleBoard size={small} view={s[mySide]} ships={myFleet} last={last && last.by !== mySide ? last.cell : null} accessibilityLabel="Ваше поле" />
    </View>
  );
};

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 14, alignSelf: "stretch" },
  shuffle: { height: 50, borderRadius: 14, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", justifyContent: "center" },
  lastLine: { fontSize: 15, fontWeight: "700", marginBottom: 6, textAlign: "center" },
});
