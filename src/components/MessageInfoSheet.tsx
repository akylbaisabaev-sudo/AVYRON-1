import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { BottomSheet } from "./BottomSheet";
import { useTheme } from "../theme/ThemeContext";
import { Message } from "../types";
import { formatClock, formatDayLabel } from "../lib/format";
import { IconName } from "./IconButton";

const STATUS: Record<string, { icon: IconName; text: string }> = {
  sending: { icon: "time-outline", text: "Отправляется" },
  sent: { icon: "checkmark", text: "Отправлено на сервер" },
  delivered: { icon: "checkmark-done", text: "Доставлено на устройство получателя" },
  read: { icon: "checkmark-done", text: "Прочитано" },
  failed: { icon: "alert-circle-outline", text: "Не отправлено" },
};

const when = (iso?: string | null) => (iso ? `${formatDayLabel(iso)}, ${formatClock(iso)}` : "—");

/** Сведения о сообщении: когда отправлено, изменено и до какого статуса дошло. Только то, что есть на сервере. */
export const MessageInfoSheet: React.FC<{ message: Message | null; isMine: boolean; authorName: string; onClose: () => void }> = ({ message, isMine, authorName, onClose }) => {
  const { c } = useTheme();
  const last = React.useRef<Message | null>(null);
  if (message) last.current = message;
  const m = message || last.current;
  const rows: { icon: IconName; label: string; value: string; tint?: string }[] = m
    ? [
        { icon: "person-outline", label: "Автор", value: authorName },
        { icon: "paper-plane-outline", label: "Отправлено", value: when(m.created_at) },
        ...(m.edited_at ? [{ icon: "create-outline" as IconName, label: "Изменено", value: when(m.edited_at) }] : []),
        ...(m.forwarded_from ? [{ icon: "arrow-redo-outline" as IconName, label: "Переслано от", value: m.forwarded_from.name }] : []),
        ...(isMine && m.status && STATUS[m.status]
          ? [{ icon: STATUS[m.status].icon, label: "Статус", value: STATUS[m.status].text, tint: m.status === "read" ? c.read : m.status === "failed" ? c.danger : undefined }]
          : []),
      ]
    : [];
  return (
    <BottomSheet visible={!!message} onClose={onClose} heightRatio={0.5} compact scroll>
      <Text style={[styles.title, { color: c.text }]}>О сообщении</Text>
      {rows.map((r) => (
        <View key={r.label} style={[styles.row, { borderBottomColor: c.border }]}>
          <Ionicons name={r.icon} size={20} color={r.tint || c.textSecondary} />
          <Text style={{ color: c.textSecondary, fontSize: 14, width: 96, marginLeft: 12 }}>{r.label}</Text>
          <Text style={{ color: r.tint || c.text, fontSize: 14.5, fontWeight: "600", flex: 1 }}>{r.value}</Text>
        </View>
      ))}
    </BottomSheet>
  );
};

const styles = StyleSheet.create({
  title: { fontSize: 17, fontWeight: "700", paddingHorizontal: 20, paddingTop: 14, paddingBottom: 8 },
  row: { flexDirection: "row", alignItems: "center", paddingHorizontal: 20, paddingVertical: 13, borderBottomWidth: StyleSheet.hairlineWidth },
});
