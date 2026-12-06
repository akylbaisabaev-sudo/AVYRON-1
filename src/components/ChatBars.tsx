import React, { useEffect, useRef } from "react";
import { Animated, Platform, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "../theme/ThemeContext";
import { useLite } from "../context/SettingsContext";
import { IconButton } from "./IconButton";

/** Общая «стеклянная» подложка верхних панелей чата — такая же, как у шапки. */
const useBarStyle = () => {
  const { c } = useTheme();
  const lite = useLite();
  return [
    { backgroundColor: lite ? c.surface : c.glass, borderBottomColor: c.glassBorder },
    lite ? null : ({ backdropFilter: "blur(22px) saturate(160%)", WebkitBackdropFilter: "blur(22px) saturate(160%)" } as object),
  ];
};

// ───────────────────────────── поиск по чату ──────────────────────────────

interface SearchProps {
  query: string;
  onChange: (q: string) => void;
  /** сколько найдено и номер текущего (с 1) */
  count: number;
  index: number;
  onPrev: () => void;
  onNext: () => void;
  onClose: () => void;
  /** задан запрос или фильтр: тогда показываем «N из M» или «нет совпадений» */
  active?: boolean;
}

export const ChatSearchBar: React.FC<SearchProps> = ({ query, onChange, count, index, onPrev, onNext, onClose, active }) => {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const barStyle = useBarStyle();
  const ref = useRef<TextInput>(null);
  useEffect(() => {
    const t = setTimeout(() => ref.current?.focus(), 60);
    return () => clearTimeout(t);
  }, []);
  const hasText = query.trim().length > 0;
  const has = active ?? hasText;
  return (
    <View style={[styles.bar, { paddingTop: insets.top }, barStyle]}>
      <View style={styles.inner}>
        <IconButton name="arrow-back" size={22} onPress={onClose} color={c.accent} accessibilityLabel="Закрыть поиск" />
        <TextInput
          ref={ref}
          value={query}
          onChangeText={onChange}
          placeholder="Поиск по чату"
          placeholderTextColor={c.textMuted}
          returnKeyType="search"
          style={[styles.searchInput, { color: c.text }, Platform.OS === "web" && ({ outlineStyle: "none" } as object)]}
          onKeyPress={(e: any) => {
            const k = e.nativeEvent?.key;
            if (k === "Enter") {
              e.preventDefault?.();
              if (e.nativeEvent?.shiftKey) onNext();
              else onPrev();
            } else if (k === "Escape") onClose();
          }}
          onSubmitEditing={onPrev}
        />
        {has && (
          <Text style={{ color: count ? c.textSecondary : c.danger, fontSize: 13, fontVariant: ["tabular-nums"], marginRight: 2 }}>
            {count ? `${index} из ${count}` : "нет совпадений"}
          </Text>
        )}
        {hasText && <IconButton name="close-circle" size={18} onPress={() => onChange("")} color={c.textMuted} box={32} accessibilityLabel="Очистить" />}
        <IconButton name="chevron-up" size={22} onPress={onPrev} color={count ? c.text : c.textMuted} accessibilityLabel="Предыдущее (старее)" shortcut="enter" />
        <IconButton name="chevron-down" size={22} onPress={onNext} color={count ? c.text : c.textMuted} accessibilityLabel="Следующее (новее)" shortcut="shift+enter" />
      </View>
    </View>
  );
};

// ─────────────────────────── выбор сообщений ───────────────────────────────

interface SelectionProps {
  count: number;
  canCopy: boolean;
  onClose: () => void;
  onCopy: () => void;
  onForward: () => void;
  onDelete: () => void;
}

export const SelectionBar: React.FC<SelectionProps> = ({ count, canCopy, onClose, onCopy, onForward, onDelete }) => {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const barStyle = useBarStyle();
  return (
    <View style={[styles.bar, { paddingTop: insets.top }, barStyle]}>
      <View style={styles.inner}>
        <IconButton name="close" size={24} onPress={onClose} color={c.text} accessibilityLabel="Отменить выбор" />
        <Text style={{ flex: 1, color: c.text, fontSize: 17, fontWeight: "700", marginLeft: 4 }}>Выбрано: {count}</Text>
        {canCopy && <IconButton name="copy-outline" size={22} onPress={onCopy} color={c.textSecondary} accessibilityLabel="Копировать" />}
        <IconButton name="arrow-redo-outline" size={22} onPress={onForward} color={c.textSecondary} accessibilityLabel="Переслать" />
        <IconButton name="trash-outline" size={22} onPress={onDelete} color={c.danger} accessibilityLabel="Удалить" />
      </View>
    </View>
  );
};

// ─────────────────────── панель закреплённого сообщения ───────────────────

interface PinnedProps {
  /** закреплённые сообщения (старые первыми) */
  items: { id: string; text: string }[];
  /** какое показываем сейчас */
  index: number;
  onPress: () => void;
  /** null — открепить нельзя (нет прав) */
  onUnpin: (() => void) | null;
}

export const PinnedBar: React.FC<PinnedProps> = ({ items, index, onPress, onUnpin }) => {
  const { c } = useTheme();
  const lite = useLite();
  if (!items.length) return null;
  const cur = items[Math.min(index, items.length - 1)];
  const n = items.length;
  return (
    <View
      style={[
        styles.pinned,
        { backgroundColor: lite ? c.surface : c.glass, borderBottomColor: c.glassBorder },
        lite ? null : ({ backdropFilter: "blur(18px) saturate(150%)", WebkitBackdropFilter: "blur(18px) saturate(150%)" } as object),
      ]}
    >
      <Pressable onPress={onPress} style={({ hovered }: any) => [styles.pinnedMain, hovered && { backgroundColor: c.hover }]} accessibilityLabel="Перейти к закреплённому сообщению">
        {/* полоска-индикатор: сколько закрепов и какой из них сейчас */}
        <View style={styles.dots}>
          {items.slice(0, 4).map((_, i) => (
            <View key={i} style={[styles.dot, { backgroundColor: i === Math.min(index, 3) ? c.accent : c.textMuted, opacity: i === Math.min(index, 3) ? 1 : 0.4 }]} />
          ))}
        </View>
        <View style={{ flex: 1, marginLeft: 10 }}>
          <Text style={{ color: c.accent, fontSize: 12.5, fontWeight: "700" }}>{n > 1 ? `Закреплённое сообщение · ${Math.min(index, n - 1) + 1} из ${n}` : "Закреплённое сообщение"}</Text>
          <Text style={{ color: c.textSecondary, fontSize: 13.5 }} numberOfLines={1}>
            {cur.text}
          </Text>
        </View>
      </Pressable>
      {onUnpin && <IconButton name="close" size={18} onPress={onUnpin} color={c.textSecondary} box={36} accessibilityLabel="Открепить сообщение" />}
      {!onUnpin && <Ionicons name="pin" size={16} color={c.textMuted} style={{ marginRight: 14 }} />}
    </View>
  );
};

const styles = StyleSheet.create({
  dropWrap: { alignItems: "center", justifyContent: "center", padding: 24 },
  dropBox: { alignItems: "center", justifyContent: "center", paddingVertical: 34, paddingHorizontal: 30, borderRadius: 24, borderWidth: 2.5, borderStyle: "dashed", maxWidth: 360 },
  bar: { borderBottomWidth: StyleSheet.hairlineWidth, zIndex: 3 },
  inner: { height: 60, flexDirection: "row", alignItems: "center", paddingHorizontal: 4 },
  searchInput: { flex: 1, fontSize: 16, height: 44, paddingHorizontal: 6 },
  pinned: { flexDirection: "row", alignItems: "center", borderBottomWidth: StyleSheet.hairlineWidth, zIndex: 1 },
  pinnedMain: { flex: 1, flexDirection: "row", alignItems: "center", paddingLeft: 14, paddingVertical: 7, minHeight: 46 },
  dots: { width: 3, height: 32, justifyContent: "space-between" },
  dot: { flex: 1, borderRadius: 2, marginVertical: 1 },
});

// ─────────────────────── перетаскивание файлов на чат ─────────────────────

/** Подсветка чата, пока над ним держат файл. Не ловит события мыши, чтобы не мешать перетаскиванию. */
export const DropOverlay: React.FC = () => {
  const { c } = useTheme();
  const a = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.spring(a, { toValue: 1, useNativeDriver: Platform.OS !== "web", damping: 16, stiffness: 240 }).start();
  }, [a]);
  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.dropWrap, { backgroundColor: c.overlay, opacity: a, zIndex: 60 }]}>
      <Animated.View
        style={[
          styles.dropBox,
          { borderColor: c.accent, backgroundColor: c.surface, transform: [{ scale: a.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] }) }] },
        ]}
      >
        <Ionicons name="cloud-upload-outline" size={46} color={c.accent} />
        <Text style={{ color: c.text, fontSize: 18, fontWeight: "700", marginTop: 10, textAlign: "center" }}>Отпустите файл для отправки</Text>
        <Text style={{ color: c.textSecondary, fontSize: 13.5, marginTop: 4, textAlign: "center" }}>Фото, видео и документы до 50 МБ</Text>
      </Animated.View>
    </Animated.View>
  );
};
