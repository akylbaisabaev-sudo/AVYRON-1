import React, { useMemo, useState } from "react";
import { FlatList, StyleSheet, Text, TextInput, View, Platform } from "react-native";
import { useTheme } from "../theme/ThemeContext";
import { useChat } from "../context/ChatContext";
import { Profile } from "../types";
import { BottomSheet } from "./BottomSheet";
import { Avatar } from "./Avatar";
import { PressableScale } from "./PressableScale";

interface Props {
  visible: boolean;
  onClose: () => void;
  onPick: (p: Profile) => void;
}

/** Выбор контакта из своей записной книжки, чтобы отправить его карточкой. */
export const ContactPickerSheet: React.FC<Props> = ({ visible, onClose, onPick }) => {
  const { c } = useTheme();
  const { contacts } = useChat();
  const [q, setQ] = useState("");
  const list = useMemo(() => {
    const needle = q.trim().toLowerCase().replace(/^@/, "");
    if (!needle) return contacts;
    return contacts.filter((p) => p.display_name.toLowerCase().includes(needle) || p.username.toLowerCase().includes(needle) || (p.phone || "").includes(needle));
  }, [contacts, q]);

  return (
    <BottomSheet visible={visible} onClose={onClose} heightRatio={0.75}>
      <Text style={[styles.title, { color: c.text }]}>Отправить контакт</Text>
      <View style={[styles.search, { backgroundColor: c.surfaceAlt, borderColor: c.glassBorder }]}>
        <TextInput
          value={q}
          onChangeText={setQ}
          placeholder="Поиск по имени или @username"
          placeholderTextColor={c.textMuted}
          style={[styles.input, { color: c.text }, Platform.OS === "web" && ({ outlineStyle: "none" } as object)]}
        />
      </View>
      <FlatList
        data={list}
        keyExtractor={(p) => p.id}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: 16, flexGrow: 1 }}
        ListEmptyComponent={
          <View style={styles.empty}>
            <Text style={{ color: c.textSecondary, textAlign: "center", lineHeight: 21 }}>
              {contacts.length ? "Никого не найдено" : "У вас пока нет контактов. Добавьте человека в «Контакты», и его можно будет отправить карточкой."}
            </Text>
          </View>
        }
        renderItem={({ item }) => (
          <PressableScale
            onPress={() => {
              setQ("");
              onPick(item);
            }}
            scaleTo={0.985}
            hoverStyle={{ backgroundColor: c.hover }}
            style={styles.row}
            accessibilityLabel={`Отправить контакт ${item.display_name}`}
          >
            <Avatar url={item.avatar_url} name={item.display_name} size={44} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={{ color: c.text, fontSize: 16, fontWeight: "600" }} numberOfLines={1}>
                {item.display_name}
              </Text>
              <Text style={{ color: c.textSecondary, fontSize: 13 }} numberOfLines={1}>
                @{item.username}
              </Text>
            </View>
          </PressableScale>
        )}
      />
    </BottomSheet>
  );
};

const styles = StyleSheet.create({
  title: { fontSize: 18, fontWeight: "700", paddingHorizontal: 20, paddingTop: 18, paddingBottom: 10 },
  search: { marginHorizontal: 16, marginBottom: 8, borderRadius: 14, borderWidth: 1, paddingHorizontal: 12, height: 44, justifyContent: "center" },
  input: { fontSize: 16, height: 40 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 20, paddingVertical: 9 },
  empty: { padding: 28, alignItems: "center" },
});
