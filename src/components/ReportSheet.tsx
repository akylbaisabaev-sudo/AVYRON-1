import React, { useEffect, useState } from "react";
import { ScrollView, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { BottomSheet } from "./BottomSheet";
import { GradientButton } from "./GradientButton";
import { PressableScale } from "./PressableScale";
import { useChat } from "../context/ChatContext";
import { useTheme } from "../theme/ThemeContext";
import { REPORT_REASONS } from "../lib/moderation";
import { ReportReason, ReportTarget } from "../types";

interface Props {
  /** на что жалуемся; null — окно закрыто */
  target: ReportTarget | null;
  onClose: () => void;
}

const TITLES = { message: "Пожаловаться на сообщение", user: "Пожаловаться на человека", chat: "Пожаловаться на чат" } as const;

/**
 * Окно жалобы: причина, пояснение и (для сообщений и людей) «заблокировать».
 * Жалобу видят только владелец и администраторы AVYRON, автор о ней не узнает.
 */
export const ReportSheet: React.FC<Props> = ({ target, onClose }) => {
  const { c } = useTheme();
  const { reportContent, blockedIds } = useChat();
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [details, setDetails] = useState("");
  const [block, setBlock] = useState(true);
  const [busy, setBusy] = useState(false);
  const [shown, setShown] = useState<ReportTarget | null>(target);

  // содержимое остаётся на экране, пока окно закрывается
  useEffect(() => {
    if (target) {
      setShown(target);
      setReason(null);
      setDetails("");
      setBlock(true);
    }
  }, [target]);

  const t = shown;
  const canBlock = !!t?.userId && !blockedIds.has(t.userId);

  const submit = async () => {
    if (!t || !reason || busy) return;
    setBusy(true);
    const ok = await reportContent({ target: t, reason, details, block: canBlock && block });
    setBusy(false);
    if (ok) onClose();
  };

  return (
    <BottomSheet visible={!!target} onClose={onClose} heightRatio={0.92}>
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <View style={[styles.icon, { backgroundColor: "rgba(239,68,68,0.14)" }]}>
          <Ionicons name="flag-outline" size={24} color={c.danger} />
        </View>
        <Text style={[styles.title, { color: c.text }]}>{t ? TITLES[t.kind] : ""}</Text>
        {!!t?.name && (
          <Text style={{ color: c.textSecondary, fontSize: 14, textAlign: "center", marginTop: 2 }} numberOfLines={1}>
            {t.name}
          </Text>
        )}
        <Text style={[styles.lead, { color: c.textSecondary }]}>Выберите причину. Жалобу увидят только администраторы AVYRON, автор о ней не узнает.</Text>

        <View style={[styles.card, { backgroundColor: c.surfaceAlt }]}>
          {REPORT_REASONS.map((r, i) => {
            const on = reason === r.key;
            return (
              <PressableScale
                key={r.key}
                onPress={() => setReason(r.key)}
                scaleTo={0.99}
                style={[styles.reason, i < REPORT_REASONS.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.border }]}
                accessibilityLabel={r.label}
              >
                <Ionicons name={r.icon} size={20} color={on ? c.accent : c.textSecondary} />
                <View style={{ flex: 1, marginHorizontal: 12 }}>
                  <Text style={{ color: c.text, fontSize: 15.5, fontWeight: "600" }}>{r.label}</Text>
                  <Text style={{ color: c.textSecondary, fontSize: 12.5, marginTop: 2, lineHeight: 17 }}>{r.hint}</Text>
                </View>
                <View style={[styles.radio, { borderColor: on ? c.accent : c.textMuted }]}>{on && <View style={[styles.radioDot, { backgroundColor: c.accent }]} />}</View>
              </PressableScale>
            );
          })}
        </View>

        <TextInput
          value={details}
          onChangeText={(v) => setDetails(v.slice(0, 500))}
          placeholder="Что случилось? (необязательно)"
          placeholderTextColor={c.textMuted}
          multiline
          maxLength={500}
          style={[styles.input, { backgroundColor: c.surfaceAlt, color: c.text }, { outlineStyle: "none" } as object]}
        />

        {canBlock && (
          <View style={[styles.blockRow, { backgroundColor: c.surfaceAlt }]}>
            <View style={{ flex: 1, marginRight: 12 }}>
              <Text style={{ color: c.text, fontSize: 15, fontWeight: "600" }}>Заблокировать {t?.name || "автора"}</Text>
              <Text style={{ color: c.textSecondary, fontSize: 12.5, marginTop: 2, lineHeight: 17 }}>
                Человек не сможет писать и звонить вам, а его сообщения в группах пропадут из вашей ленты.
              </Text>
            </View>
            <Switch value={block} onValueChange={setBlock} trackColor={{ true: c.accent, false: c.badgeMuted }} thumbColor="#fff" />
          </View>
        )}

        <GradientButton
          title="Отправить жалобу"
          icon="send"
          loading={busy}
          onPress={reason ? submit : undefined}
          colors={reason ? ["#EF4444", "#F97316"] : ["#64748B", "#94A3B8"]}
          style={{ marginTop: 18, opacity: reason ? 1 : 0.6 }}
        />
        <PressableScale onPress={onClose} scaleTo={0.97} style={styles.cancel} accessibilityLabel="Отмена">
          <Text style={{ color: c.textSecondary, fontSize: 15.5, fontWeight: "700" }}>Отмена</Text>
        </PressableScale>
      </ScrollView>
    </BottomSheet>
  );
};

const styles = StyleSheet.create({
  body: { padding: 20, paddingBottom: 36 },
  icon: { width: 52, height: 52, borderRadius: 26, alignItems: "center", justifyContent: "center", alignSelf: "center" },
  title: { fontSize: 19, fontWeight: "800", textAlign: "center", marginTop: 10 },
  lead: { fontSize: 13.5, lineHeight: 19, textAlign: "center", marginTop: 8, marginBottom: 14 },
  card: { borderRadius: 18, overflow: "hidden" },
  reason: { flexDirection: "row", alignItems: "center", paddingHorizontal: 14, paddingVertical: 12 },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  radioDot: { width: 10, height: 10, borderRadius: 5 },
  input: { marginTop: 12, minHeight: 84, borderRadius: 16, paddingHorizontal: 14, paddingTop: 12, paddingBottom: 12, fontSize: 15, textAlignVertical: "top" },
  blockRow: { flexDirection: "row", alignItems: "center", borderRadius: 16, padding: 14, marginTop: 12 },
  cancel: { alignSelf: "stretch", height: 46, alignItems: "center", justifyContent: "center", marginTop: 4 },
});
