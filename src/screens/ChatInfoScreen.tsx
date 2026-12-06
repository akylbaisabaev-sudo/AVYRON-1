import React, { useEffect, useRef, useState } from "react";
import { Animated, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useChat } from "../context/ChatContext";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { Avatar } from "../components/Avatar";
import { IconButton, IconName } from "../components/IconButton";
import { PressableScale } from "../components/PressableScale";
import { chatSubtitle } from "../components/ChatHeader";
import { ProfileBadges } from "../components/Badges";
import { ChatNotifySheet } from "../components/ChatNotifySheet";
import { ContactEditSheet } from "../components/ContactEditSheet";
import { ReportSheet } from "../components/ReportSheet";
import { UserSafetySheet } from "../components/UserSafetySheet";
import { useTheme } from "../theme/ThemeContext";
import { activeAvatarVideo, Chat, hasPremium, Profile, ReportTarget } from "../types";
import { LinkifiedText } from "../components/LinkifiedText";
import { ToggleRow } from "../components/SettingsUI";
import { ChatSharedTabs } from "../components/ChatSharedTabs";
import * as api from "../lib/api";
import { ND } from "../lib/anim";
import { emitUi } from "../lib/hotkeys";
import { formatLastSeen } from "../lib/format";

interface Props {
  chat: Chat;
  onClose: () => void;
  onCall: (video: boolean) => void;
}

