import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Chat, hasPremium } from "../types";
import { useAuth } from "../context/AuthContext";
import { useChat } from "../context/ChatContext";
import { useToast } from "../context/ToastContext";
import { useTheme } from "../theme/ThemeContext";
import { Avatar } from "./Avatar";
import { PressableScale } from "./PressableScale";
import { formatListTime } from "../lib/format";
import * as api from "../lib/api";

interface Props {
  query: string;
  chatsById: Record<string, Chat>;
}

/** Глобальный поиск: публичные каналы по названию — для всех, сообщения внутри каналов — AVYRON Premium. */
export const GlobalSearchResults: React.FC<Props> = ({ query, chatsById }) => {
  const { c } = useTheme();
  const { user } = useAuth();
  const { showToast } = useToast();
  const { openChatById, focusMessage } = useChat();
  const premium = hasPremium(user);
  const [channels, setChannels] = useState<api.PublicChannel[]>([]);
  const [posts, setPosts] = useState<api.PublicPost[]>([]);
  const [loading, setLoading] = useState(false);
  const [joining, setJoining] = useState<string | null>(null);
  const reqId = useRef(0);
  const q = query.trim();

  useEffect(() => {
    if (q.length < 2) {
      setChannels([]);
      setPosts([]);
      setLoading(false);
      return;
    }
    const mine = ++reqId.current;
    setLoading(true);
    const t = setTimeout(async () => {
      try {
        const [ch, ps] = await Promise.all([api.searchPublicChannels(q), premium ? api.searchPublicPosts(q) : Promise.resolve([] as api.PublicPost[])]);
        if (reqId.current !== mine) return;
        setChannels(ch);
        setPosts(ps);
      } catch (err: any) {
        if (reqId.current !== mine) return;
        setChannels([]);
        setPosts([]);
        showToast(err?.message || "Не удалось выполнить поиск", "alert-circle");
      } finally {
        if (reqId.current === mine) setLoading(false);
      }
    }, 320);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, premium]);

  const openChannel = async (chatId: string, isMember: boolean, messageId?: string) => {
    try {
      if (!isMember) {
        setJoining(chatId);
        await api.joinPublicChannel(chatId);
        setChannels((l) => l.map((x) => (x.id === chatId ? { ...x, is_member: true, member_count: x.member_count + 1 } : x)));
        setPosts((l) => l.map((x) => (x.chat_id === chatId ? { ...x, is_member: true } : x)));
        showToast("Вы вступили в канал", "checkmark-circle");
      }
      const known = chatsById[chatId];
      if (known && messageId) focusMessage(known, messageId);
      else await openChatById(chatId);
    } catch (err: any) {
      showToast(err?.message || "Не удалось открыть канал", "alert-circle");
    } finally {
      setJoining(null);
    }
  };

  // без подписки каналы ищутся по названию, а поиск по сообщениям внутри каналов закрыт
  const premiumNote = !premium ? (
    <View style={[styles.note, { backgroundColor: c.accentSoft }]}>
      <Ionicons name="lock-closed" size={18} color={c.accent} />
      <Text style={{ color: c.text, fontSize: 13.5, lineHeight: 19, flex: 1, marginLeft: 10 }}>
        Поиск по сообщениям внутри каналов — функция AVYRON Premium.
      </Text>
    </View>
  ) : null;

  if (q.length < 2) {
    return (
      <View style={styles.center}>
        <Ionicons name="globe-outline" size={32} color={c.textMuted} />
        <Text style={{ color: c.textSecondary, marginTop: 8, textAlign: "center", paddingHorizontal: 36 }}>
          {premium ? "Введите название канала или слово из его сообщений" : "Введите название публичного канала"}
        </Text>
        {premiumNote && <View style={{ alignSelf: "stretch", marginTop: 22 }}>{premiumNote}</View>}
      </View>
    );
  }

  if (loading && channels.length === 0 && posts.length === 0) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={c.accent} />
      </View>
    );
  }

  if (!loading && channels.length === 0 && posts.length === 0) {
    return (
      <View style={styles.center}>
        <Ionicons name="search" size={30} color={c.textMuted} />
        <Text style={{ color: c.textSecondary, marginTop: 8 }}>{premium ? "В публичных каналах ничего не нашлось" : "Публичных каналов с таким названием нет"}</Text>
        {premiumNote && <View style={{ alignSelf: "stretch", marginTop: 22 }}>{premiumNote}</View>}
      </View>
    );
  }

  return (
    <ScrollView style={{ flex: 1 }} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 110 }}>
      {channels.length > 0 && <Text style={[styles.section, { color: c.textSecondary }]}>Каналы</Text>}
      {channels.map((ch) => (
        <PressableScale key={ch.id} onPress={() => openChannel(ch.id, ch.is_member)} scaleTo={0.985} style={styles.row}>
          <Avatar name={ch.title} url={ch.avatar_url} size={46} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text numberOfLines={1} style={[styles.title, { color: c.text }]}>
              {ch.title}
            </Text>
            <Text style={{ color: c.textSecondary, fontSize: 13.5, marginTop: 2 }}>
              Канал · {ch.member_count} подписчик{ch.member_count % 10 === 1 && ch.member_count % 100 !== 11 ? "" : ch.member_count % 10 >= 2 && ch.member_count % 10 <= 4 && (ch.member_count % 100 < 10 || ch.member_count % 100 >= 20) ? "а" : "ов"}
            </Text>
          </View>
          <View style={[styles.btn, { backgroundColor: ch.is_member ? c.surfaceAlt : c.accent }]}>
            {joining === ch.id ? (
              <ActivityIndicator size="small" color="#fff" />
            ) : (
              <Text style={{ color: ch.is_member ? c.textSecondary : "#fff", fontWeight: "700", fontSize: 13.5 }}>{ch.is_member ? "Открыть" : "Вступить"}</Text>
            )}
          </View>
        </PressableScale>
      ))}

      {premiumNote}
      {posts.length > 0 && <Text style={[styles.section, { color: c.textSecondary }]}>Сообщения в каналах</Text>}
      {posts.map((p) => (
        <PressableScale key={p.id} onPress={() => openChannel(p.chat_id, p.is_member, p.id)} scaleTo={0.985} style={styles.row}>
          <Avatar name={p.chat_title} url={p.chat_avatar} size={46} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <View style={styles.titleRow}>
              <Text numberOfLines={1} style={[styles.title, { color: c.text }]}>
                {p.chat_title}
              </Text>
              <Text style={{ color: c.textMuted, fontSize: 12 }}>{formatListTime(p.created_at)}</Text>
            </View>
            <Text numberOfLines={2} style={{ color: c.textSecondary, fontSize: 13.5, marginTop: 2 }}>
              {p.content}
            </Text>
          </View>
        </PressableScale>
      ))}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  center: { flex: 1, paddingTop: 60, alignItems: "center" },
  note: { flexDirection: "row", alignItems: "center", marginHorizontal: 12, marginTop: 14, padding: 12, borderRadius: 14 },
  section: { fontSize: 12.5, fontWeight: "700", textTransform: "uppercase", letterSpacing: 0.5, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 4 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 12, paddingVertical: 8 },
  titleRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  title: { fontSize: 15.5, fontWeight: "700", flexShrink: 1 },
  btn: { minWidth: 82, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center", paddingHorizontal: 12 },
});
