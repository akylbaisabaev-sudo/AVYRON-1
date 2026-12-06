import React, { useEffect, useRef, useState } from "react";
import { stickerPreview } from "../lib/stickers";
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Chat, Message } from "../types";
import { useChat } from "../context/ChatContext";
import { useTheme } from "../theme/ThemeContext";
import { Avatar } from "./Avatar";
import { PressableScale } from "./PressableScale";
import { fileGlyph } from "./FileChip";
import { attachmentLabel } from "../context/ChatContext";
import { formatListTime } from "../lib/format";
import { searchMessages, SearchKind } from "../lib/api";

interface Props {
  query: string;
  kind: SearchKind;
  chatsById: Record<string, Chat>;
  /** чаты, чьи названия совпали с запросом (показываем сверху) */
  chatMatches?: Chat[];
  onOpenChat?: (chat: Chat) => void;
}

/** Подсветка найденного куска текста. */
const Highlighted: React.FC<{ text: string; q: string; color: string; accent: string }> = ({ text, q, color, accent }) => {
  const idx = q ? text.toLowerCase().indexOf(q.toLowerCase()) : -1;
  if (idx < 0) {
    return (
      <Text numberOfLines={1} style={{ color, fontSize: 13.5 }}>
        {text}
      </Text>
    );
  }
  // показываем с небольшим контекстом слева
  const start = Math.max(0, idx - 16);
  const pre = (start > 0 ? "…" : "") + text.slice(start, idx);
  const mid = text.slice(idx, idx + q.length);
  const post = text.slice(idx + q.length);
  return (
    <Text numberOfLines={1} style={{ color, fontSize: 13.5 }}>
      {pre}
      <Text style={{ color: accent, fontWeight: "700" }}>{mid}</Text>
      {post}
    </Text>
  );
};

export const MessageSearchResults: React.FC<Props> = ({ query, kind, chatsById, chatMatches = [], onOpenChat }) => {
  const { c } = useTheme();
  const { focusMessage } = useChat();
  const [results, setResults] = useState<Message[]>([]);
  const [loading, setLoading] = useState(false);
  const reqId = useRef(0);

  useEffect(() => {
    const q = query.trim();
    // для текстового поиска ждём 2+ символа; для фильтров медиа ищем сразу
    if (q.length < 2 && kind === "all") {
      setResults([]);
      setLoading(false);
      return;
    }
    const mine = ++reqId.current;
    setLoading(true);
    const t = setTimeout(async () => {
      try {
        const list = await searchMessages(q, kind);
        if (reqId.current === mine) setResults(list);
      } catch {
        if (reqId.current === mine) setResults([]);
      } finally {
        if (reqId.current === mine) setLoading(false);
      }
    }, 280);
    return () => clearTimeout(t);
  }, [query, kind]);

  const hasChats = kind === "all" && chatMatches.length > 0;

  if (loading && results.length === 0 && !hasChats) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={c.accent} />
      </View>
    );
  }

  if (!loading && results.length === 0 && !hasChats) {
    return (
      <View style={styles.center}>
        <Ionicons name="search" size={30} color={c.textMuted} />
        <Text style={{ color: c.textSecondary, marginTop: 8 }}>Ничего не нашлось</Text>
      </View>
    );
  }

  const header = (
    <View>
      {hasChats && (
        <>
          <Text style={[styles.section, { color: c.textSecondary }]}>Чаты</Text>
          {chatMatches.map((chat) => (
            <PressableScale
              key={chat.id}
              onPress={() => onOpenChat?.(chat)}
              scaleTo={0.985}
              style={styles.row}
            >
              <Avatar name={chat.title} url={chat.avatar_url || chat.other_user?.avatar_url} size={46} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text numberOfLines={1} style={[styles.title, { color: c.text }]}>
                  {chat.title}
                </Text>
                <Text numberOfLines={1} style={{ color: c.textSecondary, fontSize: 13.5, marginTop: 2 }}>
                  {chat.type === "group" ? "Группа" : chat.type === "channel" ? "Канал" : "Личный чат"}
                </Text>
              </View>
            </PressableScale>
          ))}
        </>
      )}
      {(results.length > 0 || loading) && (
        <Text style={[styles.section, { color: c.textSecondary }]}>
          {kind === "media" ? "Фото и видео" : kind === "file" ? "Файлы" : kind === "link" ? "Ссылки" : "Сообщения"}
        </Text>
      )}
    </View>
  );

  return (
    <ScrollView
      style={{ flex: 1 }}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ paddingBottom: 110 }}
    >
      {header}
      {results.map((item) => {
        const chat = chatsById[item.chat_id];
        const att = item.attachments?.[0];
        const preview = stickerPreview(item.content) || attachmentLabel(item.attachments);
        return (
          <PressableScale
            key={item.id}
            onPress={() => chat && focusMessage(chat, item.id)}
            scaleTo={0.985}
            style={styles.row}
          >
            {chat ? (
              <Avatar name={chat.title} url={chat.avatar_url || chat.other_user?.avatar_url} size={46} />
            ) : (
              <View style={[styles.fileIcon, { backgroundColor: c.accentSoft }]}>
                <Ionicons name="chatbubble" size={20} color={c.accent} />
              </View>
            )}
            <View style={{ flex: 1, minWidth: 0 }}>
              <View style={styles.titleRow}>
                <Text numberOfLines={1} style={[styles.title, { color: c.text }]}>
                  {chat?.title || "Чат"}
                </Text>
                <Text style={[styles.time, { color: c.textMuted }]}>{formatListTime(item.created_at)}</Text>
              </View>
              <View style={styles.snippetRow}>
                {att && att.type === "file" && <Ionicons name={fileGlyph(att.name, att.mime)} size={14} color={c.textMuted} style={{ marginRight: 5 }} />}
                {att && (att.type === "image" || att.type === "video") && (
                  <Ionicons name={att.type === "video" ? "videocam" : "image"} size={14} color={c.textMuted} style={{ marginRight: 5 }} />
                )}
                <Highlighted text={preview} q={query.trim()} color={c.textSecondary} accent={c.accent} />
              </View>
            </View>
          </PressableScale>
        );
      })}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  center: { flex: 1, paddingTop: 60, alignItems: "center" },
  section: { fontSize: 12.5, fontWeight: "700", textTransform: "uppercase", letterSpacing: 0.5, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 4 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 12, paddingVertical: 8 },
  fileIcon: { width: 46, height: 46, borderRadius: 23, alignItems: "center", justifyContent: "center" },
  titleRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  title: { fontSize: 15.5, fontWeight: "700", flexShrink: 1 },
  time: { fontSize: 12 },
  snippetRow: { flexDirection: "row", alignItems: "center", marginTop: 2 },
});
