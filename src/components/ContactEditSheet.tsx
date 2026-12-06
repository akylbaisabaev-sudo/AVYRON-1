import React, { useEffect, useState } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useChat } from "../context/ChatContext";
import { useToast } from "../context/ToastContext";
import { BottomSheet } from "./BottomSheet";
import { GradientButton } from "./GradientButton";
import { PressableScale } from "./PressableScale";
import { Avatar } from "./Avatar";
import { useTheme } from "../theme/ThemeContext";
import { Profile } from "../types";

interface Props {
  visible: boolean;
  onClose: () => void;
  profile: Profile | null;
}

/**
 * Карточка контакта: свой подпись-имя (видно только мне), добавить в контакты, удалить из контактов.
 * Настоящее имя человека в его профиле от этого не меняется.
 */
export const ContactEditSheet: React.FC<Props> = ({ visible, onClose, profile }) => {
  const { c } = useTheme();
  const { contacts, chats, addContact, removeContact, renameContact } = useChat();
  const { showToast } = useToast();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  const isContact = !!profile && contacts.some((p) => p.id === profile.id);
  const realName = profile ? profile.original_name ?? profile.display_name : "";
  const hasCustom = !!profile && !!profile.original_name;
  /** есть переписка — человек в контактах автоматически, убрать его оттуда нельзя */
  const hasChat = !!profile && chats.some((c) => c.type === "direct" && c.other_user?.id === profile.id && !!c.last_message);

  useEffect(() => {
    if (visible && profile) setName(profile.display_name);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, profile?.id]);

  if (!profile) return <BottomSheet visible={false} onClose={onClose} heightRatio={0.6}>{null}</BottomSheet>;

  const run = async (job: () => Promise<void>, okText: string, icon: any) => {
    setBusy(true);
    try {
      await job();
      showToast(okText, icon);
      onClose();
    } catch (err: any) {
      showToast(err?.message || "Не получилось. Попробуйте ещё раз.", "alert-circle");
    } finally {
      setBusy(false);
    }
  };

  const save = () => {
    const value = name.trim();
    if (!value) {
      showToast("Введите имя", "alert-circle");
      return;
    }
    run(() => renameContact(profile, value), isContact ? "Имя сохранено" : "Контакт добавлен", "checkmark-circle");
  };

  return (
    <BottomSheet visible={visible} onClose={onClose} heightRatio={0.64} scroll>
      <View style={styles.body}>
        <View style={styles.head}>
          <Avatar url={profile.avatar_url} name={realName} size={64} />
          <View style={{ marginLeft: 14, flex: 1 }}>
            <Text style={{ color: c.text, fontSize: 18, fontWeight: "800" }} numberOfLines={1}>
              {realName}
            </Text>
            <Text style={{ color: c.textSecondary, fontSize: 14, marginTop: 2 }}>@{profile.username}</Text>
          </View>
        </View>

        <Text style={[styles.label, { color: c.textSecondary }]}>Как вы его называете</Text>
        <TextInput
          value={name}
          onChangeText={(t) => setName(t.slice(0, 60))}
          placeholder={realName}
          placeholderTextColor={c.textMuted}
          style={[styles.input, { backgroundColor: c.surfaceAlt, color: c.text }, { outlineStyle: "none" } as object]}
          maxLength={60}
          returnKeyType="done"
          onSubmitEditing={save}
        />
        <Text style={{ color: c.textMuted, fontSize: 12.5, marginTop: 6, lineHeight: 17 }}>
          Это имя видите только вы — в списке чатов, контактах и переписке. Настоящее имя в профиле не изменится.
        </Text>

        <GradientButton
          title={isContact ? "Сохранить" : "Добавить в контакты"}
          icon={isContact ? "checkmark" : "person-add"}
          loading={busy}
          onPress={save}
          style={{ marginTop: 18 }}
        />

        {hasCustom && (
          <PressableScale
            onPress={() => run(() => renameContact(profile, ""), "Имя возвращено", "refresh")}
            style={styles.linkRow}
            scaleTo={0.97}
          >
            <Ionicons name="refresh" size={18} color={c.accent} />
            <Text style={{ color: c.accent, fontSize: 15, fontWeight: "600", marginLeft: 8 }}>Вернуть настоящее имя</Text>
          </PressableScale>
        )}

        {isContact && hasChat && (
          <Text style={{ color: c.textMuted, fontSize: 12.5, textAlign: "center", marginTop: 10, lineHeight: 17 }}>
            Этот человек в контактах, потому что вы переписываетесь. Чтобы убрать его, удалите чат.
          </Text>
        )}

        {isContact && !hasChat && (
          <PressableScale
            onPress={() => run(() => removeContact(profile.id), "Удалён из контактов", "person-remove")}
            style={styles.linkRow}
            scaleTo={0.97}
          >
            <Ionicons name="person-remove-outline" size={18} color="#EF4444" />
            <Text style={{ color: "#EF4444", fontSize: 15, fontWeight: "600", marginLeft: 8 }}>Удалить из контактов</Text>
          </PressableScale>
        )}
      </View>
    </BottomSheet>
  );
};

const styles = StyleSheet.create({
  body: { paddingHorizontal: 20, paddingTop: 18, paddingBottom: 20 },
  head: { flexDirection: "row", alignItems: "center", marginBottom: 20 },
  label: { fontSize: 13, fontWeight: "700", textTransform: "uppercase", letterSpacing: 0.6, marginBottom: 8 },
  input: { borderRadius: 14, paddingHorizontal: 16, paddingVertical: 13, fontSize: 16 },
  linkRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", paddingVertical: 14, marginTop: 4 },
});
