import React, { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { BottomSheet } from "./BottomSheet";
import { GradientButton } from "./GradientButton";
import { useTheme } from "../theme/ThemeContext";

export const MAX_TAGS = 5;
export const TAG_MAX_LEN = 24;

interface Props {
  visible: boolean;
  onClose: () => void;
  /** текущие теги сообщения */
  tags: string[];
  /** теги, уже использованные в «Избранном» — для быстрого выбора */
  suggestions: string[];
  onSave: (tags: string[]) => Promise<void> | void;
}

const clean = (s: string) => s.replace(/^#+/, "").trim().toLowerCase().slice(0, TAG_MAX_LEN);

/** Окно «Теги» для сохранённого сообщения (AVYRON Premium). */
export const TagEditorSheet: React.FC<Props> = ({ visible, onClose, tags, suggestions, onSave }) => {
  const { c } = useTheme();
  const [list, setList] = useState<string[]>(tags);
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (visible) {
      setList(tags);
      setText("");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const add = (raw: string) => {
    const t = clean(raw);
    if (!t) return;
    setList((prev) => (prev.includes(t) || prev.length >= MAX_TAGS ? prev : [...prev, t]));
    setText("");
  };

  const save = async () => {
    setSaving(true);
    try {
      // то, что осталось в поле ввода, тоже считаем тегом
      const t = clean(text);
      const next = t && !list.includes(t) && list.length < MAX_TAGS ? [...list, t] : list;
      await onSave(next);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const free = suggestions.filter((s) => !list.includes(s));

  return (
    <BottomSheet visible={visible} onClose={onClose} heightRatio={0.6} scroll>
      <View style={{ flexGrow: 1, paddingHorizontal: 20 }}>
        <Text style={[styles.title, { color: c.text }]}>Теги сообщения</Text>
        <Text style={{ color: c.textSecondary, fontSize: 13.5, marginTop: 4 }}>
          До {MAX_TAGS} тегов. По ним можно быстро найти сохранённое в «Избранном».
        </Text>

        <View style={styles.chips}>
          {list.map((t) => (
            <Pressable key={t} onPress={() => setList((p) => p.filter((x) => x !== t))} style={[styles.chip, { backgroundColor: c.accentSoft }]}>
              <Text style={{ color: c.accent, fontWeight: "700", fontSize: 14 }}>#{t}</Text>
              <Ionicons name="close" size={15} color={c.accent} style={{ marginLeft: 5 }} />
            </Pressable>
          ))}
          {list.length === 0 && <Text style={{ color: c.textMuted, fontSize: 14 }}>Тегов пока нет</Text>}
        </View>

        <View style={styles.inputRow}>
          <TextInput
            value={text}
            onChangeText={setText}
            onSubmitEditing={() => add(text)}
            placeholder="Новый тег, например работа"
            placeholderTextColor={c.textMuted}
            maxLength={TAG_MAX_LEN + 1}
            autoCapitalize="none"
            style={[styles.input, { backgroundColor: c.surfaceAlt, color: c.text }, { outlineStyle: "none" } as object]}
          />
          <Pressable onPress={() => add(text)} style={[styles.addBtn, { backgroundColor: c.accentSoft }]}>
            <Ionicons name="add" size={22} color={c.accent} />
          </Pressable>
        </View>

        {free.length > 0 && (
          <>
            <Text style={{ color: c.textSecondary, fontSize: 12.5, fontWeight: "700", marginTop: 16, marginBottom: 8 }}>УЖЕ ИСПОЛЬЗОВАННЫЕ</Text>
            <View style={styles.chips}>
              {free.slice(0, 12).map((t) => (
                <Pressable key={t} onPress={() => add(t)} style={[styles.chip, { backgroundColor: c.surfaceAlt }]}>
                  <Text style={{ color: c.text, fontSize: 14 }}>#{t}</Text>
                </Pressable>
              ))}
            </View>
          </>
        )}

        <GradientButton title="Готово" icon="checkmark" loading={saving} style={{ marginTop: "auto", marginBottom: 12 }} onPress={save} />
      </View>
    </BottomSheet>
  );
};

const styles = StyleSheet.create({
  title: { fontSize: 20, fontWeight: "800", marginTop: 4 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 14 },
  chip: { flexDirection: "row", alignItems: "center", paddingHorizontal: 12, height: 34, borderRadius: 17 },
  inputRow: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 16 },
  input: { flex: 1, height: 46, borderRadius: 14, paddingHorizontal: 14, fontSize: 15.5 },
  addBtn: { width: 46, height: 46, borderRadius: 14, alignItems: "center", justifyContent: "center" },
});