export const ChatInfoScreen: React.FC<Props> = ({ chat, onClose, onCall }) => {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const { toggleMute, leaveChat, contacts, chats, setActiveChat, blockedIds, blockUser, unblockUser } = useChat();
  const { user } = useAuth();
  const [editOpen, setEditOpen] = useState(false);
  const [reportTarget, setReportTarget] = useState<ReportTarget | null>(null);
  /** участник группы, с которым хотят что-то сделать (заблокировать, пожаловаться) */
  const [safetyUser, setSafetyUser] = useState<Profile | null>(null);
  const { showToast } = useToast();
  const scrollY = useRef(new Animated.Value(0)).current;
  // настройки канала (публичный ли он и мой ли он)
  const [channelCfg, setChannelCfg] = useState<{ is_public: boolean; is_owner: boolean } | null>(null);
  useEffect(() => {
    if (chat.type !== "channel") return;
    api.getChannelSettings(chat.id).then(setChannelCfg).catch(() => {});
  }, [chat.id, chat.type]);

  const u = chat.other_user;
  const isContact = !!u && contacts.some((p) => p.id === u.id);
  const peerBlocked = !!u && blockedIds.has(u.id);

  const actions: { icon: IconName; label: string; onPress: () => void }[] = [
    ...(chat.type === "direct" || chat.type === "group"
      ? [
          { icon: "call" as IconName, label: "Звонок", onPress: () => onCall(false) },
          { icon: "videocam" as IconName, label: "Видео", onPress: () => onCall(true) },
        ]
      : []),
    { icon: chat.is_muted ? "volume-high" : "volume-mute", label: chat.is_muted ? "Звук" : "Без звука", onPress: () => toggleMute(chat.id) },
    {
      icon: "search",
      label: "Поиск",
      onPress: () => {
        // закрываем профиль и открываем поиск в самом чате
        onClose();
        emitUi("openChatSearch");
      },
    },
  ];

  const avatarScale = scrollY.interpolate({ inputRange: [-120, 0, 140], outputRange: [1.25, 1, 0.6], extrapolate: "clamp" });
  const avatarOpacity = scrollY.interpolate({ inputRange: [0, 140], outputRange: [1, 0], extrapolate: "clamp" });
  const titleOpacity = scrollY.interpolate({ inputRange: [140, 190], outputRange: [0, 1], extrapolate: "clamp" });

  return (
    <View style={[styles.root, { backgroundColor: c.bg }]}>
      <View style={[styles.topBar, { paddingTop: insets.top, backgroundColor: c.surface, borderBottomColor: c.border }]}>
        <IconButton name="chevron-back" size={26} onPress={onClose} color={c.accent} accessibilityLabel="Назад" />
        <Animated.Text style={[styles.topTitle, { color: c.text, opacity: titleOpacity }]} numberOfLines={1}>
          {chat.title}
        </Animated.Text>
        <IconButton
          name="share-outline"
          onPress={async () => {
            await Clipboard.setStringAsync(chat.other_user?.username ? `@${chat.other_user.username}` : chat.title);
            showToast("Скопировано", "copy");
          }}
          color={c.accent}
          accessibilityLabel={chat.other_user?.username ? "Скопировать имя пользователя" : "Скопировать название"}
        />
      </View>

      <Animated.ScrollView
        contentContainerStyle={{ paddingBottom: insets.bottom + 30 }}
        scrollEventThrottle={16}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], { useNativeDriver: ND })}
      >
        <View style={[styles.hero, { backgroundColor: c.surface }]}>
          <LinearGradient
            colors={c.isDark ? ["rgba(124,92,255,0.25)", "rgba(15,23,38,0)"] : ["rgba(124,92,255,0.14)", "rgba(255,255,255,0)"]}
            style={StyleSheet.absoluteFill}
          />
          <Animated.View style={{ transform: [{ scale: avatarScale }], opacity: avatarOpacity }}>
            <Avatar
              url={chat.avatar_url}
              name={chat.title}
              size={110}
              videoUrl={chat.type === "direct" ? activeAvatarVideo(u) : null}
              isOnline={chat.type === "direct" && !!u?.is_online}
              variant={chat.type === "saved" ? "saved" : "default"}
            />
          </Animated.View>
          <View style={styles.nameRow}>
            <Text style={[styles.name, { color: c.text }]}>{chat.title}</Text>
            {chat.is_verified && <Ionicons name="checkmark-circle" size={20} color={c.accent} style={{ marginLeft: 6 }} />}
            <ProfileBadges profile={u} size={19} />
          </View>
          <Text style={[styles.status, { color: u?.is_online && chat.type === "direct" ? c.online : c.textSecondary }]}>{chatSubtitle(chat)}</Text>

          <View style={styles.actions}>
            {actions.map((a) => (
              <PressableScale key={a.label} onPress={a.onPress} scaleTo={0.92} style={[styles.action, { backgroundColor: c.surfaceAlt }]} hoverStyle={{ backgroundColor: c.accentSoft }}>
                <Ionicons name={a.icon} size={22} color={c.accent} />
                <Text style={[styles.actionLabel, { color: c.accent }]}>{a.label}</Text>
              </PressableScale>
            ))}
          </View>
        </View>

        {(u?.phone || u?.username || u?.bio) && chat.type !== "group" && (
          <View style={[styles.card, { backgroundColor: c.surface }]}>
            {!!u?.phone && <InfoRow label="Телефон" value={u.phone} />}
            {!!u?.username && <InfoRow label="Имя пользователя" value={`@${u.username}`} accent />}
            {!!u?.bio && <InfoRow label="О себе" value={u.bio} links={hasPremium(u)} last />}
          </View>
        )}

        {chat.type === "direct" && !!u && (
          <View style={[styles.card, { backgroundColor: c.surface }]}>
            {!!u.original_name && <InfoRow label="Имя в профиле" value={u.original_name} />}
            <PressableScale onPress={() => setEditOpen(true)} style={styles.editRow} scaleTo={0.98}>
              <Ionicons name={isContact ? "create-outline" : "person-add-outline"} size={20} color={c.accent} />
              <Text style={{ color: c.accent, fontSize: 16, fontWeight: "600", marginLeft: 12 }}>
                {isContact ? "Изменить имя" : "Добавить в контакты"}
              </Text>
            </PressableScale>
          </View>
        )}

        {chat.type === "direct" && !!u && (
          <View style={[styles.card, { backgroundColor: c.surface }]}>
            <PressableScale
              onPress={() => (peerBlocked ? unblockUser(u.id) : blockUser(u))}
              style={styles.editRow}
              scaleTo={0.98}
              accessibilityLabel={peerBlocked ? "Разблокировать" : "Заблокировать"}
            >
              <Ionicons name={peerBlocked ? "lock-open-outline" : "hand-left-outline"} size={20} color={peerBlocked ? c.accent : c.danger} />
              <Text style={{ color: peerBlocked ? c.accent : c.danger, fontSize: 16, fontWeight: "600", marginLeft: 12 }}>
                {peerBlocked ? "Разблокировать" : "Заблокировать"}
              </Text>
            </PressableScale>
            <PressableScale
              onPress={() => setReportTarget({ kind: "user", userId: u.id, name: u.display_name })}
              style={[styles.editRow, { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border }]}
              scaleTo={0.98}
              accessibilityLabel="Пожаловаться"
            >
              <Ionicons name="flag-outline" size={20} color={c.danger} />
              <Text style={{ color: c.danger, fontSize: 16, fontWeight: "600", marginLeft: 12 }}>Пожаловаться</Text>
            </PressableScale>
          </View>
        )}

        {chat.type === "channel" && channelCfg?.is_owner && (
          <View style={[styles.card, { backgroundColor: c.surface }]}>
            <ToggleRow
              icon="globe-outline"
              color="#0EA5E9"
              title="Публичный канал"
              description="Его смогут найти владельцы AVYRON Premium через глобальный поиск и вступить"
              value={channelCfg.is_public}
              onChange={async (v) => {
                try {
                  await api.setChannelPublicRemote(chat.id, v);
                  setChannelCfg({ ...channelCfg, is_public: v });
                  showToast(v ? "Канал стал публичным" : "Канал скрыт из поиска", "globe-outline");
                } catch (err: any) {
                  showToast(err?.message || "Не удалось изменить", "alert-circle");
                }
              }}
              last
            />
          </View>
        )}

        {/* Пер-чатовые настройки уведомлений */}
        <ChatNotifySheet chatId={chat.id} chatType={chat.type} />

        {chat.type === "group" && (
          <View style={[styles.card, { backgroundColor: c.surface }]}>
            <Text style={[styles.cardTitle, { color: c.accent }]}>Участники</Text>
            {(chat.members || []).map((m) => (
              <PressableScale
                key={m.id}
                onPress={m.id !== user?.id ? () => setSafetyUser(m) : undefined}
                scaleTo={0.99}
                style={styles.member}
                accessibilityLabel={m.id !== user?.id ? `${m.display_name}: действия` : undefined}
              >
                <Avatar url={m.avatar_url} name={m.display_name} size={42} isOnline={m.is_online} />
                <View style={{ marginLeft: 12, flex: 1 }}>
                  <View style={{ flexDirection: "row", alignItems: "center" }}>
                    <Text style={{ color: c.text, fontSize: 15.5, fontWeight: "600" }} numberOfLines={1}>
                      {m.display_name}
                    </Text>
                    <ProfileBadges profile={m} size={14} animated={false} />
                  </View>
                  <Text style={{ color: m.is_online ? c.online : c.textSecondary, fontSize: 13 }}>{m.is_online ? "в сети" : formatLastSeen(m.last_seen)}</Text>
                </View>
                {blockedIds.has(m.id) && <Ionicons name="hand-left-outline" size={17} color={c.danger} />}
                {m.id !== user?.id && !blockedIds.has(m.id) && <Ionicons name="ellipsis-horizontal" size={18} color={c.textMuted} />}
              </PressableScale>
            ))}
          </View>
        )}

        <ChatSharedTabs
          chat={chat}
          myId={user?.id}
          chats={chats}
          onOpenChat={(g) => {
            onClose();
            setActiveChat(g);
          }}
        />

        {(chat.type === "group" || chat.type === "channel") && (
          <PressableScale
            onPress={() => setReportTarget({ kind: "chat", chatId: chat.id, name: chat.title })}
            style={[styles.card, styles.danger, { backgroundColor: c.surface }]}
            scaleTo={0.98}
            accessibilityLabel={chat.type === "channel" ? "Пожаловаться на канал" : "Пожаловаться на группу"}
          >
            <Ionicons name="flag-outline" size={20} color={c.danger} />
            <Text style={{ color: c.danger, fontSize: 16, fontWeight: "600", marginLeft: 12 }}>
              {chat.type === "channel" ? "Пожаловаться на канал" : "Пожаловаться на группу"}
            </Text>
          </PressableScale>
        )}

        {chat.type !== "saved" && (
          <PressableScale
            onPress={() => {
              leaveChat(chat.id);
              onClose();
              showToast(chat.type === "direct" ? "Чат удалён" : "Вы вышли из чата", "exit");
            }}
            style={[styles.card, styles.danger, { backgroundColor: c.surface }]}
            scaleTo={0.98}
          >
            <Ionicons name="exit-outline" size={20} color={c.danger} />
            <Text style={{ color: c.danger, fontSize: 16, fontWeight: "600", marginLeft: 12 }}>
              {chat.type === "direct" ? "Удалить чат" : "Покинуть чат"}
            </Text>
          </PressableScale>
        )}
      </Animated.ScrollView>

      <UserSafetySheet
        profile={safetyUser}
        onClose={() => setSafetyUser(null)}
        onReport={(p) => setReportTarget({ kind: "user", userId: p.id, name: p.display_name })}
      />
      <ReportSheet target={reportTarget} onClose={() => setReportTarget(null)} />
      <ContactEditSheet visible={editOpen} onClose={() => setEditOpen(false)} profile={chat.type === "direct" ? u ?? null : null} />
    </View>
  );
};

