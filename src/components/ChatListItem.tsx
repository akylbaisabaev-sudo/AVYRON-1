import React, { memo, useEffect, useRef } from "react";
import { stickerPreview } from "../lib/stickers";
import { Animated, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Chat } from "../types";
import { useTheme } from "../theme/ThemeContext";
import { Avatar } from "./Avatar";
import { PressableScale } from "./PressableScale";
import { TypingDots } from "./TypingDots";
import { ProfileBadges, VerifiedBadge } from "./Badges";
import { formatListTime } from "../lib/format";
import { attachmentLabel } from "../context/ChatContext";
import { LinearGradient } from "expo-linear-gradient";
import { ND, SPRING, easeOut } from "../lib/anim";

interface ChatListItemProps {
  chat: Chat;
  currentUserId?: string;
  typingName?: string;
  selected?: boolean;
  index?: number;
  animateIn?: boolean;
  onPress: () => void;
  onLongPress?: () => void;
}

export const Ticks: React.FC<{ status?: string; color: string; readColor: string; size?: number }> = ({ status, color, readColor, size = 16 }) => {
  if (status === "sending") return <Ionicons name="time-outline" size={size - 3} color={color} />;
  if (status === "sent") return <Ionicons name="checkmark" size={size} color={color} />;
  return <Ionicons name="checkmark-done" size={size} color={status === "read" ? readColor : color} />;
};

