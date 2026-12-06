import React, { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useChat } from "../context/ChatContext";
import { useToast } from "../context/ToastContext";
import { BottomSheet } from "./BottomSheet";
import { GradientButton } from "./GradientButton";
import { PressableScale } from "./PressableScale";
import { Avatar } from "./Avatar";
import { useTheme } from "../theme/ThemeContext";
import { ChatFolder, FOLDER_COLORS, FOLDER_ICONS, FolderIcon } from "../types";
import { hapticTap } from "../lib/haptics";

interface Props {
  visible: boolean;
  onClose: () => void;
  /** если передан — режим редактирования, иначе создание */
  folder?: ChatFolder | null;
}

export const FolderEditorSheet: React.FC<Props> = ({ visible, onClose, folder }) => {
  const { c } = useTheme();
  const { chats, createCustomFolder, updateCustomFolder, setFolderChats } = useChat();
  const { showToast } = useToast();

  const [name, setName] = useState("");
  const [icon, setIcon] = useState<FolderIcon>("folder");
  const [color, setColor] = useState(FOLDER_COLORS[0]);
  const [selectedChats, setSelectedChats] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [step, setStep] = useState<"info" | "chats">("info");

  const isEdit = !!folder;

  useEffect(() => {
    if (visible) {
      if (folder) {
        setName(folder.name);
        setIcon(folder.icon);
        setColor(folder.color);
        setSelectedChats(new Set(folder.chat_ids));
      } else {
        setName("");
        setIcon("folder");
        setColor(FOLDER_COLORS[0]);
        setSelectedChats(new Set());
      }
      setStep("info");
    }
  }, [visible, folder]);

  const toggleChat = (chatId: string) => {
    hapticTap();
    setSelectedChats((prev) => {
      const next = new Set(prev);
      if (next.has(chatId)) next.delete(chatId);
      else next.add(chatId);
      return next;
    });
  };

  const handleSave = async () => {
    if (!name.trim()) {
      showToast("Введите название папки", "alert-circle");
      return;
    }
    setSaving(true);
    try {
      if (isEdit && folder) {
        await updateCustomFolder(folder.id, { name: name.trim(), icon, color });
        await setFolderChats(folder.id, Array.from(selectedChats));
        showToast("Папка обновлена", "checkmark-circle");
      } else {
        const id = await createCustomFolder(name.trim(), icon, color);
        if (selectedChats.size > 0) {
          await setFolderChats(id, Array.from(selectedChats));
        }
        showToast("Папка создана", "folder");
      }
      onClose();
    } catch (err: any) {
      showToast(err?.message || "Ошибка", "alert-circle");
    } finally {
      setSaving(false);
    }
  };

  return (
    <BottomSheet visible={visible} onClose={onClose} heightRatio={0.82}>
      <View style={{ flex: 1 }}>
        {/* Заголовок */}
        <View style={styles.header}>
          <Text style={[styles.title, { color: c.text }]}>
            {isEdit ? "Редактировать папку" : "Новая папка"}
          </Text>
          {step === "chats" && (
            <PressableScale onPress={() => setStep("info")} scaleTo={0.95}>
              <Text style={{ color: c.accent, fontWeight: "600", fontSize: 15 }}>Назад</Text>
            </PressableScale>
          )}
        </View>

        {step === "info" ? (
          <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
            {/* Превью */}
            <View style={[styles.preview, { backgroundColor: color + "18" }]}>
              <View style={[styles.previewIcon, { backgroundColor: color }]}>
                <Ionicons name={icon as any} size={28} color="#fff" />
              </View>
              <Text style={[styles.previewName, { color: c.text }]} numberOfLines={1}>
                {name || "Название"}
              </Text>
            </View>

            {/* Имя */}
            <Text style={[styles.label, { color: c.textSecondary }]}>Название</Text>
            <TextInput
              value={name}
              onChangeText={(t) => setName(t.slice(0, 40))}
              placeholder="Работа, Семья, Проекты…"
              placeholderTextColor={c.textMuted}
              style={[styles.input, { backgroundColor: c.surfaceAlt, color: c.text }, { outlineStyle: "none" } as object]}
              autoFocus={!isEdit}
              maxLength={40}
            />

            {/* Иконка */}
            <Text style={[styles.label, { color: c.textSecondary }]}>Иконка</Text>
            <View style={styles.grid}>
              {FOLDER_ICONS.map((ic) => {
                const active = ic === icon;
                return (
                  <Pressable
                    key={ic}
                    onPress={() => { hapticTap(); setIcon(ic); }}
                    style={[styles.iconBtn, { backgroundColor: active ? color + "22" : c.surfaceAlt, borderColor: active ? color : "transparent" }]}
                  >
                    <Ionicons name={ic as any} size={22} color={active ? color : c.textSecondary} />
                  </Pressable>
                );
              })}
            </View>

            {/* Цвет */}
            <Text style={[styles.label, { color: c.textSecondary }]}>Цвет</Text>
            <View style={styles.colorRow}>
              {FOLDER_COLORS.map((cl) => {
                const active = cl === color;
                return (
                  <Pressable
                    key={cl}
                    onPress={() => { hapticTap(); setColor(cl); }}
                    style={[styles.colorDot, { backgroundColor: cl, borderWidth: active ? 3 : 0, borderColor: c.text }]}
                  >
                    {active && <Ionicons name="checkmark" size={16} color="#fff" />}
                  </Pressable>
                );
              })}
            </View>

            <GradientButton
              title="Выбрать чаты"
              icon="chatbubbles"
              onPress={() => setStep("chats")}
              style={{ marginTop: 20 }}
            />
          </ScrollView>
        ) : (
          /* Шаг 2: выбор чатов */
          <View style={{ flex: 1 }}>
            <Text style={[styles.chatHint, { color: c.textSecondary }]}>
              Выбрано: {selectedChats.size} чат{selectedChats.size === 1 ? "" : selectedChats.size < 5 ? "а" : "ов"}
            </Text>
            <ScrollView contentContainerStyle={{ paddingBottom: 100 }}>
              {chats.map((chat) => {
                const on = selectedChats.has(chat.id);
                return (
                  <PressableScale
                    key={chat.id}
                    onPress={() => toggleChat(chat.id)}
                    scaleTo={0.98}
                    style={styles.chatRow}
                    hoverStyle={{ backgroundColor: c.hover }}
                  >
                    <Avatar url={chat.avatar_url || chat.other_user?.avatar_url} name={chat.title} size={42} />
                    <View style={{ flex: 1, marginLeft: 12 }}>
                      <Text style={{ color: c.text, fontSize: 15, fontWeight: "600" }} numberOfLines={1}>{chat.title}</Text>
                      <Text style={{ color: c.textSecondary, fontSize: 13 }} numberOfLines={1}>
                        {chat.type === "direct" ? "Личный" : chat.type === "group" ? "Группа" : chat.type === "channel" ? "Канал" : ""}
                      </Text>
                    </View>
                    <View style={[styles.check, { borderColor: on ? color : c.border, backgroundColor: on ? color : "transparent" }]}>
                      {on && <Ionicons name="checkmark" size={15} color="#fff" />}
                    </View>
                  </PressableScale>
                );
              })}
            </ScrollView>
            <View style={[styles.saveBar, { backgroundColor: c.surface, borderTopColor: c.border }]}>
              <GradientButton
                title={isEdit ? "Сохранить" : "Создать папку"}
                icon={isEdit ? "checkmark" : "add"}
                loading={saving}
                onPress={handleSave}
              />
            </View>
          </View>
        )}
      </View>
    </BottomSheet>
  );
};

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 20, paddingTop: 16, paddingBottom: 8 },
  title: { fontSize: 19, fontWeight: "800" },
  body: { padding: 20, paddingTop: 8 },
  preview: { alignItems: "center", justifyContent: "center", padding: 20, borderRadius: 20, marginBottom: 18 },
  previewIcon: { width: 56, height: 56, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  previewName: { fontSize: 17, fontWeight: "700", marginTop: 10 },
  label: { fontSize: 13, fontWeight: "600", textTransform: "uppercase", letterSpacing: 0.5, marginTop: 16, marginBottom: 8 },
  input: { height: 48, borderRadius: 14, paddingHorizontal: 14, fontSize: 16 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  iconBtn: { width: 46, height: 46, borderRadius: 14, alignItems: "center", justifyContent: "center", borderWidth: 2 },
  colorRow: { flexDirection: "row", gap: 10, flexWrap: "wrap" },
  colorDot: { width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center" },
  chatHint: { fontSize: 14, textAlign: "center", paddingVertical: 10, fontWeight: "600" },
  chatRow: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 10 },
  check: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  saveBar: { position: "absolute", bottom: 0, left: 0, right: 0, padding: 16, borderTopWidth: StyleSheet.hairlineWidth },
});
