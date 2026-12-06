import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Animated, LayoutChangeEvent, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import * as ImagePicker from "expo-image-picker";
import * as Clipboard from "expo-clipboard";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { Avatar } from "../components/Avatar";
import { BottomSheet } from "../components/BottomSheet";
import { GradientButton } from "../components/GradientButton";
import { IconName } from "../components/IconButton";
import { PressableScale } from "../components/PressableScale";
import { ScreenHeader } from "../components/ScreenHeader";
import { ProfileBadges, TierPill } from "../components/Badges";
import { ThemeMode, useTheme } from "../theme/ThemeContext";
import { brandGradient } from "../theme/colors";
import { hapticTap } from "../lib/haptics";
import { formatPhone } from "../lib/phone";
import { squareJpegWeb } from "../lib/imageResize";
import { formatDayLabel } from "../lib/format";
import { activeAvatarVideo, activeEmojiStatus, bioLimit, hasPremium, isStaff } from "../types";
import { pickVideos } from "../lib/pickFiles";
import { videoDurationWeb } from "../lib/media";
import { removeMediaFile, uploadFile } from "../lib/upload";
import { adminOpenReportsCount } from "../lib/api";
import { EmojiStatusSheet } from "../components/EmojiStatus";
import { SettingsSection } from "./SettingsScreens";

// Settings tab (kept under the old file name for compatibility)

const ThemeSwitcher: React.FC = () => {
  const { c, mode, setMode } = useTheme();
  const options: { key: ThemeMode; label: string; icon: IconName }[] = [
    { key: "light", label: "Светлая", icon: "sunny" },
    { key: "dark", label: "Тёмная", icon: "moon" },
    { key: "system", label: "Авто", icon: "phone-portrait-outline" },
  ];
  const [w, setW] = useState(0);
  const x = useRef(new Animated.Value(0)).current;
  const idx = options.findIndex((o) => o.key === mode);

  useEffect(() => {
    if (w) Animated.spring(x, { toValue: (idx * w) / 3, useNativeDriver: false, damping: 18, stiffness: 220 }).start();
  }, [idx, w, x]);

  return (
    <View style={[styles.seg, { backgroundColor: c.surfaceAlt }]} onLayout={(e: LayoutChangeEvent) => setW(e.nativeEvent.layout.width - 8)}>
      {w > 0 && <Animated.View style={[styles.segPill, { width: w / 3, left: Animated.add(x, 4), backgroundColor: c.surface }]} />}
      {options.map((o) => (
        <Pressable
          key={o.key}
          style={styles.segItem}
          onPress={() => {
            hapticTap();
            setMode(o.key);
          }}
        >
          <Ionicons name={o.icon} size={16} color={mode === o.key ? c.accent : c.textSecondary} />
          <Text style={[styles.segText, { color: mode === o.key ? c.text : c.textSecondary }]}>{o.label}</Text>
        </Pressable>
      ))}
    </View>
  );
};

interface RowProps {
  icon: IconName;
  color: string;
  title: string;
  value?: string;
  onPress?: () => void;
  right?: React.ReactNode;
  last?: boolean;
}

const Row: React.FC<RowProps> = ({ icon, color, title, value, onPress, right, last }) => {
  const { c } = useTheme();
  return (
    <PressableScale onPress={onPress} scaleTo={0.985} style={styles.row} hoverStyle={{ backgroundColor: c.hover }} pressedStyle={{ backgroundColor: c.pressed }}>
      <View style={[styles.rowIcon, { backgroundColor: color }]}>
        <Ionicons name={icon} size={18} color="#fff" />
      </View>
      <View style={[styles.rowBody, !last && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.border }]}>
        <Text style={[styles.rowTitle, { color: c.text }]}>{title}</Text>
        {value ? <Text style={{ color: c.textSecondary, fontSize: 15, marginRight: 6 }}>{value}</Text> : null}
        {right ?? <Ionicons name="chevron-forward" size={18} color={c.textMuted} />}
      </View>
    </PressableScale>
  );
};

