import React, { useState } from "react";
import { ActivityIndicator, Linking, StyleSheet, Text, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useAuth } from "../context/AuthContext";
import { useChat } from "../context/ChatContext";
import { useToast } from "../context/ToastContext";
import { ActionRow, Section, SettingsPage } from "../components/SettingsUI";
import { BottomSheet } from "../components/BottomSheet";
import { Avatar } from "../components/Avatar";
import { PressableScale } from "../components/PressableScale";
import { useTheme } from "../theme/ThemeContext";
import { hasPremium } from "../types";
import { openInBrowser } from "../lib/download";
import { PRIVACY_URL, SUPPORT_EMAIL, supportMailto, TERMS_URL } from "../lib/legal";
import { radius } from "../theme/tokens";

/** Слово, которое нужно набрать, чтобы подтвердить удаление: случайное нажатие не удалит аккаунт. */
const CONFIRM_WORD = "УДАЛИТЬ";

// ─────────────────────────── Заблокированные ────────────────────────────────

const BlockedUsersScreen: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { c } = useTheme();
  const { blockedUsers, unblockUser } = useChat();
  const [busyId, setBusyId] = useState<string | null>(null);

  return (
    <SettingsPage title="Заблокированные" subtitle="Кого вы заблокировали" onClose={onClose}>
      {blockedUsers.length === 0 ? (
        <View style={styles.empty}>
          <Ionicons name="hand-left-outline" size={40} color={c.textMuted} />
          <Text style={{ color: c.text, fontSize: 16, fontWeight: "700", marginTop: 12 }}>Никого нет</Text>
          <Text style={{ color: c.textSecondary, fontSize: 13.5, lineHeight: 19, textAlign: "center", marginTop: 6 }}>
            Заблокировать человека можно в его профиле или при жалобе на сообщение.
          </Text>
        </View>
      ) : (
        <Section hint="Заблокированный человек не может писать и звонить вам. Его сообщения в группах и каналах скрыты.">
          {blockedUsers.map((b, i) => (
            <View key={b.id} style={[styles.userRow, i < blockedUsers.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.border }]}>
              <Avatar url={b.avatar_url} name={b.display_name} size={42} />
              <View style={{ flex: 1, marginLeft: 12 }}>
                <Text style={{ color: c.text, fontSize: 15.5, fontWeight: "600" }} numberOfLines={1}>
                  {b.display_name}
                </Text>
                <Text style={{ color: c.textSecondary, fontSize: 13 }} numberOfLines={1}>
                  @{b.username}
                </Text>
              </View>
              {busyId === b.id ? (
                <ActivityIndicator color={c.accent} />
              ) : (
                <PressableScale
                  onPress={async () => {
                    setBusyId(b.id);
                    await unblockUser(b.id);
                    setBusyId(null);
                  }}
                  scaleTo={0.94}
                  style={[styles.unblock, { backgroundColor: c.accentSoft }]}
                  accessibilityLabel={`Разблокировать ${b.display_name}`}
                >
                  <Text style={{ color: c.accent, fontWeight: "700", fontSize: 14 }}>Разблокировать</Text>
                </PressableScale>
              )}
            </View>
          ))}
        </Section>
      )}
    </SettingsPage>
  );
};

// ─────────────────────────── Удаление аккаунта ──────────────────────────────

const DeleteAccountSheet: React.FC<{ visible: boolean; onClose: () => void }> = ({ visible, onClose }) => {
  const { c } = useTheme();
  const { user, deleteAccount } = useAuth();
  const [word, setWord] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = word.trim().toUpperCase() === CONFIRM_WORD;

  const close = () => {
    if (busy) return;
    setWord("");
    setError(null);
    onClose();
  };

  const confirm = async () => {
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    const res = await deleteAccount();
    // при успехе приложение уже вернулось на экран входа, и это окно закрыто вместе с экраном
    setBusy(false);
    if (res.error) setError(res.error);
  };

  const lost = [
    "Профиль, фото, контакты и настройки",
    "Все личные чаты и «Избранное»: они исчезнут и у собеседников",
    "Ваши сообщения в группах и каналах, ваши истории и загруженные файлы",
    ...(hasPremium(user) ? ["Подписка AVYRON Premium: она не переносится и не возвращается"] : []),
  ];

  return (
    <BottomSheet visible={visible} onClose={close} heightRatio={0.9} scroll>
      <View style={styles.sheet}>
        <View style={[styles.sheetIcon, { backgroundColor: "rgba(239,68,68,0.14)" }]}>
          <Ionicons name="trash-outline" size={26} color={c.danger} />
        </View>
        <Text style={[styles.sheetTitle, { color: c.text }]}>Удалить аккаунт?</Text>
        <Text style={{ color: c.textSecondary, fontSize: 14, lineHeight: 20, textAlign: "center", marginTop: 6 }}>
          Это действие нельзя отменить. Будет удалено:
        </Text>
        <View style={[styles.lostCard, { backgroundColor: c.surfaceAlt }]}>
          {lost.map((t) => (
            <View key={t} style={styles.lostRow}>
              <Ionicons name="close-circle" size={17} color={c.danger} style={{ marginTop: 1 }} />
              <Text style={{ color: c.text, fontSize: 14, lineHeight: 20, flex: 1, marginLeft: 10 }}>{t}</Text>
            </View>
          ))}
        </View>
        <Text style={{ color: c.textMuted, fontSize: 12.5, lineHeight: 17, textAlign: "center", marginTop: 10 }}>
          Жалобы на нарушения мы можем хранить без вашего имени и текста. Группы, где вы владелец, перейдут администратору или участнику.
        </Text>

        <Text style={[styles.confirmLabel, { color: c.textSecondary }]}>
          Чтобы подтвердить, наберите слово <Text style={{ color: c.danger, fontWeight: "800" }}>{CONFIRM_WORD}</Text>
        </Text>
        <TextInput
          value={word}
          onChangeText={setWord}
          placeholder={CONFIRM_WORD}
          placeholderTextColor={c.textMuted}
          autoCapitalize="characters"
          autoCorrect={false}
          editable={!busy}
          style={[styles.input, { backgroundColor: c.surfaceAlt, color: c.text }, { outlineStyle: "none" } as object]}
          onSubmitEditing={confirm}
        />
        {!!error && <Text style={{ color: c.danger, fontSize: 13.5, lineHeight: 19, textAlign: "center", marginTop: 10 }}>{error}</Text>}

        <PressableScale
          onPress={confirm}
          disabled={!ready || busy}
          scaleTo={0.97}
          style={[styles.btn, { backgroundColor: c.danger, opacity: ready ? 1 : 0.4 }]}
          accessibilityLabel="Удалить аккаунт навсегда"
        >
          {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.btnDanger}>Удалить аккаунт навсегда</Text>}
        </PressableScale>
        <PressableScale onPress={close} disabled={busy} scaleTo={0.97} style={styles.btn} accessibilityLabel="Отмена">
          <Text style={{ color: c.textSecondary, fontSize: 15.5, fontWeight: "700" }}>Отмена</Text>
        </PressableScale>
      </View>
    </BottomSheet>
  );
};

