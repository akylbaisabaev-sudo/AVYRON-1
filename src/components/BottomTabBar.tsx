import React, { useEffect, useRef, useState } from "react";
import { Animated, Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "../theme/ThemeContext";
import { useLite } from "../context/SettingsContext";
import { ND, SPRING } from "../lib/anim";
import { hapticTap } from "../lib/haptics";
import { useSheetOpen } from "../lib/sheetState";
import { IconName } from "./IconButton";

export type TabKey = "chats" | "calls" | "contacts" | "settings";

/** Сколько места снизу оставлять спискам, чтобы последний пункт не прятался под панелью. */
export const TAB_BAR_SPACE = 96;

const BAR_HEIGHT = 64;
const PAD = 6;

const TABS: { key: TabKey; label: string; icon: IconName; iconActive: IconName }[] = [
  { key: "chats", label: "Чаты", icon: "chatbubbles-outline", iconActive: "chatbubbles" },
  { key: "calls", label: "Звонки", icon: "call-outline", iconActive: "call" },
  { key: "contacts", label: "Контакты", icon: "people-outline", iconActive: "people" },
  { key: "settings", label: "Настройки", icon: "settings-outline", iconActive: "settings" },
];

const TabItem: React.FC<{
  tab: (typeof TABS)[number];
  active: boolean;
  badge?: number;
  onPress: () => void;
}> = ({ tab, active, badge, onPress }) => {
  const { c } = useTheme();
  const a = useRef(new Animated.Value(active ? 1 : 0)).current;
  const press = useRef(new Animated.Value(1)).current;
  const badgePop = useRef(new Animated.Value(badge ? 1 : 0)).current;

  useEffect(() => {
    Animated.spring(a, { toValue: active ? 1 : 0, useNativeDriver: ND, ...SPRING.bouncy }).start();
  }, [active, a]);

  // значок «подпрыгивает», когда число меняется
  useEffect(() => {
    if (!badge) {
      badgePop.setValue(0);
      return;
    }
    badgePop.setValue(0.4);
    Animated.spring(badgePop, { toValue: 1, useNativeDriver: ND, ...SPRING.bouncy }).start();
  }, [badge, badgePop]);

  return (
    <Pressable
      onPress={() => {
        hapticTap();
        onPress();
      }}
      onPressIn={() => Animated.spring(press, { toValue: 0.86, useNativeDriver: ND, ...SPRING.snappy }).start()}
      onPressOut={() => Animated.spring(press, { toValue: 1, useNativeDriver: ND, ...SPRING.bouncy }).start()}
      style={styles.item}
      accessibilityRole="tab"
      accessibilityLabel={tab.label}
      accessibilityState={{ selected: active }}
    >
      <Animated.View style={{ alignItems: "center", transform: [{ scale: press }] }}>
        <Animated.View
          style={{
            transform: [
              { translateY: a.interpolate({ inputRange: [0, 1], outputRange: [0, -1.5] }) },
              { scale: a.interpolate({ inputRange: [0, 1], outputRange: [1, 1.12] }) },
            ],
          }}
        >
          <Ionicons name={active ? tab.iconActive : tab.icon} size={23} color={active ? "#fff" : c.textSecondary} />
          {!!badge && (
            <Animated.View style={[styles.badge, { backgroundColor: c.danger, borderColor: c.surface, transform: [{ scale: badgePop }] }]}>
              <Text style={styles.badgeText}>{badge > 99 ? "99+" : badge}</Text>
            </Animated.View>
          )}
        </Animated.View>
        <Text style={[styles.label, { color: active ? "#fff" : c.textSecondary, fontWeight: active ? "700" : "500" }]} numberOfLines={1}>
          {tab.label}
        </Text>
      </Animated.View>
    </Pressable>
  );
};

/** Парящая стеклянная панель: под активной вкладкой скользит светящаяся «капля». */
export const BottomTabBar: React.FC<{ active: TabKey; onChange: (k: TabKey) => void; badges?: Partial<Record<TabKey, number>> }> = ({
  active,
  onChange,
  badges = {},
}) => {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const lite = useLite();
  const [barW, setBarW] = useState(0);
  const index = TABS.findIndex((t) => t.key === active);
  const pos = useRef(new Animated.Value(index)).current;
  const squash = useRef(new Animated.Value(0)).current;
  // пока открыта шторка (например, выбор эмодзи-статуса), панель уезжает вниз и не закрывает её кнопки
  const covered = useSheetOpen();
  const hide = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.timing(hide, { toValue: covered ? 1 : 0, duration: covered ? 160 : 220, useNativeDriver: ND }).start();
  }, [covered, hide]);

  useEffect(() => {
    Animated.spring(pos, { toValue: index, useNativeDriver: ND, damping: 17, stiffness: 210, mass: 0.85 }).start();
    // капля слегка вытягивается в движении и собирается обратно
    squash.setValue(1);
    Animated.spring(squash, { toValue: 0, useNativeDriver: ND, damping: 12, stiffness: 180 }).start();
  }, [index, pos, squash]);

  const itemW = barW > 0 ? (barW - PAD * 2) / TABS.length : 0;

  return (
    <Animated.View
      pointerEvents={covered ? "none" : "box-none"}
      style={[
        styles.wrap,
        {
          bottom: Math.max(insets.bottom, 10),
          opacity: hide.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }),
          transform: [{ translateY: hide.interpolate({ inputRange: [0, 1], outputRange: [0, BAR_HEIGHT + 40] }) }],
        },
      ]}
    >
      <View
        onLayout={(e) => setBarW(e.nativeEvent.layout.width)}
        style={[
          styles.bar,
          { backgroundColor: lite ? c.surface : c.glass, borderColor: c.glassBorder },
          (lite
            ? { boxShadow: c.isDark ? "0 6px 16px rgba(0,0,0,0.45)" : "0 6px 16px rgba(30,20,80,0.14)" }
            : {
                backdropFilter: "blur(22px) saturate(160%)",
                WebkitBackdropFilter: "blur(22px) saturate(160%)",
                boxShadow: c.isDark ? "0 14px 40px rgba(0,0,0,0.55), 0 0 0 1px rgba(255,255,255,0.02) inset" : "0 12px 32px rgba(30,20,80,0.16)",
              }) as object,
        ]}
      >
        {itemW > 0 && (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.drop,
              {
                width: itemW,
                transform: [
                  { translateX: pos.interpolate({ inputRange: [0, TABS.length - 1], outputRange: [0, itemW * (TABS.length - 1)] }) },
                  { scaleX: squash.interpolate({ inputRange: [0, 1], outputRange: [1, 1.22] }) },
                  { scaleY: squash.interpolate({ inputRange: [0, 1], outputRange: [1, 0.86] }) },
                ],
              },
            ]}
          >
            <LinearGradient
              colors={c.outGradient}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={[styles.dropFill, { boxShadow: `0 6px 20px ${c.glow}` } as object]}
            />
          </Animated.View>
        )}
        {TABS.map((t) => (
          <TabItem key={t.key} tab={t} active={active === t.key} badge={badges[t.key]} onPress={() => onChange(t.key)} />
        ))}
      </View>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  wrap: { position: "absolute", left: 0, right: 0, alignItems: "center", paddingHorizontal: 12 },
  bar: {
    flexDirection: "row",
    alignItems: "center",
    width: "100%",
    maxWidth: 460,
    height: BAR_HEIGHT,
    borderRadius: BAR_HEIGHT / 2,
    borderWidth: 1,
    padding: PAD,
  },
  drop: { position: "absolute", left: PAD, top: PAD, bottom: PAD },
  dropFill: { flex: 1, borderRadius: (BAR_HEIGHT - PAD * 2) / 2 },
  item: { flex: 1, height: "100%", alignItems: "center", justifyContent: "center" },
  label: { fontSize: 10.5, marginTop: 2, letterSpacing: 0.1 },
  badge: {
    position: "absolute",
    top: -7,
    right: -12,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
    paddingHorizontal: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  badgeText: { color: "#fff", fontSize: 9.5, fontWeight: "800" },
});
