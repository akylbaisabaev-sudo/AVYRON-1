import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useChat } from "../context/ChatContext";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { useTheme } from "../theme/ThemeContext";
import { PressableScale } from "./PressableScale";
import { hasPremium, NOTIFY_SOUNDS, NotifySound } from "../types";
import { playNotifySound } from "../lib/notify";
import { hapticTap } from "../lib/haptics";

interface Props {
  chatId: string;
  chatType: "direct" | "group" | "channel" | "saved";
}

/**
 * Блок настроек уведомлений внутри ChatInfoScreen.
 * Звук, превью, mute, упоминания (для групп).
 * Премиум-звуки заблокированы для бесплатных юзеров.
 */
export const ChatNotifySheet: React.FC<Props> = ({ chatId, chatType }) => {
  const { c } = useTheme();
  const { user } = useAuth();
  const { notifyPrefs, updateNotifyPref } = useChat();
  const { showToast } = useToast();

  const pref = notifyPrefs[chatId];
  const muted = pref?.muted || false;
  const sound = pref?.sound || "default";
  const showPreview = pref?.show_preview !== false;
  const mentions = pref?.mentions || "always";
  const isPremium = hasPremium(user);

  const toggleMuted = () => {
    hapticTap();
    updateNotifyPref(chatId, { muted: !muted });
    showToast(muted ? "Уведомления включены" : "Чат заглушён", muted ? "notifications" : "notifications-off");
  };

  const togglePreview = () => {
    hapticTap();
    updateNotifyPref(chatId, { show_preview: !showPreview });
  };

  const selectSound = (key: NotifySound) => {
    const info = NOTIFY_SOUNDS.find((s) => s.key === key);
    if (info?.premium && !isPremium) {
      showToast("Этот звук доступен с AVYRON Premium", "star");
      return;
    }
    hapticTap();
    updateNotifyPref(chatId, { sound: key });
    if (key !== "none") playNotifySound(key);
  };

  const setMentions = (m: "always" | "mentioned_only" | "never") => {
    hapticTap();
    updateNotifyPref(chatId, { mentions: m });
  };

  return (
    <View style={[styles.card, { backgroundColor: c.surface }]}>
      <Text style={[styles.cardTitle, { color: c.accent }]}>Уведомления</Text>

      {/* Mute toggle */}
      <PressableScale onPress={toggleMuted} scaleTo={0.98} style={styles.row} hoverStyle={{ backgroundColor: c.hover }}>
        <View style={[styles.icon, { backgroundColor: muted ? c.danger : "#22C55E" }]}>
          <Ionicons name={muted ? "notifications-off" : "notifications"} size={17} color="#fff" />
        </View>
        <View style={[styles.rowBody, { borderBottomColor: c.border }]}>
          <Text style={[styles.rowTitle, { color: c.text }]}>{muted ? "Заглушён" : "Включены"}</Text>
          <Ionicons name={muted ? "toggle" : "toggle"} size={28} color={muted ? c.textMuted : c.accent} />
        </View>
      </PressableScale>

      {/* Show preview */}
      <PressableScale onPress={togglePreview} scaleTo={0.98} style={styles.row} hoverStyle={{ backgroundColor: c.hover }}>
        <View style={[styles.icon, { backgroundColor: "#8B5CF6" }]}>
          <Ionicons name={showPreview ? "eye" : "eye-off"} size={17} color="#fff" />
        </View>
        <View style={[styles.rowBody, { borderBottomColor: c.border }]}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.rowTitle, { color: c.text }]}>Показывать текст</Text>
            <Text style={{ color: c.textSecondary, fontSize: 12.5, marginTop: 2 }}>
              {showPreview ? "Текст виден в уведомлении" : "Только «Новое сообщение»"}
            </Text>
          </View>
        </View>
      </PressableScale>

      {/* Sound picker */}
      <View style={[styles.rowBody, { borderBottomColor: c.border, paddingVertical: 10, marginLeft: 14 }]}>
        <Text style={[styles.rowTitle, { color: c.text, marginBottom: 8 }]}>Звук</Text>
      </View>
      <View style={styles.soundGrid}>
        {NOTIFY_SOUNDS.map((s) => {
          const active = s.key === sound;
          const locked = s.premium && !isPremium;
          return (
            <PressableScale
              key={s.key}
              onPress={() => selectSound(s.key)}
              scaleTo={0.93}
              style={[
                styles.soundChip,
                {
                  backgroundColor: active ? c.accentSoft : c.surfaceAlt,
                  borderColor: active ? c.accent : "transparent",
                  opacity: locked ? 0.55 : 1,
                },
              ]}
            >
              {locked && <Ionicons name="lock-closed" size={11} color={c.textMuted} style={{ marginRight: 4 }} />}
              <Text style={{ color: active ? c.accent : c.text, fontWeight: active ? "700" : "500", fontSize: 13 }}>
                {s.label}
              </Text>
              {s.premium && !locked && (
                <Ionicons name="star" size={11} color="#F59E0B" style={{ marginLeft: 4 }} />
              )}
            </PressableScale>
          );
        })}
      </View>

      {/* Mentions — only for groups/channels */}
      {(chatType === "group" || chatType === "channel") && (
        <>
          <View style={[styles.rowBody, { borderBottomColor: c.border, paddingVertical: 10, marginLeft: 14, marginTop: 6 }]}>
            <Text style={[styles.rowTitle, { color: c.text }]}>Упоминания</Text>
          </View>
          <View style={styles.soundGrid}>
            {(
              [
                { key: "always" as const, label: "Все сообщения" },
                { key: "mentioned_only" as const, label: "Только @я" },
                { key: "never" as const, label: "Никогда" },
              ] as const
            ).map((m) => {
              const active = m.key === mentions;
              return (
                <PressableScale
                  key={m.key}
                  onPress={() => setMentions(m.key)}
                  scaleTo={0.93}
                  style={[
                    styles.soundChip,
                    {
                      backgroundColor: active ? c.accentSoft : c.surfaceAlt,
                      borderColor: active ? c.accent : "transparent",
                    },
                  ]}
                >
                  <Text style={{ color: active ? c.accent : c.text, fontWeight: active ? "700" : "500", fontSize: 13 }}>
                    {m.label}
                  </Text>
                </PressableScale>
              );
            })}
          </View>
        </>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  card: { marginTop: 12, marginHorizontal: 12, borderRadius: 18, paddingBottom: 12, overflow: "hidden" },
  cardTitle: { fontSize: 14, fontWeight: "700", paddingTop: 12, paddingBottom: 4, paddingHorizontal: 16 },
  row: { flexDirection: "row", alignItems: "center", paddingLeft: 14 },
  icon: { width: 30, height: 30, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  rowBody: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 11,
    paddingRight: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    marginLeft: 14,
  },
  rowTitle: { fontSize: 15.5, fontWeight: "500", flex: 1 },
  soundGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  soundChip: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    height: 34,
    borderRadius: 12,
    borderWidth: 1.5,
  },
});
