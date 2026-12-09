import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { PressableScale } from "./PressableScale";
import { PrizeList } from "./TournamentPanel";
import { useToast } from "../context/ToastContext";
import { useTheme } from "../theme/ThemeContext";
import * as api from "../lib/api";
import { AdminTourneyOverview, TourneyKind, TourneyStatus } from "../types";
import { leftText, TOURNEY_KINDS, TOURNEY_MIN, TOURNEY_SIGNUP_DAYS } from "../lib/avix";
import { gameMeta } from "../lib/games";
import { formatClock, formatDayLabel, pluralRu } from "../lib/format";
import { hapticHeavy, hapticTap } from "../lib/haptics";

type Confirm = TourneyKind | "cancel" | null;

const STATUS_TEXT: Record<TourneyStatus, string> = {
  signup: "идёт запись",
  repick: "повторный выбор игры",
  playing: "идёт турнир",
  finished: "завершено",
  cancelled: "отменено",
};

/** Вкладка владельца «Соревнования»: запустить двухнедельное или месячное, посмотреть запись, отменить. */
export const AdminTourneyPanel: React.FC = () => {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const { showToast } = useToast();
  const [data, setData] = useState<AdminTourneyOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  /** кнопка, которую нажали один раз и ждём второго нажатия */
  const [confirm, setConfirm] = useState<Confirm>(null);

  const load = useCallback(async () => {
    try {
      setData(await api.adminTourneyOverview());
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
        Не получилось загрузить. Проверьте, что файлы supabase/avix.sql и supabase/tournaments.sql запущены в Supabase, и обновите страницу.
      </Text>
    );
  }

  const a = data.active;
  const when = (iso: string) => `${formatDayLabel(iso)}, ${formatClock(iso)}`;
  const day = (iso: string) => formatDayLabel(iso);

  return (
    <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: insets.bottom + 28 }} keyboardShouldPersistTaps="handled">
      <Text style={{ color: c.textSecondary, fontSize: 13.5, lineHeight: 19, marginBottom: 12 }}>
        Вы запускаете соревнование для всех. {TOURNEY_SIGNUP_DAYS} дней идёт запись: каждый выбирает игру. Игры, где записалось меньше {TOURNEY_MIN} человек, отменяются, а их участникам дают сутки выбрать другую. Потом турнир на вылет в каждой игре отдельно, призы выдаются сразу после финала.
      </Text>

      {a ? (
        <View style={[styles.card, { backgroundColor: c.surface, borderColor: TOURNEY_KINDS[a.kind].color }]}>
          <View style={styles.cardHead}>
            <Ionicons name="trophy" size={22} color={TOURNEY_KINDS[a.kind].color} />
            <Text style={[styles.cardTitle, { color: c.text }]}>
              {TOURNEY_KINDS[a.kind].title} №{a.id}
            </Text>
          </View>
          <Text style={{ color: c.textSecondary, fontSize: 14, marginTop: 6 }}>
            Сейчас: {STATUS_TEXT[a.status]}
            {a.status === "signup" ? `. Запись до ${when(a.signup_ends_at)}, осталось ${leftText(a.signup_ends_at, data.now)}` : ""}
            {a.status === "repick" && a.repick_ends_at ? `. Выбор до ${when(a.repick_ends_at)}, осталось ${leftText(a.repick_ends_at, data.now)}` : ""}
          </Text>
          <Text style={{ color: c.textSecondary, fontSize: 14, marginTop: 2 }}>
            Записалось: {a.total} {pluralRu(a.total, "человек", "человека", "человек")} · на партию {a.round_hours} ч
          </Text>

          <View style={{ gap: 6, marginTop: 12 }}>
            {a.games.map((g) => (
              <View key={g.kind} style={[styles.gameLine, { backgroundColor: c.surfaceAlt }]}>
                <Text style={{ color: c.text, fontWeight: "700", fontSize: 14.5, flex: 1 }}>{gameMeta(g.kind).title}</Text>
                <Text style={{ color: g.bracket_status === "cancelled" ? c.danger : g.viable || g.bracket_status ? "#16A34A" : c.textSecondary, fontWeight: "700", fontSize: 13 }}>
                  {g.bracket_status === "cancelled"
                    ? `отменена · ${g.players}`
                    : g.bracket_status === "done"
                      ? `сыграна · ${g.players}`
                      : g.bracket_status === "playing"
                        ? `идёт · ${g.players} · матчей осталось ${g.matches_left}`
                        : `${g.players} из ${data.min_players}`}
                </Text>
              </View>
            ))}
          </View>

          <Text style={{ color: c.textSecondary, fontSize: 13, marginTop: 14, marginBottom: 8 }}>Призы в каждой игре:</Text>
          <View>
            <PrizeList plan={a.plan} />
          </View>

          <PressableScale
            onPress={() =>
              run("cancel", async () => {
                await api.adminTourneyCancel();
                return "Соревнование отменено, призов нет";
              })
            }
            disabled={busy}
            scaleTo={0.98}
            containerStyle={{ marginTop: 14 }}
            style={[styles.btn, { backgroundColor: confirm === "cancel" ? c.danger : c.surfaceAlt }]}
          >
            <Text style={[styles.btnText, { color: confirm === "cancel" ? "#fff" : c.danger }]}>
              {confirm === "cancel" ? "Точно отменить? Сетки пропадут, призов не будет" : "Отменить соревнование"}
            </Text>
          </PressableScale>
        </View>
      ) : (
        (["biweek", "month"] as TourneyKind[]).map((k) => {
          const meta = TOURNEY_KINDS[k];
          return (
            <View key={k} style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
              <View style={styles.cardHead}>
                <Ionicons name="trophy" size={22} color={meta.color} />
                <Text style={[styles.cardTitle, { color: c.text }]}>{meta.title}</Text>
              </View>
              <Text style={{ color: c.textSecondary, fontSize: 13.5, lineHeight: 19, marginTop: 6, marginBottom: 12 }}>
                {TOURNEY_SIGNUP_DAYS} дней запись, потом турнир. На одну партию {data.hours[k]} часов. Призы в каждой из четырёх игр:
              </Text>
              <PrizeList plan={data.plans[k]} />
              <PressableScale
                onPress={() =>
                  run(k, async () => {
                    await api.adminTourneyStart(k);
                    return `${meta.title} запущено: открыта запись`;
                  })
                }
                disabled={busy}
                scaleTo={0.98}
                containerStyle={{ marginTop: 14 }}
                style={[styles.btn, { backgroundColor: confirm === k ? "#16A34A" : meta.color }]}
              >
                <Text style={styles.btnText}>{confirm === k ? `Точно? Нажмите ещё раз: откроется запись на ${TOURNEY_SIGNUP_DAYS} дней` : "Запустить"}</Text>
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
                    №{h.id} · {TOURNEY_KINDS[h.kind].title}
                  </Text>
                  <Text style={{ color: c.textSecondary, fontSize: 12.5, marginTop: 2 }}>
                    {day(h.created_at)}
                    {h.closed_at ? ` — ${day(h.closed_at)}` : ""}
                    {h.status === "cancelled" ? `. Отменено${h.reason ? `: ${h.reason}` : ""}` : `. Играли: ${h.players}`}
                  </Text>
                  {h.champions.map((ch) => (
                    <Text key={ch.game_kind} style={{ color: c.textSecondary, fontSize: 12.5, marginTop: 2 }}>
                      {gameMeta(ch.game_kind).title}: {ch.display_name}
                      {ch.username ? ` (@${ch.username})` : ""}
                    </Text>
                  ))}
                </View>
                <Text style={{ color: h.status === "finished" ? c.accent : c.textMuted, fontWeight: "700", fontSize: 13 }}>
                  {h.status === "finished" ? "сыграно" : "отменено"}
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
  gameLine: { flexDirection: "row", alignItems: "center", paddingHorizontal: 12, paddingVertical: 10, borderRadius: 12 },
});
