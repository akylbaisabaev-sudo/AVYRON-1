import React from "react";
import { ScrollView, StyleSheet, Switch, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "../theme/ThemeContext";
import { IconButton, IconName } from "./IconButton";
import { PressableScale } from "./PressableScale";
import { hapticTap } from "../lib/haptics";

/** Общая обёртка для экранов настроек: шапка с кнопкой назад и прокрутка. */
export const SettingsPage: React.FC<{
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
}> = ({ title, subtitle, onClose, children }) => {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.root, { backgroundColor: c.bg }]}>
      <View style={[styles.header, { paddingTop: insets.top, backgroundColor: c.surface, borderBottomColor: c.border }]}>
        <IconButton name="chevron-back" size={26} color={c.accent} onPress={onClose} accessibilityLabel="Назад" />
        <View style={{ flex: 1 }}>
          <Text style={[styles.title, { color: c.text }]} numberOfLines={1}>
            {title}
          </Text>
          {!!subtitle && (
            <Text style={{ color: c.textSecondary, fontSize: 12.5 }} numberOfLines={1}>
              {subtitle}
            </Text>
          )}
        </View>
      </View>
      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 40 }}>{children}</ScrollView>
    </View>
  );
};

export const Section: React.FC<{ title?: string; hint?: string; children: React.ReactNode }> = ({ title, hint, children }) => {
  const { c } = useTheme();
  return (
    <View>
      {!!title && <Text style={[styles.sectionTitle, { color: c.textSecondary }]}>{title}</Text>}
      <View style={[styles.card, { backgroundColor: c.surface }]}>{children}</View>
      {!!hint && <Text style={[styles.hint, { color: c.textMuted }]}>{hint}</Text>}
    </View>
  );
};

/** Строка с переключателем. */
export const ToggleRow: React.FC<{
  icon?: IconName;
  color?: string;
  title: string;
  description?: string;
  value: boolean;
  onChange: (v: boolean) => void;
  last?: boolean;
}> = ({ icon, color, title, description, value, onChange, last }) => {
  const { c } = useTheme();
  return (
    <PressableScale
      onPress={() => {
        hapticTap();
        onChange(!value);
      }}
      scaleTo={0.99}
      style={styles.row}
      hoverStyle={{ backgroundColor: c.hover }}
    >
      {icon && (
        <View style={[styles.rowIcon, { backgroundColor: color || c.accent }]}>
          <Ionicons name={icon} size={17} color="#fff" />
        </View>
      )}
      <View style={[styles.rowBody, !last && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.border }]}>
        <View style={{ flex: 1, marginRight: 12 }}>
          <Text style={[styles.rowTitle, { color: c.text }]}>{title}</Text>
          {!!description && (
            <Text style={{ color: c.textSecondary, fontSize: 13, marginTop: 3, lineHeight: 18 }}>{description}</Text>
          )}
        </View>
        <Switch value={value} onValueChange={onChange} trackColor={{ true: c.accent, false: c.badgeMuted }} thumbColor="#fff" />
      </View>
    </PressableScale>
  );
};

/** Строка-кнопка. */
export const ActionRow: React.FC<{
  icon?: IconName;
  color?: string;
  title: string;
  description?: string;
  value?: string;
  onPress?: () => void;
  danger?: boolean;
  last?: boolean;
  chevron?: boolean;
}> = ({ icon, color, title, description, value, onPress, danger, last, chevron = true }) => {
  const { c } = useTheme();
  return (
    <PressableScale onPress={onPress} scaleTo={0.99} style={styles.row} hoverStyle={{ backgroundColor: c.hover }}>
      {icon && (
        <View style={[styles.rowIcon, { backgroundColor: danger ? c.danger : color || c.accent }]}>
          <Ionicons name={icon} size={17} color="#fff" />
        </View>
      )}
      <View style={[styles.rowBody, !last && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.border }]}>
        <View style={{ flex: 1, marginRight: 10 }}>
          <Text style={[styles.rowTitle, { color: danger ? c.danger : c.text }]}>{title}</Text>
          {!!description && (
            <Text style={{ color: c.textSecondary, fontSize: 13, marginTop: 3, lineHeight: 18 }}>{description}</Text>
          )}
        </View>
        {!!value && <Text style={{ color: c.textSecondary, fontSize: 15, marginRight: 6 }}>{value}</Text>}
        {chevron && onPress && <Ionicons name="chevron-forward" size={18} color={c.textMuted} />}
      </View>
    </PressableScale>
  );
};

/** Переключатель из нескольких вариантов. */
export function ChoiceRow<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { key: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  const { c } = useTheme();
  return (
    <View style={styles.choices}>
      {options.map((o) => {
        const active = o.key === value;
        return (
          <PressableScale
            key={o.key}
            onPress={() => {
              hapticTap();
              onChange(o.key);
            }}
            scaleTo={0.95}
            style={[
              styles.choice,
              { borderColor: active ? c.accent : c.border, backgroundColor: active ? c.accentSoft : "transparent" },
            ]}
          >
            <Text style={{ color: active ? c.accent : c.textSecondary, fontWeight: active ? "700" : "500", fontSize: 14 }}>
              {o.label}
            </Text>
          </PressableScale>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: { flexDirection: "row", alignItems: "center", paddingHorizontal: 4, borderBottomWidth: StyleSheet.hairlineWidth, minHeight: 56 },
  title: { fontSize: 18, fontWeight: "800" },
  sectionTitle: { fontSize: 13, fontWeight: "700", textTransform: "uppercase", letterSpacing: 0.6, marginLeft: 28, marginTop: 22, marginBottom: 8 },
  card: { marginHorizontal: 12, borderRadius: 18, overflow: "hidden" },
  hint: { fontSize: 12.5, lineHeight: 18, marginHorizontal: 28, marginTop: 8 },
  row: { flexDirection: "row", alignItems: "center", paddingLeft: 14 },
  rowIcon: { width: 30, height: 30, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  rowBody: { flex: 1, flexDirection: "row", alignItems: "center", marginLeft: 14, paddingVertical: 13, paddingRight: 14 },
  rowTitle: { fontSize: 16, fontWeight: "500" },
  choices: { flexDirection: "row", flexWrap: "wrap", gap: 8, padding: 14 },
  choice: { paddingHorizontal: 16, height: 40, borderRadius: 12, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
});
