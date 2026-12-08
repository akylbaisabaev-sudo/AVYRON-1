import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { PressableScale } from "./PressableScale";
import { PrizeList } from "./SeasonPanel";
import { useToast } from "../context/ToastContext";
import { useTheme } from "../theme/ThemeContext";
import * as api from "../lib/api";
import { AdminSeasonOverview, SeasonKind } from "../types";
import { leftText, SEASON_KINDS } from "../lib/avix";
import { formatDayLabel } from "../lib/format";
import { hapticHeavy, hapticTap } from "../lib/haptics";

type Confirm = SeasonKind | "finish" | "cancel" | null;

/** Вкладка владельца «Соревнования»: запустить двухнедельное или месячное, завершить раньше срока, отменить. */
export const AdminSeasonPanel: React.FC = () => {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const { showToast } = useToast();
  const [data, setData] = useState<AdminSeasonOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  /** кнопка, которую нажали один раз и ждём второго нажатия */
  const [confirm, setConfirm] = useState<Confirm>(null);

  const load = useCallback(async () => {
    try {
      setData(await api.adminSeasonOverview());
    } catch (err: any) {
      showToast(err?.message || "Не удалось загрузить соревнования", "alert-circle");
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    load();
  }, [load]);

  // подтверждение живёт недолго: забыли нажать второй раз, кнопка возвращается в обычный вид
  useEffect(() => {
    if (!confirm) return;
    const t = setTimeout(() => setConfirm(null), 6000);
    return () => clearTimeout(t);
  }, [confirm]);

  const run = async (what: Confirm, job: () => Promise<string>) => {
    if (busy) return;
    if (confirm !== what) {
      hapticTap();
      setConfirm(what);
      return;
    }
    setBusy(true);
    setConfirm(null);
    try {
      hapticHeavy();
      showToast(await job(), "trophy");
      await load();
    } catch (err: any) {
      showToast(err?.message || "Не получилось", "alert-circle");
    } finally {
      setBusy(false);
    }
  };

  if (loading && !data) return <ActivityIndicator color={c.accent} style={{ marginTop: 40 }} />;
  if (!data) {
    return (
      <Text style={{ color: c.textSecondary, fontSize: 14.5, lineHeight: 21, padding: 20 }}>
        Не получилось загрузить. Проверьте, что файл supabase/seasons.sql запущен в Supabase, и обновите страницу.
      </Text>
    );
  }

  const a = data.active;
  const when = (iso: string) => formatDayLabel(iso);

  return (
    <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: insets.bottom + 28 }} keyboardShouldPersistTaps="handled">
      <Text style={{ color: c.textSecondary, fontSize: 13.5, lineHeight: 19, marginBottom: 12 }}>
        Здесь вы сами запускаете соревнование для всех игроков. Само ничего не начинается. Когда срок выйдет, призы выдаются автоматически.
      </Text>

      {a ? (
        <View style={[styles.card, { backgroundColor: c.surface, borderColor: SEASON_KINDS[a.kind].color }]}>
          <View style={styles.cardHead}>
            <Ionicons name="trophy" size={22} color={SEASON_KINDS[a.kind].color} />
            <Text style={[styles.cardTitle, { color: c.text }]}>
              {SEASON_KINDS[a.kind].title} №{a.id}
            </Text>
          </View>
          <Text style={{ color: c.textSecondary, fontSize: 14, marginTop: 6 }}>
            Идёт до {when(a.ends_at)}, осталось {leftText(a.ends_at, a.now)}
          </Text>
          <Text style={{ color: c.textSecondary, fontSize: 14, marginTop: 2 }}>
            Играют: {a.players} · допущены к призу: {a.eligible}
          </Text>

          <PressableScale
            onPress={() => run("finish", async () => `Итоги подведены, призов выдано: ${await api.adminSeasonFinish(true)}`)}
            disabled={busy}
            scaleTo={0.98}
            containerStyle={{ marginTop: 14 }}
            style={[styles.btn, { backgroundColor: confirm === "finish" ? "#16A34A" : c.accent }]}
          >
            <Text style={styles.btnText}>{confirm === "finish" ? "Точно? Нажмите ещё раз: призы получат победители" : "Завершить сейчас и выдать призы"}</Text>
          </PressableScale>
          <PressableScale
            onPress={() =>
              run("cancel", async () => {
                await api.adminSeasonFinish(false);
                return "Соревнование отменено, призов нет";
              })
            }
            disabled={busy}
            scaleTo={0.98}
            containerStyle={{ marginTop: 10 }}
            style={[styles.btn, { backgroundColor: confirm === "cancel" ? c.danger : c.surfaceAlt }]}
          >
            <Text style={[styles.btnText, { color: confirm === "cancel" ? "#fff" : c.danger }]}>
              {confirm === "cancel" ? "Точно отменить? Очки пропадут, призов не будет" : "Отменить без призов"}
            </Text>
          </PressableScale>
        </View>
      ) : (
        (["biweek", "month"] as SeasonKind[]).map((k) => {
          const meta = SEASON_KINDS[k];
          const r = data.rules?.[k];
          return (
            <View key={k} style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
              <View style={styles.cardHead}>
                <Ionicons name="trophy" size={22} color={meta.color} />
                <Text style={[styles.cardTitle, { color: c.text }]}>{meta.title}</Text>
              </View>
              <Text style={{ color: c.textSecondary, fontSize: 13.5, lineHeight: 19, marginTop: 6, marginBottom: 12 }}>
                {r ? r.days : meta.days} дней. К призу допускаются, кто сыграл не меньше {r ? r.min_games : "?"} партий минимум с {r ? r.min_opps : "?"} разными соперниками; с одним соперником очки за первые {r ? r.pair_cap : "?"} партий.
              </Text>
              <PrizeList plan={data.plans?.[k]} />
              <PressableScale
                onPress={() => run(k, async () => {
                  await api.adminSeasonStart(k);
                  return `${meta.title} запущено`;
                })}
                disabled={busy}
                scaleTo={0.98}
                containerStyle={{ marginTop: 14 }}
                style={[styles.btn, { backgroundColor: confirm === k ? "#16A34A" : meta.color }]}
              >
                <Text style={styles.btnText}>{confirm === k ? `Точно? Нажмите ещё раз, чтобы начать на ${r ? r.days : meta.days} дней` : "Запустить"}</Text>
              </PressableScale>
            </View>
          );
        })
      )}

      {data.history.length > 0 && (
        <>
          <Text style={[styles.section, { color: c.text }]}>Прошлые соревнования</Text>
          <View style={{ gap: 8 }}>
            {data.history.map((h) => (
              <View key={h.id} style={[styles.hist, { backgroundColor: c.surface }]}>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: c.text, fontWeight: "700", fontSize: 14.5 }}>
                    №{h.id} · {SEASON_KINDS[h.kind].title}
                  </Text>
                  <Text style={{ color: c.textSecondary, fontSize: 12.5, marginTop: 2 }}>
                    {when(h.starts_at)}
                    {h.closed_at ? ` — ${when(h.closed_at)}` : ""}
                  </Text>
                </View>
                <Text style={{ color: h.winners > 0 ? c.accent : c.textMuted, fontWeight: "700", fontSize: 13 }}>
                  {h.winners > 0 ? `призов: ${h.winners}` : "без призов"}
                </Text>
              </View>
            ))}
          </View>
        </>
      )}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  card: { borderRadius: 20, borderWidth: 1.5, padding: 16, marginBottom: 14 },
  cardHead: { flexDirection: "row", alignItems: "center", gap: 10 },
  cardTitle: { fontSize: 17, fontWeight: "800", flexShrink: 1 },
  btn: { minHeight: 48, borderRadius: 14, alignItems: "center", justifyContent: "center", paddingHorizontal: 16, paddingVertical: 10 },
  btnText: { color: "#fff", fontWeight: "700", fontSize: 15, textAlign: "center" },
  section: { fontSize: 16, fontWeight: "800", marginTop: 10, marginBottom: 10 },
  hist: { flexDirection: "row", alignItems: "center", padding: 12, borderRadius: 14 },
});
