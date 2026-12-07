import React, { useEffect, useRef, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "../theme/ThemeContext";
import { BattleBoard } from "./BattleBoard";
import { PressableScale } from "./PressableScale";
import { canPlaceShip, FLEET_SIZE, isHorizontal, randomFleet, remainingShips, shipAt, shipIndexAt } from "../lib/battleship";
import { hapticTap } from "../lib/haptics";

interface Props {
  size: number;
  ships: number[][];
  onChange: (ships: number[][]) => void;
  disabled?: boolean;
}

const LENS = [4, 3, 2, 1];
const deckWord = (n: number) => (n === 1 ? "однопалубный" : n === 2 ? "двухпалубный" : n === 3 ? "трёхпалубный" : "четырёхпалубный");

/**
 * Расстановка кораблей вручную. Выберите корабль внизу, при необходимости поверните, нажмите на клетку.
 * Нажатие на уже стоящий корабль снимает его, чтобы поставить заново. Правила: корабли не касаются друг друга.
 */
export const FleetEditor: React.FC<Props> = ({ size, ships, onChange, disabled }) => {
  const { c } = useTheme();
  const [len, setLen] = useState(4);
  const [horizontal, setHorizontal] = useState(true);
  const [lastCell, setLastCell] = useState<number | null>(null);
  const [hint, setHint] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  const left = remainingShips(ships);
  const placed = ships.length;
  const flash = (text: string) => {
    setHint(text);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setHint(""), 2600);
  };
  /** Длина, которую выбрать после изменения расстановки: сначала текущая, если ещё есть, иначе самая большая из оставшихся. */
  const nextLen = (rest: Record<number, number>, prefer: number) => (rest[prefer] > 0 ? prefer : LENS.find((l) => rest[l] > 0) ?? prefer);

  const tap = (cell: number) => {
    if (disabled) return;
    const at = shipIndexAt(ships, cell);
    if (at >= 0) {
      // снять корабль и взять его в руки
      hapticTap();
      const ship = ships[at];
      setLen(ship.length);
      setHorizontal(isHorizontal(ship));
      setLastCell(null);
      onChange(ships.filter((_, i) => i !== at));
      return;
    }
    if (!(left[len] > 0)) {
      flash(`Все ${deckWord(len)} корабли уже стоят. Выберите другой или снимите один нажатием`);
      return;
    }
    const cells = shipAt(len, cell, horizontal);
    if (!canPlaceShip(ships, cells)) {
      flash("Сюда нельзя: корабли не должны стоять рядом, даже углом");
      return;
    }
    hapticTap();
    const next = [...ships, cells];
    setLastCell(cells[0]);
    setHint("");
    onChange(next);
    setLen(nextLen(remainingShips(next), len));
  };

  const shuffle = () => {
    hapticTap();
    const next = randomFleet();
    setLastCell(null);
    setHint("");
    onChange(next);
  };
  const clear = () => {
    hapticTap();
    setLastCell(null);
    setHint("");
    setLen(4);
    setHorizontal(true);
    onChange([]);
  };

  const btn = (icon: React.ComponentProps<typeof Ionicons>["name"], title: string, onPress: () => void, flex?: boolean) => (
    <PressableScale
      onPress={onPress}
      scaleTo={0.97}
      disabled={disabled}
      accessibilityLabel={title}
      containerStyle={flex ? { flex: 1 } : undefined}
      style={[styles.tool, { backgroundColor: c.surfaceAlt }]}
    >
      <Ionicons name={icon} size={18} color={c.text} />
      <Text maxFontSizeMultiplier={1.15} numberOfLines={1} style={{ color: c.text, fontWeight: "700", fontSize: 14, marginLeft: 6 }}>
        {title}
      </Text>
    </PressableScale>
  );

  return (
    <View style={{ alignItems: "center", alignSelf: "stretch" }}>
      <BattleBoard size={size} ships={ships} last={lastCell} onPress={tap} accessibilityLabel="Ваше поле: нажмите на клетку, чтобы поставить корабль" />

      <Text maxFontSizeMultiplier={1.2} style={{ color: c.textSecondary, fontSize: 13, marginTop: 10, textAlign: "center", minHeight: 18 }}>
        {hint || `Поставлено ${placed} из ${FLEET_SIZE}`}
      </Text>

      <View style={styles.dock}>
        {LENS.map((l) => {
          const on = len === l;
          const none = !(left[l] > 0);
          return (
            <PressableScale
              key={l}
              onPress={() => {
                hapticTap();
                setLen(l);
              }}
              scaleTo={0.96}
              disabled={disabled}
              accessibilityLabel={`${deckWord(l)}, осталось ${left[l]}`}
              accessibilityState={{ selected: on }}
              containerStyle={{ flex: 1 }}
              style={[styles.chip, { backgroundColor: on ? c.accentSoft : c.surfaceAlt, borderColor: on ? c.accent : "transparent", opacity: none ? 0.45 : 1 }]}
            >
              <View style={{ flexDirection: "row", gap: 2 }}>
                {Array.from({ length: l }, (_, i) => (
                  <View key={i} style={{ width: 9, height: 9, borderRadius: 2, backgroundColor: on ? c.accent : c.textMuted }} />
                ))}
              </View>
              <Text maxFontSizeMultiplier={1.15} style={{ color: on ? c.accent : c.text, fontWeight: "800", fontSize: 14, marginTop: 5 }}>
                ×{left[l]}
              </Text>
            </PressableScale>
          );
        })}
      </View>

      <View style={styles.row}>
        {btn(horizontal ? "swap-horizontal" : "swap-vertical", "Повернуть", () => {
          hapticTap();
          setHorizontal((h) => !h);
        }, true)}
        {btn("shuffle", "Случайно", shuffle, true)}
        {btn("trash-outline", "Очистить", clear, true)}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  dock: { flexDirection: "row", gap: 8, marginTop: 8, alignSelf: "stretch" },
  chip: { height: 62, borderRadius: 14, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  row: { flexDirection: "row", gap: 8, marginTop: 10, alignSelf: "stretch" },
  tool: { height: 44, borderRadius: 14, paddingHorizontal: 8, flexDirection: "row", alignItems: "center", justifyContent: "center" },
});