export const ProfileScreen: React.FC<{ onOpenAdmin?: () => void; onOpenSettings?: (s: SettingsSection) => void }> = ({
  onOpenAdmin,
  onOpenSettings,
}) => {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const { user, signOut, isDemoMode, updateProfile, updateAvatar, removeAvatar, accountPhone } = useAuth();
  const { showToast } = useToast();
  const [notif, setNotif] = useState(true);
  // жалобы, на которые ещё не ответили: видны владельцу и администраторам прямо в профиле
  const [openReports, setOpenReports] = useState(0);
  const staff = isStaff(user);
  useEffect(() => {
    if (!staff) return;
    let alive = true;
    adminOpenReportsCount()
      .then((n) => alive && setOpenReports(n))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [staff]);
  const [editOpen, setEditOpen] = useState(false);
  const [statusOpen, setStatusOpen] = useState(false);
  const [name, setName] = useState(user?.display_name || "");
  const [bio, setBio] = useState(user?.bio || "");
  const [username, setUsername] = useState(user?.username || "");
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);

  const pickAvatar = async () => {
    try {
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.7,
        base64: Platform.OS !== "web",
      });
      if (res.canceled || !res.assets?.length) return;
      const a = res.assets[0];
      setUploading(true);
      if (Platform.OS === "web") {
        // обрезаем до квадрата и сжимаем до 512×512: быстрее грузится и не забивает хранилище
        const blob = await squareJpegWeb(a.uri);
        await updateAvatar((globalThis as any).URL.createObjectURL(blob), null, "image/jpeg", blob);
      } else {
        await updateAvatar(a.uri, a.base64, a.mimeType);
      }
      showToast("Фото профиля обновлено", "image");
    } catch (err: any) {
      showToast(err?.message || "Не удалось загрузить фото", "alert-circle");
    } finally {
      setUploading(false);
    }
  };

  const MAX_AVATAR_VIDEO_SEC = 10;
  const MAX_AVATAR_VIDEO_BYTES = 10 * 1024 * 1024;

  const pickAvatarVideo = async () => {
    if (!hasPremium(user)) {
      showToast("Видео на аватарке — функция AVYRON Premium", "star");
      return;
    }
    try {
      const res = await pickVideos();
      const item = res.items[0];
      if (res.tooBig.length || !item) {
        if (res.tooBig.length) showToast("Видео слишком большое — до 10 МБ", "alert-circle");
        return;
      }
      const size = item.size ?? (item.file as Blob | null | undefined)?.size;
      if (size && size > MAX_AVATAR_VIDEO_BYTES) {
        showToast("Видео больше 10 МБ — выберите покороче или сожмите", "alert-circle");
        return;
      }
      const duration = item.duration ?? (Platform.OS === "web" ? await videoDurationWeb(item.uri) : undefined);
      if (duration && duration > MAX_AVATAR_VIDEO_SEC) {
        showToast(`Видео на аватарке — до ${MAX_AVATAR_VIDEO_SEC} секунд (у вас ${duration})`, "alert-circle");
        return;
      }
      if (!user) return;
      setUploading(true);
      let url = item.uri;
      if (!isDemoMode) {
        url = await uploadFile({
          bucket: "chat-media",
          userId: user.id,
          uri: item.uri,
          base64: item.base64,
          file: item.file,
          mimeType: item.mime,
          name: item.name,
          folder: "avatar-video",
        });
      }
      const prev = user.avatar_video_url;
      await updateProfile({ avatar_video_url: url });
      if (!isDemoMode) removeMediaFile(prev, user.id, "chat-media");
      showToast("Видео на аватарке добавлено", "videocam");
    } catch (err: any) {
      showToast(err?.message || "Не удалось загрузить видео", "alert-circle");
    } finally {
      setUploading(false);
    }
  };

  const removeAvatarVideo = async () => {
    if (!user) return;
    try {
      const prev = user.avatar_video_url;
      await updateProfile({ avatar_video_url: null });
      if (!isDemoMode) removeMediaFile(prev, user.id, "chat-media");
      showToast("Видео убрано", "trash");
    } catch (err: any) {
      showToast(err?.message || "Не удалось убрать видео", "alert-circle");
    }
  };

  const removePhoto = async () => {
    try {
      await removeAvatar();
      showToast("Фото удалено", "trash");
    } catch (err: any) {
      showToast(err?.message || "Не удалось удалить фото", "alert-circle");
    }
  };

  const saveProfile = async () => {
    setSaving(true);
    try {
      await updateProfile({
        display_name: name.trim() || user?.display_name,
        bio: bio.trim(),
        username: username.trim().replace(/^@/, ""),
      });
      setEditOpen(false);
      showToast("Профиль обновлён", "checkmark-circle");
    } catch (err: any) {
      showToast(err?.message || "Не удалось сохранить", "alert-circle");
    } finally {
      setSaving(false);
    }
  };

  const soon = (what: string) => () => showToast(`${what} — скоро`, "construct-outline");

  return (
    <View style={styles.root}>
      <ScreenHeader title="Настройки" />
      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 120 }}>
        <PressableScale
          onPress={() => {
            setName(user?.display_name || "");
            setBio(user?.bio || "");
            setUsername(user?.username || "");
            setEditOpen(true);
          }}
          scaleTo={0.98}
          style={[styles.profile, { backgroundColor: c.pill, borderColor: c.glassBorder, borderWidth: 1 }]}
          hoverStyle={{ backgroundColor: c.hover }}
        >
          <PressableScale onPress={pickAvatar} scaleTo={0.92} style={{ borderRadius: 36 }}>
            <Avatar url={user?.avatar_url} name={user?.display_name || "Я"} size={72} videoUrl={activeAvatarVideo(user)} />
            <View style={[styles.avatarEdit, { backgroundColor: c.accent, borderColor: c.surface }]}>
              {uploading ? <ActivityIndicator size="small" color="#fff" /> : <Ionicons name="camera" size={15} color="#fff" />}
            </View>
          </PressableScale>
          <View style={{ flex: 1, marginLeft: 16 }}>
            <View style={{ flexDirection: "row", alignItems: "center" }}>
              <Text style={[styles.name, { color: c.text }]} numberOfLines={1}>
                {user?.display_name}
              </Text>
              <ProfileBadges profile={user} size={18} />
            </View>
            <Text style={{ color: c.textSecondary, fontSize: 14.5, marginTop: 2 }}>
              {user?.phone || (accountPhone ? formatPhone(accountPhone) : "")} {user?.username ? `· @${user.username}` : ""}
            </Text>
            {!!user?.bio && (
              <Text style={{ color: c.textSecondary, fontSize: 14, marginTop: 4 }} numberOfLines={2}>
                {user.bio}
              </Text>
            )}
          </View>
          <View style={[styles.editBadge, { backgroundColor: c.accentSoft }]}>
            <Ionicons name="pencil" size={16} color={c.accent} />
          </View>
        </PressableScale>

        {isDemoMode && (
          <LinearGradient colors={brandGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.banner}>
            <Ionicons name="flash" size={22} color="#fff" />
            <View style={{ marginLeft: 12, flex: 1 }}>
              <Text style={styles.bannerTitle}>Демо-режим</Text>
              <Text style={styles.bannerText}>Данные хранятся локально. Подключите Supabase в .env для реальных чатов.</Text>
            </View>
          </LinearGradient>
        )}

        {/* Подписка */}
        <Text style={[styles.sectionTitle, { color: c.textSecondary }]}>Подписка</Text>
        <PressableScale onPress={() => onOpenSettings?.("premium")} scaleTo={0.98} style={[styles.card, { backgroundColor: c.surface, padding: 16 }]}>
          {hasPremium(user) ? (
            <>
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                <TierPill tier={user?.premium_tier} />
                <Ionicons name="chevron-forward" size={18} color={c.textMuted} />
              </View>
              <Text style={{ color: c.text, fontSize: 15, fontWeight: "600", marginTop: 10 }}>Подписка активна</Text>
              <Text style={{ color: c.textSecondary, fontSize: 13.5, marginTop: 4, lineHeight: 19 }}>
                {new Date(user!.premium_until!).getFullYear() > 2100
                  ? "Действует бессрочно"
                  : `Действует до ${formatDayLabel(user?.premium_until || undefined)}`}
                {"\n"}Значок у имени виден всем собеседникам.
              </Text>
            </>
          ) : (
            <>
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                <Text style={{ color: c.text, fontSize: 15, fontWeight: "600" }}>Подписки нет</Text>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                  <Text style={{ color: c.accent, fontSize: 13, fontWeight: "600" }}>Подробнее</Text>
                  <Ionicons name="chevron-forward" size={16} color={c.accent} />
                </View>
              </View>
              <Text style={{ color: c.textSecondary, fontSize: 13.5, marginTop: 4, lineHeight: 19 }}>
                Оформите AVYRON Premium для доступа к эксклюзивным функциям.
              </Text>
            </>
          )}
        </PressableScale>

        {/* Панель управления */}
        {isStaff(user) && (
          <>
            <Text style={[styles.sectionTitle, { color: c.textSecondary }]}>Управление</Text>
            <View style={[styles.card, { backgroundColor: c.pill, borderColor: c.glassBorder, borderWidth: 1 }]}>
              <Row
                icon="shield-checkmark"
                color="#F59E0B"
                title={user?.role === "owner" ? "Панель владельца" : "Панель администратора"}
                value={openReports > 0 ? undefined : user?.role === "owner" ? "владелец" : "админ"}
                right={
                  openReports > 0 ? (
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                      <View style={{ minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 6, backgroundColor: c.danger, alignItems: "center", justifyContent: "center" }}>
                        <Text style={{ color: "#fff", fontSize: 12, fontWeight: "800" }}>{openReports > 99 ? "99+" : openReports}</Text>
                      </View>
                      <Ionicons name="chevron-forward" size={18} color={c.textMuted} />
                    </View>
                  ) : undefined
                }
                onPress={onOpenAdmin}
                last
              />
            </View>
          </>
        )}

        <Text style={[styles.sectionTitle, { color: c.textSecondary }]}>Оформление</Text>
        <View style={[styles.card, { backgroundColor: c.surface, padding: 12 }]}>
          <ThemeSwitcher />
        </View>

        <Text style={[styles.sectionTitle, { color: c.textSecondary }]}>Основное</Text>
        <View style={[styles.card, { backgroundColor: c.pill, borderColor: c.glassBorder, borderWidth: 1 }]}>
          <Row icon="star" color="#F59E0B" title="AVYRON Premium" onPress={() => onOpenSettings?.("premium")} />
          <Row
            icon="happy"
            color="#EC4899"
            title="Эмодзи-статус"
            value={activeEmojiStatus(user) || (hasPremium(user) ? "не выбран" : "Premium")}
            onPress={() => {
              if (!hasPremium(user)) {
                showToast("Эмодзи-статус доступен в AVYRON Premium", "star");
                onOpenSettings?.("premium");
                return;
              }
              setStatusOpen(true);
            }}
          />
          <Row icon="notifications" color="#EF4444" title="Уведомления" onPress={() => onOpenSettings?.("notifications")} />
          <Row icon="lock-closed" color="#64748B" title="Конфиденциальность" onPress={() => onOpenSettings?.("privacy")} />
          <Row icon="chatbubble-ellipses" color="#F59E0B" title="Настройки чатов" onPress={() => onOpenSettings?.("chats")} />
          <Row icon="folder" color="#3B82F6" title="Папки с чатами" onPress={() => onOpenSettings?.("folders")} />
          <Row icon="server" color="#22C55E" title="Данные и память" onPress={() => onOpenSettings?.("storage")} />
          <Row icon="laptop-outline" color="#8B5CF6" title="Устройства" onPress={() => onOpenSettings?.("devices")} />
          <Row icon="shield-checkmark" color="#EF4444" title="Аккаунт и правила" onPress={() => onOpenSettings?.("account")} last />
        </View>

        <Text style={[styles.sectionTitle, { color: c.textSecondary }]}>Друзья</Text>
        <View style={[styles.card, { backgroundColor: c.pill, borderColor: c.glassBorder, borderWidth: 1 }]}>
          <Row
            icon="heart"
            color="#EC4899"
            title="Пригласить друзей"
            onPress={async () => {
              await Clipboard.setStringAsync(`Пиши мне в AVYRON — мой username @${user?.username || "avyron"}`);
              showToast("Приглашение скопировано", "heart");
            }}
            last
          />
        </View>

        <PressableScale onPress={signOut} scaleTo={0.98} style={[styles.card, styles.logout, { backgroundColor: c.surface }]}>
          <Ionicons name="log-out-outline" size={20} color={c.danger} />
          <Text style={{ color: c.danger, fontSize: 16, fontWeight: "600", marginLeft: 10 }}>Выйти из аккаунта</Text>
        </PressableScale>

        <Text style={[styles.version, { color: c.textMuted }]}>AVYRON 2.1 · Expo SDK 57</Text>
      </ScrollView>

      <EmojiStatusSheet visible={statusOpen} onClose={() => setStatusOpen(false)} />

      <BottomSheet visible={editOpen} onClose={() => setEditOpen(false)} heightRatio={0.8} scroll>
        <View style={{ padding: 20, flexGrow: 1 }}>
          <Text style={[styles.sheetTitle, { color: c.text }]}>Редактировать профиль</Text>
          <View style={{ alignItems: "center", marginVertical: 14 }}>
            <PressableScale onPress={pickAvatar} scaleTo={0.92} style={{ borderRadius: 42 }}>
              <Avatar url={user?.avatar_url} name={name || "Я"} size={84} videoUrl={activeAvatarVideo(user)} />
              <View style={[styles.avatarEdit, { backgroundColor: c.accent, borderColor: c.surface }]}>
                {uploading ? <ActivityIndicator size="small" color="#fff" /> : <Ionicons name="camera" size={15} color="#fff" />}
              </View>
            </PressableScale>
            <Text style={{ color: c.textSecondary, fontSize: 13, marginTop: 8 }}>Нажмите, чтобы сменить фото</Text>
            {!!user?.avatar_url && (
              <PressableScale onPress={removePhoto} scaleTo={0.96} style={{ marginTop: 6, padding: 4 }}>
                <Text style={{ color: c.danger, fontSize: 13, fontWeight: "600" }}>Удалить фото</Text>
              </PressableScale>
            )}
            <PressableScale onPress={pickAvatarVideo} scaleTo={0.96} style={{ marginTop: 6, padding: 4 }}>
              <Text style={{ color: c.accent, fontSize: 13.5, fontWeight: "700" }}>
                {user?.avatar_video_url ? "Заменить видео на аватарке" : "Видео на аватарку · Premium"}
              </Text>
            </PressableScale>
            {!!user?.avatar_video_url && (
              <PressableScale onPress={removeAvatarVideo} scaleTo={0.96} style={{ padding: 4 }}>
                <Text style={{ color: c.danger, fontSize: 13, fontWeight: "600" }}>Убрать видео</Text>
              </PressableScale>
            )}
          </View>
          <Text style={[styles.label, { color: c.textSecondary }]}>Имя</Text>
          <TextInput value={name} onChangeText={setName} style={[styles.input, { backgroundColor: c.surfaceAlt, color: c.text }, { outlineStyle: "none" } as object]} placeholderTextColor={c.textMuted} placeholder="Ваше имя" />
          <Text style={[styles.label, { color: c.textSecondary }]}>Username</Text>
          <TextInput
            value={username}
            onChangeText={(v) => setUsername(v.replace(/[^a-zA-Z0-9_@]/g, "").toLowerCase())}
            autoCapitalize="none"
            style={[styles.input, { backgroundColor: c.surfaceAlt, color: c.text }, { outlineStyle: "none" } as object]}
            placeholderTextColor={c.textMuted}
            placeholder="username"
          />
          <Text style={[styles.label, { color: c.textSecondary }]}>О себе</Text>
          <TextInput
            value={bio}
            onChangeText={setBio}
            multiline={hasPremium(user)}
            style={[
              styles.input,
              { backgroundColor: c.surfaceAlt, color: c.text },
              hasPremium(user) && { minHeight: 92, textAlignVertical: "top" as const, paddingTop: 12 },
              { outlineStyle: "none" } as object,
            ]}
            placeholderTextColor={c.textMuted}
            placeholder="Пара слов о себе"
            maxLength={bioLimit(user)}
          />
          <Text style={{ color: c.textMuted, fontSize: 12.5, marginTop: 6 }}>
            {hasPremium(user)
              ? `${bio.length} / ${bioLimit(user)} · ссылки в тексте станут кликабельными`
              : `${bio.length} / ${bioLimit(user)} · с AVYRON Premium — до 300 символов и ссылки`}
          </Text>
          <GradientButton title="Сохранить" icon="checkmark" loading={saving} style={{ marginTop: 22 }} onPress={saveProfile} />
        </View>
      </BottomSheet>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1 },
  profile: { flexDirection: "row", alignItems: "center", marginHorizontal: 12, marginTop: 12, padding: 16, borderRadius: 20 },
  name: { fontSize: 20, fontWeight: "800" },
  editBadge: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center" },
  banner: { flexDirection: "row", alignItems: "center", marginHorizontal: 12, marginTop: 12, padding: 14, borderRadius: 18 },
  bannerTitle: { color: "#fff", fontWeight: "800", fontSize: 15 },
  bannerText: { color: "rgba(255,255,255,0.9)", fontSize: 13, marginTop: 2, lineHeight: 18 },
  sectionTitle: { fontSize: 13, fontWeight: "700", textTransform: "uppercase", letterSpacing: 0.6, marginLeft: 28, marginTop: 22, marginBottom: 8 },
  card: { marginHorizontal: 12, borderRadius: 18, overflow: "hidden" },
  row: { flexDirection: "row", alignItems: "center", paddingLeft: 14 },
  rowIcon: { width: 30, height: 30, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  rowBody: { flex: 1, flexDirection: "row", alignItems: "center", marginLeft: 14, paddingVertical: 14, paddingRight: 14 },
  rowTitle: { flex: 1, fontSize: 16, fontWeight: "500" },
  logout: { flexDirection: "row", alignItems: "center", justifyContent: "center", paddingVertical: 15, marginTop: 22 },
  version: { textAlign: "center", fontSize: 12.5, marginTop: 18 },
  seg: { flexDirection: "row", borderRadius: 14, padding: 4, height: 46 },
  segPill: { position: "absolute", top: 4, bottom: 4, borderRadius: 11, boxShadow: "0 1px 4px rgba(0,0,0,0.15)" },
  segItem: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
  segText: { fontSize: 14, fontWeight: "600" },
  sheetTitle: { fontSize: 19, fontWeight: "800", textAlign: "center" },
  label: { fontSize: 13, fontWeight: "600", marginTop: 12, marginBottom: 6, marginLeft: 4 },
  input: { height: 48, borderRadius: 14, paddingHorizontal: 14, fontSize: 16 },
  avatarEdit: {
    position: "absolute",
    right: -2,
    bottom: -2,
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 2.5,
    alignItems: "center",
    justifyContent: "center",
  },
});
