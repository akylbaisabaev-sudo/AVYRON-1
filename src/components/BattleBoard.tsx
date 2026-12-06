import React, { useMemo } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useTheme } from "../theme/ThemeContext";
import { SIZE } from "../lib/battleship";

interface Props {
  /** 100 символов: что известно о выстрелах по этому полю. «.» не стреляли, o мимо, x ранил, s потоплен */
  view?: string;
  /** корабли, которые показываем на поле (свои, или чужие после конца игры) */
  ships?: number[][] | null;
  /** сторона квадрата в пикселях */
  size: number;
  /** клетка последнего выстрела по этому полю */
  last?: number | null;
  /** нажатие на клетку (только для поля соперника в свой ход) */
  onPress?: (cell: number) => void;
  accessibilityLabel?: string;
}

/** Поле морского боя 10×10. Само ничего не решает: рисует то, что ему передали. */
export const BattleBoard: React.FC<Props> = React.memo(({ view = "", ships, size, last, onPress, accessibilityLabel }) => {
  const { c } = useTheme();
  const cell = Math.floor(size / SIZE);
  const shipSet = useMemo(() => new Set((ships || []).flat()), [ships]);
  const water = c.isDark ? "rgba(56,189,248,0.10)" : "rgba(2,132,199,0.10)";
  const shipColor = c.isDark ? "#94A3B8" : "#64748B";

  return (
    <View
      accessibilityLabel={accessibilityLabel}
      style={{ width: cell * SIZE + 2, height: cell * SIZE + 2, borderRadius: 10, borderWidth: 1, borderColor: c.border, overflow: "hidden", backgroundColor: c.surface }}
    >
      {Array.from({ length: SIZE }, (_, r) => (
        <View key={r} style={{ flexDirection: "row" }}>
          {Array.from({ length: SIZE }, (_, col) => {
            const i = r * SIZE + col;
            const v = view[i] || ".";
            const isShip = shipSet.has(i);
            const sunk = v === "s";
            const hit = v === "x";
            const miss = v === "o";
            const bg = sunk ? "#B91C1C" : isShip ? shipColor : hit ? "rgba(239,68,68,0.28)" : water;
            const body = (
              <View
                style={[
                  styles.cell,
                  { width: cell, height: cell, backgroundColor: bg, borderColor: last === i ? c.accent : c.border, borderWidth: last === i ? 2 : StyleSheet.hairlineWidth },
                ]}
              >
                {(hit || sunk) && (
                  <Text allowFontScaling={false} style={{ color: sunk ? "#fff" : "#EF4444", fontSize: cell * 0.62, fontWeight: "800", includeFontPadding: false, lineHeight: cell * 0.8 }}>
                    ✕
                  </Text>
                )}
                {miss && <View style={{ width: cell * 0.2, height: cell * 0.2, borderRadius: cell * 0.1, backgroundColor: c.textMuted }} />}
              </View>
            );
            if (onPress && v === ".") {
              return (
                <Pressable key={col} onPress={() => onPress(i)} accessibilityLabel={`Клетка ${r + 1}-${col + 1}`} style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}>
                  {body}
                </Pressable>
              );
            }
            return <View key={col}>{body}</View>;
          })}
        </View>
      ))}
    </View>
  );
});

const styles = StyleSheet.create({
  cell: { alignItems: "center", justifyContent: "center" },
});