export const ChatListItem: React.FC<ChatListItemProps> = memo(
  ({ chat, currentUserId, typingName, selected, index = 0, animateIn, onPress, onLongPress }) => {
    const { c } = useTheme();
    const appear = useRef(new Animated.Value(animateIn ? 0 : 1)).current;

    useEffect(() => {
      if (!animateIn) return;
      Animated.timing(appear, {
        toValue: 1,
        duration: 520,
        delay: Math.min(index, 10) * 55,
        easing: easeOut,
        useNativeDriver: ND,
      }).start();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // значок подпрыгивает каждый раз, когда приходит новое сообщение
    const pop = useRef(new Animated.Value(1)).current;
    const prevUnread = useRef(chat.unread_count);
    useEffect(() => {
      if (chat.unread_count > prevUnread.current) {
        pop.setValue(0.5);
        Animated.spring(pop, { toValue: 1, useNativeDriver: ND, ...SPRING.bouncy }).start();
      }
      prevUnread.current = chat.unread_count;
    }, [chat.unread_count, pop]);

    const last = chat.last_message;
    const isMine = !!last && last.sender_id === currentUserId;
    const unread = chat.unread_count > 0;

    let preview: React.ReactNode;
    if (typingName) {
      preview = (
        <View style={styles.typingRow}>
          <Text style={[styles.snippet, { color: c.accent }]} numberOfLines={1}>
            {chat.type === "group" ? `${typingName} печатает` : "печатает"}
          </Text>
          <View style={{ marginLeft: 4 }}>
            <TypingDots color={c.accent} size={4} />
          </View>
        </View>
      );
    } else {
      const attLabel = attachmentLabel(last?.attachments);
      const body = last ? stickerPreview(last.content) || attLabel || "" : "Нет сообщений";
      const prefix =
        chat.type === "group" && last && !isMine && last.sender ? `${last.sender.display_name.split(" ")[0]}: ` : isMine && chat.type !== "saved" ? "" : "";
      preview = (
        <View style={styles.typingRow}>
          {isMine && chat.type !== "saved" && (
            <View style={{ marginRight: 3 }}>
              <Ticks status={last?.status || (last?.is_read ? "read" : "delivered")} color={c.textMuted} readColor={c.read} />
            </View>
          )}
          <Text style={[styles.snippet, { color: c.textSecondary }]} numberOfLines={1}>
            {prefix ? <Text style={{ color: c.text, fontWeight: "500" }}>{prefix}</Text> : null}
            {body}
          </Text>
        </View>
      );
    }

    return (
      <Animated.View
        style={{
          opacity: appear,
          transform: [{ translateY: appear.interpolate({ inputRange: [0, 1], outputRange: [22, 0] }) }, { scale: appear.interpolate({ inputRange: [0, 1], outputRange: [0.96, 1] }) }],
        }}
      >
        <PressableScale
          onPress={onPress}
          onLongPress={onLongPress}
          delayLongPress={350}
          scaleTo={0.985}
          style={[styles.container, selected && { backgroundColor: c.accentSoft }]}
          hoverStyle={!selected ? { backgroundColor: c.hover } : undefined}
          pressedStyle={!selected ? { backgroundColor: c.pressed } : undefined}
        >
          <Avatar
            url={chat.avatar_url}
            name={chat.title}
            size={56}
            isOnline={chat.type === "direct" && !!chat.other_user?.is_online}
            variant={chat.type === "saved" ? "saved" : "default"}
            borderColor={selected ? c.surfaceAlt : c.surface}
          />
          <View style={styles.content}>
            <View style={styles.topRow}>
              <View style={styles.titleRow}>
                {chat.type === "group" && <Ionicons name="people" size={14} color={c.textSecondary} style={{ marginRight: 4 }} />}
                {chat.type === "channel" && <Ionicons name="megaphone" size={14} color={c.textSecondary} style={{ marginRight: 4 }} />}
                <Text style={[styles.title, { color: c.text }]} numberOfLines={1}>
                  {chat.title}
                </Text>
                {chat.is_verified && <VerifiedBadge size={15} />}
                <ProfileBadges profile={chat.other_user} size={15} animated={false} />
                {chat.is_muted && <Ionicons name="volume-mute" size={14} color={c.textMuted} style={{ marginLeft: 4 }} />}
              </View>
              <Text style={[styles.time, { color: unread && !chat.is_muted ? c.accent : c.textMuted, fontWeight: unread ? "600" : "400" }]}>
                {formatListTime(last?.created_at || chat.updated_at)}
              </Text>
            </View>
            <View style={styles.bottomRow}>
              <View style={{ flex: 1, marginRight: 8 }}>{preview}</View>
              {unread ? (
                <Animated.View style={{ transform: [{ scale: pop }] }}>
                  {chat.is_muted ? (
                    <View style={[styles.badge, { backgroundColor: c.badgeMuted }]}>
                      <Text style={styles.badgeText}>{chat.unread_count > 99 ? "99+" : chat.unread_count}</Text>
                    </View>
                  ) : (
                    <LinearGradient
                      colors={c.outGradient}
                      start={{ x: 0, y: 0 }}
                      end={{ x: 1, y: 1 }}
                      style={[styles.badge, { boxShadow: `0 4px 12px -2px ${c.glow}` } as object]}
                    >
                      <Text style={styles.badgeText}>{chat.unread_count > 99 ? "99+" : chat.unread_count}</Text>
                    </LinearGradient>
                  )}
                </Animated.View>
              ) : chat.is_pinned ? (
                <Ionicons name="pin" size={15} color={c.textMuted} style={{ transform: [{ rotate: "45deg" }] }} />
              ) : null}
            </View>
          </View>
        </PressableScale>
      </Animated.View>
    );
  }
);

const styles = StyleSheet.create({
  container: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 9,
    marginHorizontal: 6,
    borderRadius: 20,
  },
  content: { flex: 1, marginLeft: 12, justifyContent: "center" },
  topRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 3 },
  titleRow: { flexDirection: "row", alignItems: "center", flex: 1, marginRight: 8 },
  title: { fontSize: 16, fontWeight: "700", flexShrink: 1, letterSpacing: -0.1 },
  time: { fontSize: 12.5 },
  bottomRow: { flexDirection: "row", alignItems: "center" },
  typingRow: { flexDirection: "row", alignItems: "center" },
  snippet: { fontSize: 14.5, flexShrink: 1, lineHeight: 20 },
  badge: { minWidth: 23, height: 23, borderRadius: 12, paddingHorizontal: 6, alignItems: "center", justifyContent: "center" },
  badgeText: { color: "#fff", fontSize: 12, fontWeight: "700" },
});
