import React, { useEffect, useState } from "react";
import { FlatList, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { useCall } from "../context/CallContext";
import { callsSupported, callsUnavailableReason } from "../lib/webrtc";
import { useToast } from "../context/ToastContext";
import { Avatar } from "../components/Avatar";
import { FolderTabs } from "../components/FolderTabs";
import { IconButton } from "../components/IconButton";
import { PressableScale } from "../components/PressableScale";
import { ScreenHeader } from "../components/ScreenHeader";
import { useTheme } from "../theme/ThemeContext";
import { formatCallTime, formatDuration } from "../lib/format";
import { CallLog } from "../types";

interface Props {
  onCall: (log: CallLog, video: boolean) => void;
}

export const CallsScreen: React.FC<Props> = ({ onCall }) => {
  const { c } = useTheme();
  const { history: calls, refreshHistory, missedUnseen, markMissedSeen } = useCall();
  const { showToast } = useToast();
  const [filter, setFilter] = useState<"all" | "missed">("all");
  // Кнопки «Все / Пропущенные» появляются, только когда есть новый непросмотренный пропущенный
  // (как в WhatsApp). Раз показав, держим их, пока человек на этом экране.
  const [tabsShown, setTabsShown] = useState(false);
  const data = calls.filter((x) => filter === "all" || x.direction === "missed");

  useEffect(() => {
    if (missedUnseen > 0) setTabsShown(true);
  }, [missedUnseen]);
  const showTabs = missedUnseen > 0 || tabsShown;

  // открыли «Пропущенные» — считаем их просмотренными (значок гаснет и здесь, и внизу)
  useEffect(() => {
    if (filter === "missed") markMissedSeen();
  }, [filter, markMissedSeen]);

  return (
    <View style={styles.root}>
      <ScreenHeader title="Звонки" right={<IconButton name="refresh-outline" onPress={refreshHistory} accessibilityLabel="Обновить" />} />
      <FlatList
        data={data}
        keyExtractor={(i) => i.id}
        contentContainerStyle={{ paddingBottom: 110 }}
        ListEmptyComponent={
          <View style={{ alignItems: "center", paddingTop: 50, paddingHorizontal: 32 }}>
            <View style={[styles.linkIcon, { backgroundColor: c.accentSoft, width: 72, height: 72, borderRadius: 36 }]}>
              <Ionicons name="call-outline" size={30} color={c.accent} />
            </View>
            <Text style={{ color: c.text, fontSize: 17, fontWeight: "700", marginTop: 14 }}>Звонков пока нет</Text>
            <Text style={{ color: c.textSecondary, textAlign: "center", marginTop: 6, lineHeight: 20 }}>
              Откройте чат с человеком и нажмите трубку в шапке
            </Text>
          </View>
        }
        ListHeaderComponent={
          <View>
            {showTabs && (
              <FolderTabs
                tabs={[
                  { key: "all", label: "Все" },
                  { key: "missed", label: "Пропущенные", badge: missedUnseen },
                ]}
                active={filter}
                onChange={setFilter}
              />
            )}
            <PressableScale
              onPress={() => showToast(callsSupported ? "Позвонить можно из чата или списка контактов" : callsUnavailableReason(), "information-circle")}
              style={styles.linkRow}
              hoverStyle={{ backgroundColor: c.hover }}
              scaleTo={0.98}
            >
              <LinearGradient colors={c.outGradient} style={styles.linkIcon}>
                <Ionicons name="link" size={24} color="#fff" />
              </LinearGradient>
              <View style={{ marginLeft: 14, flex: 1 }}>
                <Text style={[styles.name, { color: c.text }]}>{callsSupported ? "Как позвонить" : "Звонки недоступны"}</Text>
                <Text style={{ color: c.textSecondary, fontSize: 13.5, marginTop: 2 }} numberOfLines={2}>
                  {callsSupported ? "Откройте чат и нажмите трубку или камеру в шапке" : callsUnavailableReason()}
                </Text>
              </View>
            </PressableScale>
            <Text style={[styles.section, { color: c.textSecondary }]}>Недавние</Text>
          </View>
        }
        renderItem={({ item }) => {
          const isMissed = item.direction === "missed";
          const arrow = item.direction === "outgoing" ? "arrow-up" : "arrow-down";
          return (
            <PressableScale style={styles.row} hoverStyle={{ backgroundColor: c.hover }} scaleTo={0.985} onPress={() => onCall(item, item.kind === "video")}>
              <Avatar url={item.user.avatar_url} name={item.user.display_name} size={50} />
              <View style={{ marginLeft: 14, flex: 1 }}>
                <Text style={[styles.name, { color: isMissed ? c.danger : c.text }]}>{item.user.display_name}</Text>
                <View style={styles.meta}>
                  <Ionicons
                    name={arrow}
                    size={14}
                    color={isMissed ? c.danger : c.online}
                    style={{ transform: [{ rotate: "45deg" }], marginRight: 4 }}
                  />
                  <Text style={{ color: c.textSecondary, fontSize: 13.5 }}>
                    {formatCallTime(item.at)}
                    {item.duration ? ` · ${formatDuration(item.duration)}` : ""}
                  </Text>
                </View>
              </View>
              <IconButton name={item.kind === "video" ? "videocam-outline" : "call-outline"} color={c.accent} onPress={() => onCall(item, item.kind === "video")} />
            </PressableScale>
          );
        }}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1 },
  linkRow: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 10, marginHorizontal: 6, borderRadius: 16 },
  linkIcon: { width: 50, height: 50, borderRadius: 25, alignItems: "center", justifyContent: "center" },
  section: { fontSize: 14, fontWeight: "700", paddingHorizontal: 18, paddingTop: 14, paddingBottom: 6 },
  row: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 9, marginHorizontal: 6, borderRadius: 16 },
  name: { fontSize: 16, fontWeight: "600" },
  meta: { flexDirection: "row", alignItems: "center", marginTop: 3 },
});