const InfoRow: React.FC<{ label: string; value: string; accent?: boolean; links?: boolean; last?: boolean }> = ({ label, value, accent, links, last }) => {
  const { c } = useTheme();
  return (
    <View style={[styles.infoRow, !last && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.border }]}>
      {links ? (
        <LinkifiedText text={value} linkColor={c.accent} style={{ color: c.text, fontSize: 16 }} />
      ) : (
        <Text style={{ color: accent ? c.accent : c.text, fontSize: 16 }}>{value}</Text>
      )}
      <Text style={{ color: c.textSecondary, fontSize: 13, marginTop: 2 }}>{label}</Text>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1 },
  topBar: { flexDirection: "row", alignItems: "center", paddingHorizontal: 4, borderBottomWidth: StyleSheet.hairlineWidth, minHeight: 56 },
  topTitle: { flex: 1, fontSize: 17, fontWeight: "700", textAlign: "center" },
  hero: { alignItems: "center", paddingTop: 28, paddingBottom: 20, overflow: "hidden" },
  nameRow: { flexDirection: "row", alignItems: "center", marginTop: 14 },
  name: { fontSize: 24, fontWeight: "800" },
  status: { fontSize: 14, marginTop: 4 },
  actions: { flexDirection: "row", gap: 8, marginTop: 20, paddingHorizontal: 16 },
  action: { width: 78, height: 64, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  actionLabel: { fontSize: 12, fontWeight: "600", marginTop: 5 },
  card: { marginTop: 12, marginHorizontal: 12, borderRadius: 18, paddingHorizontal: 16, paddingVertical: 6 },
  cardTitle: { fontSize: 14, fontWeight: "700", paddingTop: 10, paddingBottom: 6 },
  infoRow: { paddingVertical: 12 },
  member: { flexDirection: "row", alignItems: "center", paddingVertical: 8 },
  danger: { flexDirection: "row", alignItems: "center", paddingVertical: 15 },
  editRow: { flexDirection: "row", alignItems: "center", paddingVertical: 14 },
});
