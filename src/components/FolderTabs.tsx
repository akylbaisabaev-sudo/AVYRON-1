import React, { useEffect, useRef, useState } from "react";
import { Animated, LayoutChangeEvent, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "../theme/ThemeContext";
import { hapticTap } from "../lib/haptics";

export interface FolderTab<K extends string> {
  key: K;
  label: string;
  badge?: number;
  /** Ionicons name — used for custom folder tabs */
  icon?: string;
  /** Accent color for custom folder tab */
  color?: string;
}

interface Props<K extends string> {
  tabs: FolderTab<K>[];
  active: K;
  onChange: (key: K) => void;
}

/** Telegram folders rendered as WhatsApp-style filter chips with a sliding pill. */
export function FolderTabs<K extends string>({ tabs, active, onChange }: Props<K>) {
  const { c } = useTheme();
  const [layouts, setLayouts] = useState<Record<string, { x: number; w: number }>>({});
  const x = useRef(new Animated.Value(0)).current;
  const w = useRef(new Animated.Value(0)).current;
  const first = useRef(true);

  useEffect(() => {
    const l = layouts[active];
    if (!l) return;
    if (first.current) {
      x.setValue(l.x);
      w.setValue(l.w);
      first.current = false;
      return;
    }
    Animated.parallel([
      Animated.spring(x, { toValue: l.x, useNativeDriver: false, damping: 20, stiffness: 240 }),
      Animated.spring(w, { toValue: l.w, useNativeDriver: false, damping: 20, stiffness: 240 }),
    ]).start();
  }, [active, layouts, x, w]);

  const onLayout = (key: string) => (e: LayoutChangeEvent) => {
    const { x: lx, width } = e.nativeEvent.layout;
    setLayouts((prev) => (prev[key]?.x === lx && prev[key]?.w === width ? prev : { ...prev, [key]: { x: lx, w: width } }));
  };

  const activeTab = tabs.find((t) => t.key === active);

  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
      <View style={styles.inner}>
        <Animated.View style={[styles.pill, { backgroundColor: activeTab?.color ? activeTab.color + "18" : c.accentSoft, left: x, width: w }]} />
        {tabs.map((t) => {
          const isActive = t.key === active;
          return (
            <Pressable
              key={t.key}
              onLayout={onLayout(t.key)}
              onPress={() => {
                hapticTap();
                onChange(t.key);
              }}
              style={[styles.chip, { borderColor: isActive ? "transparent" : c.border }]}
            >
              {!!t.icon && (
                <Ionicons
                  name={t.icon as any}
                  size={14}
                  color={isActive ? (t.color || c.accent) : c.textSecondary}
                  style={{ marginRight: 5 }}
                />
              )}
              <Text style={[styles.label, { color: isActive ? (t.color || c.accent) : c.textSecondary }]}>{t.label}</Text>
              {!!t.badge && (
                <View style={[styles.badge, { backgroundColor: isActive ? (t.color || c.accent) : c.badgeMuted }]}>
                  <Text style={styles.badgeText}>{t.badge}</Text>
                </View>
              )}
            </Pressable>
          );
        })}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  row: { paddingHorizontal: 12, paddingVertical: 8 },
  inner: { flexDirection: "row", gap: 8 },
  pill: { position: "absolute", top: 0, bottom: 0, borderRadius: 18 },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    height: 34,
    paddingHorizontal: 14,
    borderRadius: 18,
    borderWidth: 1,
  },
  label: { fontSize: 14, fontWeight: "600" },
  badge: { marginLeft: 6, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 5, alignItems: "center", justifyContent: "center" },
  badgeText: { color: "#fff", fontSize: 11, fontWeight: "700" },
});
