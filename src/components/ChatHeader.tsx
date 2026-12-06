import React from "react";
import { type as ty } from "../theme/tokens";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Chat } from "../types";
import { useTheme } from "../theme/ThemeContext";
import { useLite } from "../context/SettingsContext";
import { Avatar } from "./Avatar";
import { IconButton } from "./IconButton";
import { TypingDots } from "./TypingDots";
import { ProfileBadges, VerifiedBadge } from "./Badges";
import { formatLastSeen, pluralRu } from "../lib/format";

interface ChatHeaderProps {
  chat: Chat;
  typingName?: string;
  showBack: boolean;
  onBack: () => void;
  onOpenInfo: () => void;
  onCall: (video: boolean) => void;
  onMenu: () => void;
  /** поиск по переписке; кнопка в шапке есть, пока хватает ширины */
  onSearch?: () => void;
  /** узкая панель: часть кнопок переезжает в меню «⋮» (там они тоже есть) */
  hideAudio?: boolean;
  hideSearch?: boolean;
}

const ICON = 22;

export const chatSubtitle = (chat: Chat) => {
  if (chat.type === "saved") return "заметки для себя";
  if (chat.type === "channel") {
    const n = chat.subscribers || 0;
    return `${n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, " ")} ${pluralRu(n, "подписчик", "подписчика", "подписчиков")}`;
  }
  if (chat.type === "group") {
    const n = (chat.members?.length || 0) + 1;
    const online = (chat.members || []).filter((m) => m.is_online).length + 1;
    return `${n} ${pluralRu(n, "участник", "участника", "участников")}, ${online} в сети`;
  }
  if (chat.other_user?.is_online) return "в сети";
  return formatLastSeen(chat.other_user?.last_seen);
};

export const ChatHeader: React.FC<ChatHeaderProps> = ({ chat, typingName, showBack, onBack, onOpenInfo, onCall, onMenu, onSearch, hideAudio, hideSearch }) => {
  const { c } = useTheme();
  const lite = useLite();
  const insets = useSafeAreaInsets();
  const online = chat.type === "direct" && chat.other_user?.is_online;

  return (
    <View style={[styles.header, { paddingTop: insets.top, backgroundColor: lite ? c.surface : c.glass, borderBottomColor: c.glassBorder }, lite ? null : ({ backdropFilter: "blur(22px) saturate(160%)", WebkitBackdropFilter: "blur(22px) saturate(160%)" } as object)]}>
      <View style={styles.inner}>
        {showBack && <IconButton name="chevron-back" size={26} onPress={onBack} accessibilityLabel="Назад" color={c.accent} />}
        <Pressable onPress={onOpenInfo} style={[styles.info, !showBack && { marginLeft: 8 }]} accessibilityRole="button" accessibilityLabel={`Профиль: ${chat.title}`}>
          <Avatar
            url={chat.avatar_url}
            name={chat.title}
            size={42}
            isOnline={!!online}
            variant={chat.type === "saved" ? "saved" : "default"}
          />
          <View style={styles.texts}>
            <View style={styles.titleRow}>
              <Text style={[styles.title, { color: c.text }]} numberOfLines={1}>
                {chat.title}
              </Text>
              {chat.is_verified && <VerifiedBadge size={15} />}
              <ProfileBadges profile={chat.other_user} size={15} />
              {chat.is_muted && <Ionicons name="volume-mute" size={14} color={c.textMuted} style={{ marginLeft: 4 }} />}
            </View>
            {typingName ? (
              <View style={styles.typingRow}>
                <Text style={[styles.subtitle, { color: c.accent }]}>
                  {chat.type === "group" ? `${typingName} печатает` : "печатает"}
                </Text>
                <View style={{ marginLeft: 4 }}>
                  <TypingDots color={c.accent} size={4} />
                </View>
              </View>
            ) : (
              <Text style={[styles.subtitle, { color: online ? c.online : c.textSecondary }]} numberOfLines={1}>
                {chatSubtitle(chat)}
              </Text>
            )}
          </View>
        </Pressable>
        {/* Все значки одного размера и с одинаковой областью нажатия */}
        {(chat.type === "direct" || chat.type === "group") && (
          <>
            <IconButton name="videocam-outline" size={ICON} onPress={() => onCall(true)} color={c.accent} accessibilityLabel="Видеозвонок" />
            {!hideAudio && <IconButton name="call-outline" size={ICON} onPress={() => onCall(false)} color={c.accent} accessibilityLabel="Аудиозвонок" />}
          </>
        )}
        {!!onSearch && !hideSearch && <IconButton name="search-outline" size={ICON} onPress={onSearch} color={c.accent} accessibilityLabel="Поиск по переписке" shortcut="mod+f" />}
        <IconButton name="ellipsis-vertical" size={ICON} onPress={onMenu} color={c.textSecondary} accessibilityLabel="Меню чата" />
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  header: { borderBottomWidth: StyleSheet.hairlineWidth, zIndex: 2 },
  inner: { height: 60, flexDirection: "row", alignItems: "center", paddingHorizontal: 4 },
  info: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", paddingVertical: 6 },
  texts: { marginLeft: 10, flex: 1, minWidth: 0 },
  titleRow: { flexDirection: "row", alignItems: "center" },
  title: { fontSize: ty.chatTitle, fontWeight: "700", flexShrink: 1, letterSpacing: -0.1 },
  subtitle: { fontSize: ty.status, marginTop: 1 },
  typingRow: { flexDirection: "row", alignItems: "center", marginTop: 1 },
});
