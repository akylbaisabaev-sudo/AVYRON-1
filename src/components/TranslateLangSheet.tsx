import React from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { BottomSheet } from "./BottomSheet";
import { PressableScale } from "./PressableScale";
import { useTheme } from "../theme/ThemeContext";
import { FONT_DISPLAY } from "../lib/anim";
import { hapticTap } from "../lib/haptics";
import { setTargetLang, TRANSLATE_LANGS, useTargetLang } from "../lib/translate";

interface Props {
  visible: boolean;
  onClose: () => void;
}

/** Выбор языка, на который переводятся сообщения. */
export const TranslateLangSheet: React.FC<Props> = ({ visible, onClose }) => {
  const { c } = useTheme();
  const cur = useTargetLang();
  return (
    <BottomSheet visible={visible} onClose={onClose} heightRatio={0.78}>
      <View style={styles.head}>
        <Text maxFontSizeMultiplier={1.2} style={{ color: c.text, fontFamily: FONT_DISPLAY, fontSize: 22 }}>
          Язык перевода
        </Text>
        <Text maxFontSizeMultiplier={1.2} style={{ color: c.textSecondary, fontSize: 14, marginTop: 4 }}>
          На него переводятся сообщения, когда вы нажимаете «Перевести»
        </Text>
      </View>
      <ScrollView contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: 24 }} showsVerticalScrollIndicator={false}>
        {TRANSLATE_LANGS.map((l) => {
          const on = l.code === cur;
          return (
            <PressableScale
              key={l.code}
              scaleTo={0.98}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              accessibilityLabel={l.name}
              onPress={() => {
                hapticTap();
                setTargetLang(l.code);
                onClose();
              }}
              style={[styles.row, { backgroundColor: on ? c.accentSoft : "transparent" }]}
            >
              <Text maxFontSizeMultiplier={1.2} style={{ color: c.text, fontSize: 16, fontWeight: on ? "700" : "500", flex: 1 }}>
                {l.name}
              </Text>
              {on && <Ionicons name="checkmark" size={20} color={c.accent} />}
            </PressableScale>
          );
        })}
      </ScrollView>
    </BottomSheet>
  );
};

const styles = StyleSheet.create({
  head: { paddingHorizontal: 20, paddingTop: 18, paddingBottom: 12 },
  row: { flexDirection: "row", alignItems: "center", minHeight: 50, paddingHorizontal: 12, borderRadius: 14 },
});
