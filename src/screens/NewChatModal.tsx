import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useChat } from "../context/ChatContext";
import { useToast } from "../context/ToastContext";
import { Avatar } from "../components/Avatar";
import { BottomSheet } from "../components/BottomSheet";
import { GradientButton } from "../components/GradientButton";
import { IconButton, IconName } from "../components/IconButton";
import { PressableScale } from "../components/PressableScale";
import { SearchBar } from "../components/SearchBar";
import { ProfileBadges } from "../components/Badges";
import { useTheme } from "../theme/ThemeContext";
import { Profile } from "../types";
import { hapticTap } from "../lib/haptics";

interface Props {
  visible: boolean;
  onClose: () => void;
  onSelectContact: (p: Profile) => void;
}

type Mode = "list" | "pick-group" | "pick-channel" | "name";

export const NewChatModal: React.FC<Props> = ({ visible, onClose, onSelectContact }) => {
  const { c } = useTheme();
  const { searchPeople, createGroup, openSavedMessages } = useChat();
  const { showToast } = useToast();

  const [mode, setMode] = useState<Mode>("list");
  const [search, setSearch] = useState("");
  const [people, setPeople] = useState<Profile[]>([]);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<Profile[]>([]);
  const [groupTitle, setGroupTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const reqId = useRef(0);

  useEffect(() => {
    if (visible) {
      setMode("list");
      setSearch("");
      setSelected([]);
      setGroupTitle("");
    }
  }, [visible]);

  // поиск людей на сервере, с небольшой задержкой после набора
  useEffect(() => {
    if (!visible) return;
    const id = ++reqId.current;
    setLoading(true);
    const t = setTimeout(async () => {
      const list = await searchPeople(search);
      if (id === reqId.current) {
        setPeople(list);
        setLoading(false);
      }
    }, search ? 280 : 0);
    return () => clearTimeout(t);
  }, [search, visible, searchPeople]);

  const isPicking = mode === "pick-group" || mode === "pick-channel";
  const chatType: "group" | "channel" = mode === "pick-channel" ? "channel" : "group";

  const toggleSelect = useCallback((p: Profile) => {
    hapticTap();
    setSelected((prev) => (prev.some((x) => x.id === p.id) ? prev.filter((x) => x.id !== p.id) : [...prev, p]));
  }, []);

  const submitGroup = async () => {
    const title = groupTitle.trim();
    if (!title) return;
    setBusy(true);
    const chat = await createGroup(title, chatType, selected);
    setBusy(false);
    if (chat) {
      onClose();
      showToast(chatType === "group" ? "Группа создана" : "Канал создан", "checkmark-circle");
    } else {
      showToast("Не получилось создать. Попробуйте ещё раз.", "alert-circle");
    }
  };

  const actions: { icon: IconName; label: string; color: string; onPress: () => void }[] = [
    { icon: "people", label: "Новая группа", color: "#3B82F6", onPress: () => setMode("pick-group") },
    { icon: "megaphone", label: "Новый канал", color: "#8B5CF6", onPress: () => setMode("pick-channel") },
    {
      icon: "bookmark",
      label: "Избранное",
      color: "#22C55E",
      onPress: () => {
        onClose();
        openSavedMessages();
      },
    },
  ];

  const title = mode === "name" ? (chatType === "group" ? "Название группы" : "Название канала") : isPicking ? "Кого добавить" : "Новое сообщение";

  const header = (
    <View style={styles.header}>
      {mode === "list" ? (
        <View style={{ width: 40 }} />
      ) : (
        <IconButton
          name="chevron-back"
          color={c.accent}
          onPress={() => setMode(mode === "name" ? (chatType === "channel" ? "pick-channel" : "pick-group") : "list")}
        />
      )}
      <Text style={[styles.title, { color: c.text }]}>{title}</Text>
      <IconButton name="close" onPress={onClose} color={c.textSecondary} />
    </View>
  );

  // ─── шаг 3: название группы ───
  if (mode === "name") {
    return (
      <BottomSheet visible={visible} onClose={onClose} heightRatio={0.6} scroll>
        {header}
        <View style={{ padding: 20 }}>
          <TextInput
            value={groupTitle}
            onChangeText={setGroupTitle}
            autoFocus
            maxLength={60}
            placeholder={chatType === "group" ? "Например: Друзья" : "Например: Новости AVYRON"}
            placeholderTextColor={c.textMuted}
            style={[styles.input, { backgroundColor: c.surfaceAlt, color: c.text }, { outlineStyle: "none" } as object]}
            onSubmitEditing={submitGroup}
          />
          <Text style={{ color: c.textSecondary, marginTop: 12, fontSize: 14 }}>
            {selected.length > 0 ? `Участников: ${selected.length}` : "Без участников — можно добавить позже"}
          </Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 14 }}>
            {selected.map((p) => (
              <View key={p.id} style={{ alignItems: "center", width: 64 }}>
                <Avatar url={p.avatar_url} name={p.display_name} size={48} />
                <Text style={{ color: c.textSecondary, fontSize: 11, marginTop: 4 }} numberOfLines={1}>
                  {p.display_name.split(" ")[0]}
                </Text>
              </View>
            ))}
          </ScrollView>
          <GradientButton
            title={chatType === "group" ? "Создать группу" : "Создать канал"}
            icon="checkmark"
            loading={busy}
            onPress={submitGroup}
            style={{ marginTop: 24 }}
          />
        </View>
      </BottomSheet>
    );
  }

  // ─── шаг 1 и 2: список людей ───
  return (
    <BottomSheet visible={visible} onClose={onClose}>
      {header}

      <View style={{ paddingHorizontal: 14, paddingBottom: 6 }}>
        <SearchBar value={search} onChangeText={setSearch} placeholder="Имя или @username" />
      </View>

      {isPicking && selected.length > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
          {selected.map((p) => (
            <Pressable key={p.id} onPress={() => toggleSelect(p)} style={[styles.chip, { backgroundColor: c.accentSoft }]}>
              <Avatar url={p.avatar_url} name={p.display_name} size={22} borderColor="transparent" />
              <Text style={{ color: c.accent, marginHorizontal: 6, fontWeight: "600", fontSize: 13.5 }}>
                {p.display_name.split(" ")[0]}
              </Text>
              <Ionicons name="close-circle" size={16} color={c.accent} />
            </Pressable>
          ))}
        </ScrollView>
      )}

      <FlatList
        data={people}
        keyExtractor={(p) => p.id}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: 90 }}
        ListHeaderComponent={
          !search && mode === "list" ? (
            <View style={{ paddingTop: 4 }}>
              {actions.map((a) => (
                <PressableScale key={a.label} onPress={a.onPress} style={styles.row} hoverStyle={{ backgroundColor: c.hover }} scaleTo={0.98}>
                  <View style={[styles.actionIcon, { backgroundColor: a.color }]}>
                    <Ionicons name={a.icon} size={20} color="#fff" />
                  </View>
                  <Text style={[styles.actionText, { color: c.text }]}>{a.label}</Text>
                </PressableScale>
              ))}
              <Text style={[styles.section, { color: c.textSecondary }]}>Ваши контакты</Text>
            </View>
          ) : undefined
        }
        renderItem={({ item }) => {
          const picked = selected.some((x) => x.id === item.id);
          return (
            <PressableScale
              onPress={() => (isPicking ? toggleSelect(item) : onSelectContact(item))}
              style={styles.row}
              hoverStyle={{ backgroundColor: c.hover }}
              scaleTo={0.98}
            >
              <Avatar url={item.avatar_url} name={item.display_name} size={46} isOnline={item.is_online} />
              <View style={{ flex: 1, marginLeft: 14 }}>
                <View style={{ flexDirection: "row", alignItems: "center" }}>
                  <Text style={{ color: c.text, fontSize: 16, fontWeight: "600" }} numberOfLines={1}>
                    {item.display_name}
                  </Text>
                  <ProfileBadges profile={item} size={14} animated={false} />
                </View>
                <Text style={{ color: item.is_online ? c.online : c.textSecondary, fontSize: 13.5, marginTop: 2 }}>
                  {item.is_online ? "в сети" : `@${item.username}`}
                </Text>
              </View>
              {isPicking && (
                <View style={[styles.check, { borderColor: picked ? c.accent : c.border, backgroundColor: picked ? c.accent : "transparent" }]}>
                  {picked && <Ionicons name="checkmark" size={15} color="#fff" />}
                </View>
              )}
            </PressableScale>
          );
        }}
        ListEmptyComponent={
          loading ? (
            <ActivityIndicator color={c.accent} style={{ marginTop: 28 }} />
          ) : (
            <View style={{ alignItems: "center", marginTop: 30, paddingHorizontal: 30 }}>
              <Text style={{ color: c.textSecondary, textAlign: "center" }}>
                {search ? "Никого не нашли. Введите минимум 2 символа и проверьте имя или @username." : "Контактов пока нет. Введите имя или @username в поиске выше, чтобы найти человека."}
              </Text>
            </View>
          )
        }
      />

      {isPicking && (
        <View style={[styles.footer, { backgroundColor: c.surface, borderTopColor: c.border }]}>
          <GradientButton
            title={`Далее${selected.length ? ` · ${selected.length}` : ""}`}
            icon="arrow-forward"
            onPress={() => setMode("name")}
          />
        </View>
      )}
    </BottomSheet>
  );
};

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 8, paddingTop: 8, paddingBottom: 8 },
  title: { fontSize: 17, fontWeight: "800", flex: 1, textAlign: "center" },
  row: { flexDirection: "row", alignItems: "center", paddingHorizontal: 14, paddingVertical: 8, marginHorizontal: 6, borderRadius: 16 },
  actionIcon: { width: 46, height: 46, borderRadius: 23, alignItems: "center", justifyContent: "center" },
  actionText: { marginLeft: 14, fontSize: 16, fontWeight: "600" },
  section: { fontSize: 13, fontWeight: "700", textTransform: "uppercase", letterSpacing: 0.6, paddingHorizontal: 20, paddingTop: 14, paddingBottom: 6 },
  check: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  chips: { paddingHorizontal: 14, paddingBottom: 8, gap: 8 },
  chip: { flexDirection: "row", alignItems: "center", borderRadius: 18, paddingLeft: 4, paddingRight: 8, height: 32 },
  input: { height: 52, borderRadius: 14, paddingHorizontal: 16, fontSize: 16 },
  footer: { position: "absolute", left: 0, right: 0, bottom: 0, padding: 14, borderTopWidth: StyleSheet.hairlineWidth },
});
