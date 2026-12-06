import React from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useTheme } from "../theme/ThemeContext";
import { BottomSheet } from "./BottomSheet";
import { comboLabel } from "../lib/hotkeys";

interface Props {
  visible: boolean;
  onClose: () => void;
}

/** Все сочетания клавиш в одном месте (открывается из меню чата или по Ctrl+/). */
const ROWS: { keys: string[]; label: string }[] = [
  { keys: ["mod+k"], label: "Быстрый поиск чатов и сообщений" },
  { keys: ["mod+f"], label: "Поиск внутри чата" },
  { keys: ["enter", "mod+enter"], label: "Отправить сообщение (Shift+Enter — новая строка)" },
  { keys: ["arrowup"], label: "Изменить последнее своё сообщение (когда поле пустое)" },
  { keys: ["escape"], label: "Закрыть окно или меню, отменить ответ и правку" },
  { keys: ["mod+shift+m"], label: "Отключить или включить уведомления чата" },
  { keys: ["mod+v"], label: "Вставить скриншот или скопированный файл" },
  { keys: ["mod+/"], label: "Показать эту подсказку" },
];

export const ShortcutsSheet: React.FC<Props> = ({ visible, onClose }) => {
  const { c } = useTheme();
  return (
    <BottomSheet visible={visible} onClose={onClose} heightRatio={0.7} compact>
      <Text style={[styles.title, { color: c.text }]}>Горячие клавиши</Text>
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 22 }}>
        {ROWS.map((r) => (
          <View key={r.label} style={[styles.row, { borderBottomColor: c.border }]}>
            <View style={styles.keys}>
              {r.keys.map((k, i) => (
                <React.Fragment key={k}>
                  {i > 0 && <Text style={{ color: c.textMuted, fontSize: 12 }}>или</Text>}
                  <View style={[styles.key, { backgroundColor: c.surfaceAlt, borderColor: c.glassBorder }]}>
                    <Text style={{ color: c.text, fontSize: 12.5, fontWeight: "700" }}>{comboLabel(k)}</Text>
                  </View>
                </React.Fragment>
              ))}
            </View>
            <Text style={{ color: c.textSecondary, fontSize: 14, flex: 1, textAlign: "right" }}>{r.label}</Text>
          </View>
        ))}
        <Text style={{ color: c.textMuted, fontSize: 12.5, marginTop: 14, lineHeight: 18 }}>
          Сочетания работают в веб-версии на компьютере и не заменяют системные: Ctrl+C, Ctrl+V и другие остаются как были.
        </Text>
      </ScrollView>
    </BottomSheet>
  );
};

const styles = StyleSheet.create({
  title: { fontSize: 20, fontWeight: "700", paddingHorizontal: 20, paddingTop: 18, paddingBottom: 10 },
  row: { flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  keys: { flexDirection: "row", alignItems: "center", gap: 6, minWidth: 130 },
  key: { paddingHorizontal: 8, height: 26, borderRadius: 7, borderWidth: 1, alignItems: "center", justifyContent: "center" },
});
