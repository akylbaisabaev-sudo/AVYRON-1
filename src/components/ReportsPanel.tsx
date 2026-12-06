import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, FlatList, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Avatar } from "./Avatar";
import { PressableScale } from "./PressableScale";
import { useToast } from "../context/ToastContext";
import { useTheme } from "../theme/ThemeContext";
import * as api from "../lib/api";
import { AdminReport, ReportStatus } from "../types";
import { reasonLabel } from "../lib/moderation";
import { formatCallTime } from "../lib/format";
import { hapticHeavy, hapticTap } from "../lib/haptics";

interface Props {
  /** открыть карточку человека, чтобы закрыть ему доступ */
  onOpenUser: (userId: string, username: string) => void;
  /** сколько жалоб ждут ответа: показывается на вкладке */
  onOpenCount: (n: number) => void;
}

const KIND_LABEL = { message: "Сообщение", user: "Человек", chat: "Чат" } as const;
/** Эти причины требуют ответа в первую очередь. */
const URGENT = new Set(["child_safety", "violence"]);

type Filter = "open" | "done";

/**
 * Очередь жалоб. Магазины требуют отвечать на жалобы быстро (в течение суток),
 * поэтому открытые идут от старых к новым и срочные причины подсвечены.
 */
export const ReportsPanel: React.FC<Props> = ({ onOpenUser, onOpenCount }) => {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const { showToast } = useToast();
  const [filter, setFilter] = useState<Filter>("open");
  const [items, setItems] = useState<AdminReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  /** жалоба, у которой нажали «Удалить сообщение» и ждём второго нажатия */
  const [confirmId, setConfirmId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [list, open] = await Promise.all([
        api.adminListReports(filter === "open" ? "open" : "all"),
        api.adminOpenReportsCount().catch(() => null),
      ]);
      setItems(filter === "open" ? list : list.filter((r) => r.status !== "open"));
      if (open !== null) onOpenCount(open);
    } catch (err: any) {
      showToast(err?.message || "Не удалось загрузить жалобы", "alert-circle");
    } finally {
      setLoading(false);
    }
  }, [filter, onOpenCount, showToast]);

  useEffect(() => {
    setLoading(true);
    setConfirmId(null);
    load();
  }, [load]);

  const run = async (r: AdminReport, fn: () => Promise<unknown>, okText: string) => {
    if (busyId) return;
    setBusyId(r.id);
    try {
      await fn();
      await load();
      showToast(okText, "checkmark-circle");
    } catch (err: any) {
      showToast(err?.message || "Не получилось", "alert-circle");
    } finally {
      setBusyId(null);
      setConfirmId(null);
    }
  };

  const resolve = (r: AdminReport, status: ReportStatus, okText: string) => run(r, () => api.adminResolveReport(r.id, status), okText);

  const removeMessage = (r: AdminReport) => {
    if (!r.message_id) return;
    hapticHeavy();
    run(
      r,
      async () => {
        await api.adminDeleteMessage(r.message_id as string);
        await api.adminResolveReport(r.id, "actioned", "Сообщение удалено");
      },
      "Сообщение удалено, жалоба закрыта"
    );
  };

  const renderItem = ({ item: r }: { item: AdminReport }) => {
    const urgent = URGENT.has(r.reason) && r.status === "open";
    const snap = r.snapshot || {};
    const targetName = r.target?.display_name || snap.sender_name || snap.chat_title || "—";
    const busy = busyId === r.id;
    const attachments = snap.attachments || [];

    return (
      <View style={[styles.card, { backgroundColor: c.surface }, urgent && { borderWidth: 1, borderColor: "rgba(239,68,68,0.55)" }]}>
        <View style={styles.topRow}>
          <View style={[styles.pill, { backgroundColor: urgent ? "rgba(239,68,68,0.16)" : c.surfaceAlt }]}>
            <Text style={{ color: urgent ? c.danger : c.text, fontSize: 12, fontWeight: "800" }}>{reasonLabel(r.reason)}</Text>
          </View>
          <View style={[styles.pill, { backgroundColor: c.surfaceAlt }]}>
            <Text style={{ color: c.textSecondary, fontSize: 12, fontWeight: "700" }}>{KIND_LABEL[r.kind]}</Text>
          </View>
          {r.status !== "open" && (
            <View style={[styles.pill, { backgroundColor: r.status === "actioned" ? "rgba(34,197,94,0.16)" : c.surfaceAlt }]}>
              <Text style={{ color: r.status === "actioned" ? c.online : c.textSecondary, fontSize: 12, fontWeight: "700" }}>
                {r.status === "actioned" ? "меры приняты" : "отклонена"}
              </Text>
            </View>
          )}
          <Text style={{ color: c.textMuted, fontSize: 12, marginLeft: "auto" }}>{formatCallTime(r.created_at)}</Text>
        </View>

        <View style={styles.targetRow}>
          {r.target ? <Avatar url={r.target.avatar_url} name={r.target.display_name} size={38} /> : <Ionicons name="chatbubbles-outline" size={26} color={c.textMuted} />}
          <View style={{ flex: 1, marginLeft: 10 }}>
            <Text style={{ color: c.text, fontSize: 15, fontWeight: "700" }} numberOfLines={1}>
              {targetName}
              {r.target_banned ? "  · закрыт доступ" : ""}
            </Text>
            <Text style={{ color: c.textSecondary, fontSize: 12.5 }} numberOfLines={1}>
              {r.target ? `@${r.target.username}` : snap.chat_type === "channel" ? "канал" : snap.chat_type === "group" ? "группа" : ""}
              {snap.chat_title && r.kind === "message" ? ` · ${snap.chat_title}` : ""}
            </Text>
          </View>
        </View>

        {!!snap.content && (
          <View style={[styles.quote, { backgroundColor: c.surfaceAlt }]}>
            <Text style={{ color: c.text, fontSize: 14, lineHeight: 20 }} numberOfLines={8}>
              {snap.content}
            </Text>
          </View>
        )}
        {attachments.length > 0 && (
          <Text style={{ color: c.textSecondary, fontSize: 12.5, marginTop: 6 }}>
            Вложений: {attachments.length}
            {attachments[0]?.name ? ` · ${attachments[0].name}` : ""}
          </Text>
        )}
        {r.kind === "message" && !r.message_alive && <Text style={{ color: c.textMuted, fontSize: 12.5, marginTop: 6 }}>Сообщение уже удалено</Text>}
        {!!r.details && (
          <Text style={{ color: c.textSecondary, fontSize: 13, lineHeight: 18, marginTop: 8 }}>
            Пояснение: <Text style={{ color: c.text }}>{r.details}</Text>
          </Text>
        )}
        <Text style={{ color: c.textMuted, fontSize: 12, marginTop: 8 }}>
          Пожаловался{r.reporter ? `: ${r.reporter.display_name} (@${r.reporter.username})` : " человек, чей аккаунт уже удалён"}
        </Text>
        {!!r.resolution_note && <Text style={{ color: c.textMuted, fontSize: 12, marginTop: 2 }}>Заметка: {r.resolution_note}</Text>}

        <View style={styles.actions}>
          {r.status === "open" ? (
            <>
              {r.kind === "message" && r.message_alive && (
                <PressableScale
                  onPress={() => (confirmId === r.id ? removeMessage(r) : (hapticTap(), setConfirmId(r.id)))}
                  scaleTo={0.96}
                  style={[styles.btn, { backgroundColor: confirmId === r.id ? c.danger : "rgba(239,68,68,0.14)" }]}
                  accessibilityLabel="Удалить сообщение"
                >
                  <Ionicons name="trash-outline" size={16} color={confirmId === r.id ? "#fff" : c.danger} />
                  <Text style={{ color: confirmId === r.id ? "#fff" : c.danger, fontWeight: "700", fontSize: 13.5 }}>
                    {confirmId === r.id ? "Точно удалить?" : "Удалить сообщение"}
                  </Text>
                </PressableScale>
              )}
              {!!r.target && (
                <PressableScale
                  onPress={() => r.target && onOpenUser(r.target.id, r.target.username)}
                  scaleTo={0.96}
                  style={[styles.btn, { backgroundColor: c.surfaceAlt }]}
                  accessibilityLabel="Открыть человека"
                >
                  <Ionicons name="person-outline" size={16} color={c.text} />
                  <Text style={{ color: c.text, fontWeight: "700", fontSize: 13.5 }}>Открыть человека</Text>
                </PressableScale>
              )}
              <PressableScale onPress={() => resolve(r, "actioned", "Жалоба закрыта: меры приняты")} scaleTo={0.96} style={[styles.btn, { backgroundColor: c.accentSoft }]} accessibilityLabel="Меры приняты">
                <Ionicons name="checkmark-circle-outline" size={16} color={c.accent} />
                <Text style={{ color: c.accent, fontWeight: "700", fontSize: 13.5 }}>Меры приняты</Text>
              </PressableScale>
              <PressableScale onPress={() => resolve(r, "dismissed", "Жалоба отклонена")} scaleTo={0.96} style={[styles.btn, { backgroundColor: c.surfaceAlt }]} accessibilityLabel="Отклонить">
                <Ionicons name="close-circle-outline" size={16} color={c.textSecondary} />
                <Text style={{ color: c.textSecondary, fontWeight: "700", fontSize: 13.5 }}>Отклонить</Text>
              </PressableScale>
            </>
          ) : (
            <PressableScale onPress={() => resolve(r, "open", "Жалоба снова в очереди")} scaleTo={0.96} style={[styles.btn, { backgroundColor: c.surfaceAlt }]} accessibilityLabel="Вернуть в очередь">
              <Ionicons name="refresh" size={16} color={c.text} />
              <Text style={{ color: c.text, fontWeight: "700", fontSize: 13.5 }}>Вернуть в очередь</Text>
            </PressableScale>
          )}
          {busy && <ActivityIndicator color={c.accent} style={{ marginLeft: 6 }} />}
        </View>
      </View>
    );
  };

  return (
    <View style={{ flex: 1 }}>
      <View style={[styles.filters, { backgroundColor: c.bg }]}>
        {(["open", "done"] as Filter[]).map((f) => (
          <PressableScale
            key={f}
            onPress={() => setFilter(f)}
            scaleTo={0.95}
            style={[styles.filter, { backgroundColor: filter === f ? c.accentSoft : c.surfaceAlt }]}
            accessibilityLabel={f === "open" ? "Ожидают ответа" : "Разобранные"}
          >
            <Text style={{ color: filter === f ? c.accent : c.textSecondary, fontWeight: "700", fontSize: 14 }}>{f === "open" ? "Ожидают ответа" : "Разобранные"}</Text>
          </PressableScale>
        ))}
      </View>
      <FlatList
        data={items}
        keyExtractor={(r) => r.id}
        renderItem={renderItem}
        contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
        ListEmptyComponent={
          loading ? (
            <ActivityIndicator color={c.accent} style={{ marginTop: 40 }} />
          ) : (
            <View style={{ alignItems: "center", marginTop: 56, paddingHorizontal: 32 }}>
              <Ionicons name={filter === "open" ? "checkmark-done-circle-outline" : "folder-open-outline"} size={44} color={c.textMuted} />
              <Text style={{ color: c.textSecondary, textAlign: "center", marginTop: 10, lineHeight: 20 }}>
                {filter === "open" ? "Новых жалоб нет. Хорошая новость." : "Разобранных жалоб пока нет."}
              </Text>
            </View>
          )
        }
      />
    </View>
  );
};

const styles = StyleSheet.create({
  filters: { flexDirection: "row", gap: 8, paddingHorizontal: 12, paddingVertical: 10 },
  filter: { paddingHorizontal: 14, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  card: { marginHorizontal: 12, marginBottom: 10, borderRadius: 18, padding: 14 },
  topRow: { flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" },
  pill: { paddingHorizontal: 9, height: 22, borderRadius: 11, alignItems: "center", justifyContent: "center" },
  targetRow: { flexDirection: "row", alignItems: "center", marginTop: 12 },
  quote: { borderRadius: 12, padding: 10, marginTop: 10 },
  actions: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8, marginTop: 12 },
  btn: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, height: 38, borderRadius: 12 },
});
