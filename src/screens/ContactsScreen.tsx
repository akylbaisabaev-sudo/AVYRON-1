import React, { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, SectionList, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import { useChat } from "../context/ChatContext";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { Avatar } from "../components/Avatar";
import { IconButton, IconName } from "../components/IconButton";
import { PressableScale } from "../components/PressableScale";
import { ScreenHeader } from "../components/ScreenHeader";
import { SearchBar } from "../components/SearchBar";
import { ProfileBadges } from "../components/Badges";
import { ContactEditSheet } from "../components/ContactEditSheet";
import { useTheme } from "../theme/ThemeContext";
import { Profile } from "../types";

interface Props {
  onOpenContact: (p: Profile) => void;
}

export const ContactsScreen: React.FC<Props> = ({ onOpenContact }) => {
  const { c } = useTheme();
  const { contacts, searchPeople, openSavedMessages, addContact } = useChat();
  const { user } = useAuth();
  const { showToast } = useToast();
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Profile[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [editing, setEditing] = useState<Profile | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const reqId = useRef(0);

  useEffect(() => {
    const query = q.trim();
    if (!query) {
      setResults(null);
      setLoading(false);
      return;
    }
    const id = ++reqId.current;
    setLoading(true);
    const t = setTimeout(async () => {
      const list = await searchPeople(query);
      if (id === reqId.current) {
        setResults(list);
        setLoading(false);
      }
    }, 280);
    return () => clearTimeout(t);
  }, [q, searchPeople]);

  const sections = useMemo(() => {
    const byName = (a: Profile, b: Profile) => a.display_name.localeCompare(b.display_name, "ru");
    // при поиске: сначала мои контакты, ниже остальные люди из AVYRON
    if (results) {
      const mine = results.filter((p) => p.is_contact).sort(byName);
      const others = results.filter((p) => !p.is_contact);
      const out: { title: string; data: Profile[] }[] = [];
      if (mine.length) out.push({ title: "Контакты", data: mine });
      if (others.length) out.push({ title: "Найдено в AVYRON", data: others });
      return out;
    }
    const map: Record<string, Profile[]> = {};
    [...contacts].sort(byName).forEach((p) => {
      const letter = (p.display_name[0] || "#").toUpperCase();
      (map[letter] = map[letter] || []).push(p);
    });
    return Object.keys(map)
      .sort((a, b) => a.localeCompare(b, "ru"))
      .map((k) => ({ title: k, data: map[k] }));
  }, [results, contacts]);

  const openEditor = (p: Profile) => {
    setEditing(p);
    setEditOpen(true);
  };

  const quickAdd = async (p: Profile) => {
    try {
      await addContact(p);
      showToast("Добавлен в контакты", "person-add");
    } catch (err: any) {
      showToast(err?.message || "Не получилось. Попробуйте ещё раз.", "alert-circle");
    }
  };

  const quick: { icon: IconName; label: string; onPress: () => void }[] = [
    { icon: "bookmark-outline", label: "Избранное", onPress: openSavedMessages },
    {
      icon: "share-social-outline",
      label: "Пригласить друзей",
      onPress: async () => {
        await Clipboard.setStringAsync(`Пиши мне в AVYRON — мой username @${user?.username || "avyron"}`);
        showToast("Приглашение скопировано", "share-social");
      },
    },
  ];

  return (
    <View style={styles.root}>
      <ScreenHeader
        title="Контакты"
        right={
          <IconButton
            name="person-add-outline"
            onPress={() => showToast("Введите имя или @username в поиске и нажмите «+»", "search")}
          />
        }
      >
        <View style={{ paddingHorizontal: 12, paddingBottom: 6 }}>
          <SearchBar value={q} onChangeText={setQ} placeholder="Найти по имени или @username" />
        </View>
      </ScreenHeader>

      <SectionList
        sections={sections}
        keyExtractor={(p) => p.id}
        stickySectionHeadersEnabled
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: 110 }}
        ListHeaderComponent={
          q ? undefined : (
            <View style={{ paddingTop: 4 }}>
              {quick.map((a) => (
                <PressableScale key={a.label} onPress={a.onPress} style={styles.row} hoverStyle={{ backgroundColor: c.hover }} scaleTo={0.98}>
                  <View style={[styles.quickIcon, { backgroundColor: c.accentSoft }]}>
                    <Ionicons name={a.icon} size={22} color={c.accent} />
                  </View>
                  <Text style={[styles.quickText, { color: c.accent }]}>{a.label}</Text>
                </PressableScale>
              ))}
            </View>
          )
        }
        renderSectionHeader={({ section }) => (
          <View style={[styles.sectionHeader, { backgroundColor: c.surface }]}>
            <Text style={{ color: c.accent, fontWeight: "800", fontSize: 14 }}>{section.title}</Text>
          </View>
        )}
        renderItem={({ item }) => (
          <View style={styles.rowWrap}>
            <PressableScale onPress={() => onOpenContact(item)} style={styles.rowMain} hoverStyle={{ backgroundColor: c.hover }} scaleTo={0.985}>
              <Avatar url={item.avatar_url} name={item.display_name} size={48} isOnline={item.is_online} />
              <View style={{ marginLeft: 14, flex: 1 }}>
                <View style={{ flexDirection: "row", alignItems: "center" }}>
                  <Text style={{ color: c.text, fontSize: 16, fontWeight: "600", flexShrink: 1 }} numberOfLines={1}>
                    {item.display_name}
                  </Text>
                  <ProfileBadges profile={item} size={14} animated={false} />
                </View>
                <Text style={{ color: item.is_online ? c.online : c.textSecondary, fontSize: 13.5, marginTop: 2 }} numberOfLines={1}>
                  {item.is_online ? "в сети" : item.original_name ? `${item.original_name} · @${item.username}` : `@${item.username}`}
                </Text>
              </View>
            </PressableScale>
            {item.is_contact ? (
              <PressableScale onPress={() => openEditor(item)} style={styles.sideBtn} scaleTo={0.9} accessibilityLabel="Изменить контакт">
                <Ionicons name="create-outline" size={21} color={c.textMuted} />
              </PressableScale>
            ) : (
              <PressableScale onPress={() => quickAdd(item)} style={[styles.sideBtn, { backgroundColor: c.accentSoft }]} scaleTo={0.9} accessibilityLabel="Добавить в контакты">
                <Ionicons name="person-add-outline" size={20} color={c.accent} />
              </PressableScale>
            )}
          </View>
        )}
        ListEmptyComponent={
          loading ? (
            <ActivityIndicator color={c.accent} style={{ marginTop: 40 }} />
          ) : (
            <View style={{ alignItems: "center", marginTop: 40, paddingHorizontal: 32 }}>
              <View style={[styles.quickIcon, { backgroundColor: c.accentSoft, width: 72, height: 72, borderRadius: 36 }]}>
                <Ionicons name="people-outline" size={32} color={c.accent} />
              </View>
              <Text style={{ color: c.text, fontSize: 17, fontWeight: "700", marginTop: 14 }}>
                {q ? "Никого не нашли" : "Пока никого нет"}
              </Text>
              <Text style={{ color: c.textSecondary, textAlign: "center", marginTop: 6, lineHeight: 20 }}>
                {q
                  ? "Введите минимум 2 символа и проверьте написание имени или @username"
                  : "Здесь появятся люди, с которыми вы переписываетесь. Чтобы найти нового человека, введите его имя или @username в поиске выше."}
              </Text>
            </View>
          )
        }
      />

      <ContactEditSheet visible={editOpen} onClose={() => setEditOpen(false)} profile={editing} />
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1 },
  row: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 8, marginHorizontal: 6, borderRadius: 16 },
  rowWrap: { flexDirection: "row", alignItems: "center", marginHorizontal: 6 },
  rowMain: { flex: 1, flexDirection: "row", alignItems: "center", paddingLeft: 10, paddingRight: 6, paddingVertical: 8, borderRadius: 16 },
  sideBtn: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", marginLeft: 4, marginRight: 8 },
  quickIcon: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  quickText: { marginLeft: 14, fontSize: 16, fontWeight: "600" },
  sectionHeader: { paddingHorizontal: 22, paddingTop: 12, paddingBottom: 4 },
});