// ─────────────────────────── Аккаунт и правила ──────────────────────────────

export const AccountScreen: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { user } = useAuth();
  const { blockedUsers } = useChat();
  const { showToast } = useToast();
  const [view, setView] = useState<"main" | "blocked">("main");
  const [deleteOpen, setDeleteOpen] = useState(false);
  const isOwner = user?.role === "owner";

  if (view === "blocked") return <BlockedUsersScreen onClose={() => setView("main")} />;

  const open = (url: string) => {
    if (!openInBrowser(url)) showToast("Не удалось открыть страницу", "alert-circle");
  };

  return (
    <View style={{ flex: 1 }}>
      <SettingsPage title="Аккаунт и правила" subtitle="Безопасность, документы, удаление" onClose={onClose}>
        <Section title="Безопасность" hint="Пожаловаться на сообщение можно в его меню, на человека или группу — в их профиле.">
          <ActionRow
            icon="hand-left-outline"
            color="#EF4444"
            title="Заблокированные"
            value={blockedUsers.length ? String(blockedUsers.length) : undefined}
            onPress={() => setView("blocked")}
            last
          />
        </Section>

        <Section title="Правила и поддержка">
          <ActionRow icon="document-text-outline" color="#3B82F6" title="Политика конфиденциальности" onPress={() => open(PRIVACY_URL)} />
          <ActionRow icon="reader-outline" color="#8B5CF6" title="Условия использования" onPress={() => open(TERMS_URL)} last={!SUPPORT_EMAIL} />
          {!!SUPPORT_EMAIL && (
            <ActionRow
              icon="mail-outline"
              color="#22C55E"
              title="Написать в поддержку"
              description={SUPPORT_EMAIL}
              onPress={() => Linking.openURL(supportMailto).catch(() => showToast("Не удалось открыть почту", "alert-circle"))}
              last
            />
          )}
        </Section>

        <Section
          title="Аккаунт"
          hint={
            isOwner
              ? "Аккаунт владельца нельзя удалить из приложения."
              : "Удаление необратимо: профиль, переписки и файлы будут стёрты с сервера."
          }
        >
          <ActionRow
            icon="trash-outline"
            title="Удалить аккаунт"
            description={user ? `@${user.username}` : undefined}
            onPress={isOwner ? () => showToast("Аккаунт владельца нельзя удалить из приложения", "alert-circle") : () => setDeleteOpen(true)}
            danger
            chevron={false}
            last
          />
        </Section>
      </SettingsPage>
      <DeleteAccountSheet visible={deleteOpen} onClose={() => setDeleteOpen(false)} />
    </View>
  );
};

const styles = StyleSheet.create({
  empty: { alignItems: "center", paddingHorizontal: 32, paddingTop: 80 },
  userRow: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 10 },
  unblock: { paddingHorizontal: 12, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center" },
  sheet: { padding: 20, paddingBottom: 32, alignItems: "stretch" },
  sheetIcon: { width: 56, height: 56, borderRadius: 28, alignItems: "center", justifyContent: "center", alignSelf: "center" },
  sheetTitle: { fontSize: 20, fontWeight: "800", textAlign: "center", marginTop: 10 },
  lostCard: { borderRadius: 16, padding: 14, marginTop: 12, gap: 10 },
  lostRow: { flexDirection: "row", alignItems: "flex-start" },
  confirmLabel: { fontSize: 14, textAlign: "center", marginTop: 18 },
  input: { height: 50, borderRadius: radius.input, paddingHorizontal: 16, fontSize: 16, fontWeight: "700", letterSpacing: 2, textAlign: "center", marginTop: 10 },
  btn: { alignSelf: "stretch", height: 48, borderRadius: radius.input, alignItems: "center", justifyContent: "center", marginTop: 12 },
  btnDanger: { color: "#fff", fontSize: 15.5, fontWeight: "700" },
});
