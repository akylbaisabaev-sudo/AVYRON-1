import React, { useEffect, useMemo, useState } from "react";
import { FlatList, StyleSheet, Text, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { BottomSheet } from "./BottomSheet";
import { Avatar } from "./Avatar";
import { GradientButton } from "./GradientButton";
import { PressableScale } from "./PressableScale";
import { useTheme } from "../theme/ThemeContext";
import { useChat } from "../context/ChatContext";
import { Chat } from "../types";
import { hapticTap } from "../lib/haptics";

interface Props {
  visible: boolean;
  /** сколько сообщений пересылаем */
  count: number;
  onClose: () => void;
  onForward: (chatIds: string[]) => void;
}

const MAX_TARGETS = 10;

/** Выбор чатов, куда переслать сообщения. Каналы не предлагаем: писать в них может только владелец. */
export const ForwardSheet: React.FC<Props> = ({ visible, count, onClose, onForward }) => {
  const { c } = useTheme();
  const { chats } = useChat();
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<string[]>([]);

  useEffect(() => {
    if (visible) {
      setQ("");
      setPicked([]);
    }
  }, [visible]);

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return chats.filter((ch) => ch.type !== "channel" && (!needle || ch.title.toLowerCase().includes(needle)));
  }, [chats, q]);

  const toggle = (id: string) => {
    hapticTap();
    setPicked((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : prev.length >= MAX_TARGETS ? prev : [...prev, id]));
  };

  const renderItem = ({ item }: { item: Chat }) => {
    const on = picked.includes(item.id);
    return (
      <PressableScale onPress={() => toggle(item.id)} scaleTo={0.99} style={styles.row} hoverStyle={{ backgroundColor: c.hover }} accessibilityLabel={item.title}>
        <Avatar url={item.avatar_url || item.other_user?.avatar_url} name={item.title} size={42} variant={item.type === "saved" ? "saved" : "default"} />
        <View style={{ flex: 1, marginLeft: 12 }}>
          <Text style={{ color: c.text, fontSize: 15.5, fontWeight: "600" }} numberOfLines={1}>
            {item.title}
          </Text>
          <Text style={{ color: c.textSecondary, fontSize: 12.5 }}>{item.type === "saved" ? "заметки для себя" : item.type === "group" ? "группа" : "личный чат"}</Text>
        </View>
        <View style={[styles.check, { borderColor: on ? c.accent : c.textMuted, backgroundColor: on ? c.accent : "transparent" }]}>
          {on && <Ionicons name="checkmark" size={15} color="#fff" />}
        </View>
      </PressableScale>
    );
  };

  return (
    <BottomSheet visible={visible} onClose={onClose} heightRatio={0.85}>
      <View style={styles.head}>
        <Text style={{ color: c.text, fontSize: 17, fontWeight: "700", flex: 1 }}>Переслать {count > 1 ? `(${count})` : ""}</Text>
      </View>
      <View style={[styles.search, { backgroundColor: c.surfaceAlt, borderColor: c.glassBorder }]}>
        <Ionicons name="search" size={18} color={c.textMuted} />
        <TextInput
          value={q}
          onChangeText={setQ}
          placeholder="Поиск по чатам"
          placeholderTextColor={c.textMuted}
          style={[styles.input, { color: c.text }, { outlineStyle: "none" } as object]}
        />
      </View>
      <FlatList
        data={list}
        keyExtractor={(i) => i.id}
        renderItem={renderItem}
        style={{ flex: 1 }}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={<Text style={{ color: c.textSecondary, textAlign: "center", marginTop: 30 }}>Чатов не найдено</Text>}
      />
      <View style={[styles.footer, { borderTopColor: c.border }]}>
        <GradientButton
          title={picked.length ? `Переслать · ${picked.length}` : "Выберите чат"}
          icon="arrow-redo"
          onPress={() => {
            if (picked.length) onForward(picked);
          }}
          style={{ opacity: picked.length ? 1 : 0.5 }}
        />
        {picked.length >= MAX_TARGETS && <Text style={{ color: c.textMuted, fontSize: 12, textAlign: "center", marginTop: 6 }}>Можно выбрать не больше {MAX_TARGETS} чатов</Text>}
      </View>
    </BottomSheet>
  );
};

const styles = StyleSheet.create({
  head: { flexDirection: "row", alignItems: "center", paddingHorizontal: 18, paddingTop: 14, paddingBottom: 8 },
  search: { flexDirection: "row", alignItems: "center", gap: 8, marginHorizontal: 16, marginBottom: 6, height: 42, borderRadius: 21, borderWidth: 1, paddingHorizontal: 14 },
  input: { flex: 1, fontSize: 15, height: 42 },
  row: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 9 },
  check: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  footer: { padding: 14, borderTopWidth: StyleSheet.hairlineWidth },
});
