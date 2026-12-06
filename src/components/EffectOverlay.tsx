import React, { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { effectsSupported, EffectPlayer } from "./EffectPlayer";
import { subscribeEffects } from "../lib/emojiEffects";
import { useLite } from "../context/SettingsContext";

/**
 * Слой поверх чата, на котором проигрываются эффекты эмодзи. Не перехватывает нажатия.
 * Если включён «экономный режим» или ограничение анимации, эффекты не показываются.
 */
export const EffectOverlay: React.FC = () => {
  const lite = useLite();
  const [items, setItems] = useState<{ key: number; id: string }[]>([]);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const seq = useRef(0);

  useEffect(() => {
    if (lite || !effectsSupported()) return;
    return subscribeEffects((id) => {
      // одновременно не больше трёх, иначе слабые устройства начнут тормозить
      setItems((list) => [...list.slice(-2), { key: ++seq.current, id }]);
    });
  }, [lite]);

  const size = Math.min(box.w, box.h, 560);

  return (
    <View
      pointerEvents="none"
      style={StyleSheet.absoluteFill}
      onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
    >
      {size > 0 &&
        items.map((it) => (
          <View key={it.key} pointerEvents="none" style={[StyleSheet.absoluteFill, styles.center]}>
            <EffectPlayer id={it.id} size={size} onDone={() => setItems((list) => list.filter((x) => x.key !== it.key))} />
          </View>
        ))}
    </View>
  );
};

const styles = StyleSheet.create({
  center: { alignItems: "center", justifyContent: "center" },
});
