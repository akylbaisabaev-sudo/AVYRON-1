import React, { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { Avatar } from "../components/Avatar";
import { BottomSheet } from "../components/BottomSheet";
import { IconButton } from "../components/IconButton";
import { PressableScale } from "../components/PressableScale";
import { ReportsPanel } from "../components/ReportsPanel";
import { AdminTourneyPanel } from "../components/AdminTourneyPanel";
import { ProfileBadges, RolePill, TierPill } from "../components/Badges";
import { SearchBar } from "../components/SearchBar";
import { useTheme } from "../theme/ThemeContext";
import * as api from "../lib/api";
import { AdminStats, AdminUser, DeviceRecord, hasPremium, PremiumTier } from "../types";
import { formatBanUntil, formatCallTime, formatDayLabel } from "../lib/format";
import { hapticHeavy, hapticTap } from "../lib/haptics";

interface Props {
  onClose: () => void;
}

const PREMIUM_DURATIONS: { label: string; days: number }[] = [
  { label: "7 дней", days: 7 },
  { label: "30 дней", days: 30 },
  { label: "90 дней", days: 90 },
  { label: "1 год", days: 365 },
  { label: "Навсегда", days: 36500 },
];

const BAN_DURATIONS: { label: string; minutes: number | null }[] = [
  { label: "1 час", minutes: 60 },
  { label: "1 день", minutes: 1440 },
  { label: "7 дней", minutes: 10080 },
  { label: "30 дней", minutes: 43200 },
  { label: "Навсегда", minutes: null },
];

export const AdminScreen: React.FC<Props> = ({ onClose }) => {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const { user, refreshProfile } = useAuth();
  const { showToast } = useToast();

  const [users, setUsers] = useState<AdminUser[]>([]);
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [q, setQ] = useState("");
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<AdminUser | null>(null);
  const [tier, setTier] = useState<PremiumTier>("premium");
  const [busy, setBusy] = useState(false);

  // блокировка
  const [banReason, setBanReason] = useState("");
  const [byDevice, setByDevice] = useState(true);
  const [byIp, setByIp] = useState(false);
  const [devices, setDevices] = useState<DeviceRecord[]>([]);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // вкладки «Люди» и «Жалобы»; на второй виден счётчик нерассмотренных жалоб
  const [tab, setTab] = useState<"people" | "reports" | "games">("people");
  const [openReports, setOpenReports] = useState(0);

  const reqId = useRef(0);
  const isOwner = user?.role === "owner";

  const load = useCallback(
    async (query: string) => {
      const id = ++reqId.current;
      try {
        const list = await api.adminListUsers(query);
        if (id === reqId.current) setUsers(list);
      } catch (err: any) {
        showToast(err?.message || "Не удалось загрузить список", "alert-circle");
      } finally {
        if (id === reqId.current) setLoading(false);
      }
    },
    [showToast]
  );

  useEffect(() => {
    setLoading(true);
    const t = setTimeout(() => load(q), q ? 280 : 0);
    return () => clearTimeout(t);
  }, [q, load]);

  useEffect(() => {
    api.adminGetStats().then(setStats).catch(() => {});
    api.adminOpenReportsCount().then(setOpenReports).catch(() => {});
  }, []);

  /** Из жалобы открываем карточку автора: находим его в списке людей по @username. */
  const openReportedUser = async (userId: string, username: string) => {
    try {
      const list = await api.adminListUsers(username);
      const found = list.find((u) => u.id === userId);
      if (!found) return showToast("Аккаунт не найден: возможно, он уже удалён", "alert-circle");
      openUser(found);
    } catch (err: any) {
      showToast(err?.message || "Не удалось открыть аккаунт", "alert-circle");
    }
  };

  const refreshAll = async () => {
    await load(q);
    api.adminGetStats().then(setStats).catch(() => {});
    refreshProfile();
  };

  const openUser = async (u: AdminUser) => {
    hapticTap();
    setTier(u.premium_tier === "pro" ? "pro" : "premium");
    setBanReason(u.ban_reason || "");
    setByDevice(true);
    setByIp(false);
    setConfirmDelete(false);
    setDevices([]);
    setSelected(u);
    try {
      setDevices(await api.adminUserDevices(u.id));
    } catch {
      /* таблицы блокировок может ещё не быть */
    }
  };

  const act = async (fn: () => Promise<unknown>, okText: string, close = true) => {
    setBusy(true);
    try {
      await fn();
      await refreshAll();
      if (close) setSelected(null);
      showToast(okText, "checkmark-circle");
    } catch (err: any) {
      showToast(err?.message || "Не получилось", "alert-circle");
    } finally {
      setBusy(false);
    }
  };

  const banUser = (minutes: number | null) => {
    if (!selected) return;
    hapticHeavy();
    const label = minutes === null ? "навсегда" : BAN_DURATIONS.find((d) => d.minutes === minutes)?.label || "";
    act(async () => {
      const res = await api.adminBanUser(selected.id, minutes, banReason.trim() || "Нарушение правил", byDevice, byIp);
      const extra = [
        byDevice && res?.devices ? `устройств: ${res.devices}` : "",
        byIp && res?.ips ? `адресов: ${res.ips}` : "",
      ]
        .filter(Boolean)
        .join(", ");
      showToast(`Доступ закрыт ${label}${extra ? ` · ${extra}` : ""}`, "hand-left");
    }, `Доступ закрыт ${label}`);
  };

  const statCards = stats
    ? [
        { label: "Людей", value: stats.users, icon: "people" as const },
        { label: "Блокировок", value: stats.banned ?? 0, icon: "hand-left" as const },
        { label: "С галочкой", value: stats.verified, icon: "checkmark-circle" as const },
        { label: "С подпиской", value: stats.premium, icon: "diamond" as const },
        { label: "Сообщений", value: stats.messages, icon: "chatbubbles" as const },
        { label: "За сутки", value: stats.today, icon: "flash" as const },
      ]
    : [];

  return (
    <View style={[styles.root, { backgroundColor: c.bg }]}>
      <View style={[styles.header, { paddingTop: insets.top, backgroundColor: c.surface, borderBottomColor: c.border }]}>
        <IconButton name="chevron-back" size={26} color={c.accent} onPress={onClose} accessibilityLabel="Назад" />
        <View style={{ flex: 1 }}>
          <Text style={[styles.title, { color: c.text }]}>Панель {isOwner ? "владельца" : "админа"}</Text>
          <Text style={{ color: c.textSecondary, fontSize: 12.5 }}>Жалобы, галочки, подписки, доступ</Text>
        </View>
        <IconButton name="refresh" color={c.textSecondary} onPress={refreshAll} accessibilityLabel="Обновить" />
      </View>

      <View style={[styles.tabs, { backgroundColor: c.surface, borderBottomColor: c.border }]}>
        {(isOwner ? (["people", "reports", "games"] as const) : (["people", "reports"] as const)).map((t) => {
          const label = t === "people" ? "Люди" : t === "reports" ? "Жалобы" : "Соревнования";
          return (
            <PressableScale
              key={t}
              onPress={() => setTab(t)}
              scaleTo={0.97}
              style={[styles.tab, tab === t && { borderBottomColor: c.accent }]}
              accessibilityLabel={label}
            >
              <Text style={{ color: tab === t ? c.accent : c.textSecondary, fontWeight: "700", fontSize: 15 }}>{label}</Text>
              {t === "reports" && openReports > 0 && (
                <View style={[styles.tabBadge, { backgroundColor: c.danger }]}>
                  <Text style={{ color: "#fff", fontSize: 11.5, fontWeight: "800" }}>{openReports > 99 ? "99+" : openReports}</Text>
                </View>
              )}
            </PressableScale>
          );
        })}
      </View>

      {tab === "games" && isOwner ? (
        <AdminTourneyPanel />
      ) : tab === "reports" ? (
        <ReportsPanel onOpenUser={openReportedUser} onOpenCount={setOpenReports} />
      ) : (
      <FlatList
        data={users}
        keyExtractor={(u) => u.id}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
        ListHeaderComponent={
          <View>
            {statCards.length > 0 && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.stats}>
                {statCards.map((s) => (
                  <View key={s.label} style={[styles.stat, { backgroundColor: c.surface }]}>
                    <Ionicons name={s.icon} size={18} color={s.label === "Блокировок" && s.value > 0 ? c.danger : c.accent} />
                    <Text style={[styles.statValue, { color: c.text }]}>{s.value}</Text>
                    <Text style={{ color: c.textSecondary, fontSize: 12 }}>{s.label}</Text>
                  </View>
                ))}
              </ScrollView>
            )}
            <View style={{ paddingHorizontal: 12, paddingBottom: 8 }}>
              <SearchBar value={q} onChangeText={setQ} placeholder="Имя, @username или почта" />
            </View>
          </View>
        }
        renderItem={({ item }) => {
          const premium = hasPremium(item);
          return (
            <PressableScale
              onPress={() => openUser(item)}
              style={[styles.row, { backgroundColor: c.surface }, item.banned && { borderWidth: 1, borderColor: "rgba(239,68,68,0.45)" }]}
              hoverStyle={{ backgroundColor: c.hover }}
              scaleTo={0.985}
            >
              <View style={{ opacity: item.banned ? 0.55 : 1 }}>
                <Avatar url={item.avatar_url} name={item.display_name} size={46} />
              </View>
              <View style={{ flex: 1, marginLeft: 12 }}>
                <View style={styles.nameRow}>
                  <Text style={[styles.name, { color: c.text }]} numberOfLines={1}>
                    {item.display_name}
                  </Text>
                  <ProfileBadges profile={item} animated={false} />
                </View>
                <Text style={{ color: c.textSecondary, fontSize: 13 }} numberOfLines={1}>
                  @{item.username} · {item.email}
                </Text>
                <View style={styles.tags}>
                  {item.banned && (
                    <View style={[styles.banPill, { backgroundColor: "rgba(239,68,68,0.16)" }]}>
                      <Ionicons name="hand-left" size={11} color={c.danger} />
                      <Text style={[styles.banText, { color: c.danger }]}>
                        {item.ban_until ? formatBanUntil(item.ban_until) : "навсегда"}
                      </Text>
                    </View>
                  )}
                  <RolePill role={item.role} />
                  {premium && <TierPill tier={item.premium_tier} />}
                </View>
              </View>
              <Ionicons name="chevron-forward" size={18} color={c.textMuted} />
            </PressableScale>
          );
        }}
        ListEmptyComponent={
          loading ? (
            <ActivityIndicator color={c.accent} style={{ marginTop: 40 }} />
          ) : (
            <Text style={{ color: c.textSecondary, textAlign: "center", marginTop: 40 }}>Никого не нашли</Text>
          )
        }
      />
      )}

      <BottomSheet visible={!!selected} onClose={() => setSelected(null)} heightRatio={0.88}>
        {selected && (
          <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 48 }} keyboardShouldPersistTaps="handled">
            <View style={{ alignItems: "center" }}>
              <Avatar url={selected.avatar_url} name={selected.display_name} size={72} />
              <View style={[styles.nameRow, { marginTop: 10 }]}>
                <Text style={[styles.sheetName, { color: c.text }]}>{selected.display_name}</Text>
                <ProfileBadges profile={selected} />
              </View>
              <Text style={{ color: c.textSecondary, fontSize: 14, marginTop: 2 }}>@{selected.username}</Text>
              <Text style={{ color: c.textMuted, fontSize: 13, marginTop: 2 }}>{selected.email}</Text>
              {hasPremium(selected) && (
                <Text style={{ color: c.textSecondary, fontSize: 13, marginTop: 8 }}>
                  Подписка до {formatDayLabel(selected.premium_until || undefined)}
                </Text>
              )}
              {selected.banned && (
                <View style={[styles.banBanner, { backgroundColor: "rgba(239,68,68,0.12)" }]}>
                  <Ionicons name="hand-left" size={17} color={c.danger} />
                  <Text style={{ color: c.danger, fontSize: 13.5, flex: 1, lineHeight: 19 }}>
                    Доступ закрыт: {selected.ban_reason || "нарушение правил"} ·{" "}
                    {selected.ban_until ? formatBanUntil(selected.ban_until) : "навсегда"}
                  </Text>
                </View>
              )}
            </View>

            {/* ───── Доступ ───── */}
            <Text style={[styles.section, { color: c.textSecondary }]}>Доступ</Text>

            {selected.banned ? (
              <PressableScale
                onPress={() => act(() => api.adminUnbanUser(selected.id), "Доступ открыт")}
                style={[styles.action, { backgroundColor: c.accentSoft }]}
                scaleTo={0.97}
              >
                <Ionicons name="lock-open" size={20} color={c.accent} />
                <Text style={{ color: c.accent, fontWeight: "700", fontSize: 15.5 }}>Разблокировать</Text>
              </PressableScale>
            ) : (
              <>
                <TextInput
                  value={banReason}
                  onChangeText={setBanReason}
                  placeholder="Причина — её увидит человек"
                  placeholderTextColor={c.textMuted}
                  maxLength={120}
                  style={[styles.input, { backgroundColor: c.surfaceAlt, color: c.text }, { outlineStyle: "none" } as object]}
                />

                <View style={[styles.optionRow, { borderBottomColor: c.border }]}>
                  <View style={{ flex: 1, marginRight: 12 }}>
                    <Text style={{ color: c.text, fontSize: 15, fontWeight: "500" }}>Заблокировать устройство</Text>
                    <Text style={{ color: c.textSecondary, fontSize: 12.5, marginTop: 3, lineHeight: 17 }}>
                      Новый аккаунт с этого же устройства закроется сразу. Известно устройств: {devices.length}
                    </Text>
                  </View>
                  <Switch value={byDevice} onValueChange={setByDevice} trackColor={{ true: c.danger, false: c.badgeMuted }} thumbColor="#fff" />
                </View>

                <View style={styles.optionRow}>
                  <View style={{ flex: 1, marginRight: 12 }}>
                    <Text style={{ color: c.text, fontSize: 15, fontWeight: "500" }}>Заблокировать адрес в сети</Text>
                    <Text style={{ color: c.textSecondary, fontSize: 12.5, marginTop: 3, lineHeight: 17 }}>
                      Строже, но может задеть соседей по тому же Wi-Fi
                    </Text>
                  </View>
                  <Switch value={byIp} onValueChange={setByIp} trackColor={{ true: c.danger, false: c.badgeMuted }} thumbColor="#fff" />
                </View>

                <View style={styles.durations}>
                  {BAN_DURATIONS.map((d) => (
                    <PressableScale
                      key={d.label}
                      onPress={() => banUser(d.minutes)}
                      style={[
                        styles.duration,
                        d.minutes === null
                          ? { backgroundColor: "rgba(239,68,68,0.16)" }
                          : { backgroundColor: c.surfaceAlt },
                      ]}
                      scaleTo={0.94}
                    >
                      <Text style={{ color: d.minutes === null ? c.danger : c.text, fontWeight: "600", fontSize: 14 }}>
                        {d.label}
                      </Text>
                    </PressableScale>
                  ))}
                </View>
              </>
            )}

            {/* устройства */}
            {devices.length > 0 && (
              <View style={[styles.devices, { backgroundColor: c.surfaceAlt }]}>
                <Text style={{ color: c.textSecondary, fontSize: 12.5, fontWeight: "700", marginBottom: 8 }}>
                  ОТКУДА ЗАХОДИЛ
                </Text>
                {devices.slice(0, 4).map((d) => (
                  <View key={d.device_id} style={{ marginBottom: 8 }}>
                    <Text style={{ color: c.text, fontSize: 13 }} numberOfLines={1}>
                      {(d.user_agent || "").includes("Windows")
                        ? "Windows"
                        : (d.user_agent || "").includes("Android")
                          ? "Android"
                          : (d.user_agent || "").includes("iPhone")
                            ? "iPhone"
                            : "Устройство"}
                      {d.ip ? ` · ${d.ip}` : ""}
                    </Text>
                    <Text style={{ color: c.textMuted, fontSize: 11.5 }}>{formatCallTime(d.last_seen)}</Text>
                  </View>
                ))}
              </View>
            )}

            {/* ───── Галочка ───── */}
            <Text style={[styles.section, { color: c.textSecondary }]}>Галочка проверенного аккаунта</Text>
            <PressableScale
              onPress={() =>
                act(
                  () => api.adminSetVerified(selected.id, !selected.is_verified),
                  selected.is_verified ? "Галочка снята" : "Галочка выдана"
                )
              }
              style={[styles.action, { backgroundColor: selected.is_verified ? "rgba(239,68,68,0.12)" : c.accentSoft }]}
              scaleTo={0.97}
            >
              <Ionicons
                name={selected.is_verified ? "close-circle" : "checkmark-circle"}
                size={20}
                color={selected.is_verified ? c.danger : c.accent}
              />
              <Text style={{ color: selected.is_verified ? c.danger : c.accent, fontWeight: "700", fontSize: 15.5 }}>
                {selected.is_verified ? "Снять галочку" : "Выдать галочку"}
              </Text>
            </PressableScale>

            {/* ───── Подписка ───── */}
            <Text style={[styles.section, { color: c.textSecondary }]}>Подписка</Text>
            <View style={styles.tierRow}>
              {(["pro", "premium"] as PremiumTier[]).map((t) => (
                <Pressable
                  key={t}
                  onPress={() => setTier(t)}
                  style={[
                    styles.tierBtn,
                    { borderColor: tier === t ? c.accent : c.border, backgroundColor: tier === t ? c.accentSoft : "transparent" },
                  ]}
                >
                  <TierPill tier={t} />
                </Pressable>
              ))}
            </View>
            <View style={styles.durations}>
              {PREMIUM_DURATIONS.map((d) => (
                <PressableScale
                  key={d.days}
                  onPress={() => act(() => api.adminSetPremium(selected.id, d.days, tier), `Подписка выдана: ${d.label}`)}
                  style={[styles.duration, { backgroundColor: c.surfaceAlt }]}
                  scaleTo={0.94}
                >
                  <Text style={{ color: c.text, fontWeight: "600", fontSize: 14 }}>{d.label}</Text>
                </PressableScale>
              ))}
            </View>
            {hasPremium(selected) && (
              <PressableScale
                onPress={() => act(() => api.adminSetPremium(selected.id, 0), "Подписка снята")}
                style={[styles.action, { backgroundColor: "rgba(239,68,68,0.12)", marginTop: 10 }]}
                scaleTo={0.97}
              >
                <Ionicons name="close-circle" size={20} color={c.danger} />
                <Text style={{ color: c.danger, fontWeight: "700", fontSize: 15.5 }}>Снять подписку</Text>
              </PressableScale>
            )}

            {/* ───── Права ───── */}
            {isOwner && selected.role !== "owner" && (
              <>
                <Text style={[styles.section, { color: c.textSecondary }]}>Права</Text>
                <PressableScale
                  onPress={() =>
                    act(
                      () => api.adminSetRole(selected.id, selected.role === "admin" ? "user" : "admin"),
                      selected.role === "admin" ? "Права администратора сняты" : "Назначен администратором"
                    )
                  }
                  style={[styles.action, { backgroundColor: selected.role === "admin" ? "rgba(239,68,68,0.12)" : c.accentSoft }]}
                  scaleTo={0.97}
                >
                  <Ionicons
                    name={selected.role === "admin" ? "shield-outline" : "shield-checkmark"}
                    size={20}
                    color={selected.role === "admin" ? c.danger : c.accent}
                  />
                  <Text style={{ color: selected.role === "admin" ? c.danger : c.accent, fontWeight: "700", fontSize: 15.5 }}>
                    {selected.role === "admin" ? "Убрать из администраторов" : "Назначить администратором"}
                  </Text>
                </PressableScale>
                <Text style={{ color: c.textMuted, fontSize: 12.5, marginTop: 8, lineHeight: 18 }}>
                  Администратор сможет выдавать галочки, подписки и закрывать доступ, но не сможет менять права и удалять аккаунты.
                </Text>
              </>
            )}

            {/* ───── Удаление ───── */}
            {isOwner && selected.role !== "owner" && (
              <>
                <Text style={[styles.section, { color: c.textSecondary }]}>Опасная зона</Text>
                {confirmDelete ? (
                  <View style={[styles.confirm, { backgroundColor: "rgba(239,68,68,0.10)" }]}>
                    <Text style={{ color: c.text, fontSize: 14, lineHeight: 20 }}>
                      Аккаунт и вся его переписка удалятся навсегда. Отменить это будет нельзя.
                    </Text>
                    <View style={{ flexDirection: "row", gap: 10, marginTop: 14 }}>
                      <PressableScale
                        onPress={() => setConfirmDelete(false)}
                        style={[styles.confirmBtn, { backgroundColor: c.surfaceAlt }]}
                        scaleTo={0.96}
                      >
                        <Text style={{ color: c.text, fontWeight: "600" }}>Отмена</Text>
                      </PressableScale>
                      <PressableScale
                        onPress={() => act(() => api.adminDeleteUser(selected.id), "Аккаунт удалён")}
                        style={[styles.confirmBtn, { backgroundColor: c.danger }]}
                        scaleTo={0.96}
                      >
                        <Text style={{ color: "#fff", fontWeight: "700" }}>Удалить навсегда</Text>
                      </PressableScale>
                    </View>
                  </View>
                ) : (
                  <PressableScale
                    onPress={() => setConfirmDelete(true)}
                    style={[styles.action, { backgroundColor: "rgba(239,68,68,0.12)" }]}
                    scaleTo={0.97}
                  >
                    <Ionicons name="trash-outline" size={20} color={c.danger} />
                    <Text style={{ color: c.danger, fontWeight: "700", fontSize: 15.5 }}>Удалить аккаунт</Text>
                  </PressableScale>
                )}
              </>
            )}

            {busy && <ActivityIndicator color={c.accent} style={{ marginTop: 16 }} />}
          </ScrollView>
        )}
      </BottomSheet>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: { flexDirection: "row", alignItems: "center", paddingHorizontal: 4, borderBottomWidth: StyleSheet.hairlineWidth },
  title: { fontSize: 18, fontWeight: "800" },
  tabs: { flexDirection: "row", borderBottomWidth: StyleSheet.hairlineWidth },
  tab: { flex: 1, height: 46, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, borderBottomWidth: 2.5, borderBottomColor: "transparent" },
  tabBadge: { minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 6, alignItems: "center", justifyContent: "center" },
  stats: { paddingHorizontal: 12, paddingVertical: 12, gap: 8 },
  stat: { width: 112, borderRadius: 16, padding: 12, gap: 2 },
  statValue: { fontSize: 20, fontWeight: "800", marginTop: 4 },
  row: { flexDirection: "row", alignItems: "center", padding: 12, marginHorizontal: 12, marginBottom: 8, borderRadius: 16 },
  nameRow: { flexDirection: "row", alignItems: "center" },
  name: { fontSize: 16, fontWeight: "700", flexShrink: 1 },
  tags: { flexDirection: "row", gap: 6, marginTop: 6, flexWrap: "wrap" },
  banPill: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 7, height: 20, borderRadius: 10 },
  banText: { fontSize: 11, fontWeight: "800" },
  banBanner: { flexDirection: "row", alignItems: "center", gap: 10, padding: 12, borderRadius: 14, marginTop: 14, width: "100%" },
  sheetName: { fontSize: 20, fontWeight: "800" },
  section: { fontSize: 13, fontWeight: "700", textTransform: "uppercase", letterSpacing: 0.6, marginTop: 24, marginBottom: 10 },
  action: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, height: 50, borderRadius: 14 },
  input: { height: 48, borderRadius: 14, paddingHorizontal: 14, fontSize: 15.5, marginBottom: 6 },
  optionRow: { flexDirection: "row", alignItems: "center", paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: "transparent" },
  tierRow: { flexDirection: "row", gap: 10, marginBottom: 12 },
  tierBtn: { flex: 1, borderWidth: 1.5, borderRadius: 14, paddingVertical: 12, alignItems: "center" },
  durations: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 12 },
  duration: { paddingHorizontal: 16, height: 42, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  devices: { borderRadius: 14, padding: 14, marginTop: 16 },
  confirm: { borderRadius: 16, padding: 16 },
  confirmBtn: { flex: 1, height: 46, borderRadius: 12, alignItems: "center", justifyContent: "center" },
});
