import React, { useMemo, useState } from "react";
import { FlatList, Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "../theme/ThemeContext";
import { useLite } from "../context/SettingsContext";
import { Avatar } from "./Avatar";
import { BottomSheet } from "./BottomSheet";
import { PressableScale } from "./PressableScale";

export type SearchKindFilter = "all" | "link" | "photo" | "video" | "file" | "voice";

export interface SearchHit {
  id: string;
  author: string;
  /** «Сегодня, 12:30» */
  when: string;
  text: string;
  icon?: React.ComponentProps<typeof Ionicons>["name"];
}

export interface SearchPerson {
  id: string;
  name: string;
  avatar?: string | null;
}

interface Props {
  query: string;
  kind: SearchKindFilter;
  onKind: (k: SearchKindFilter) => void;
  people: SearchPerson[];
  from: string | null;
  onFrom: (id: string | null) => void;
  /** YYYY-MM-DD или null */
  date: string | null;
  onDate: (d: string | null) => void;
  hits: SearchHit[];
  /** номер выбранного совпадения в списке (0 — самое новое) или -1 */
  currentId: string | null;
  onPick: (id: string) => void;
  /** фильтры или запрос заданы */
  active: boolean;
  /** искали только среди загруженных сообщений */
  partial: boolean;
  /** открыть окно выбора участника (окно рисует сам экран чата: оно должно закрывать весь чат, а не панель) */
  onOpenPeople: () => void;
}

const KINDS: { key: SearchKindFilter; label: string; icon: React.ComponentProps<typeof Ionicons>["name"] }[] = [
  { key: "all", label: "Всё", icon: "chatbubble-ellipses-outline" },
  { key: "link", label: "Ссылки", icon: "link-outline" },
  { key: "photo", label: "Фото", icon: "image-outline" },
  { key: "video", label: "Видео", icon: "videocam-outline" },
  { key: "file", label: "Файлы", icon: "document-outline" },
  { key: "voice", label: "Голосовые", icon: "mic-outline" },
];

const MONTHS = ["янв.", "февр.", "мар.", "апр.", "мая", "июн.", "июл.", "авг.", "сент.", "окт.", "нояб.", "дек."];
const dateLabel = (d: string) => {
  const [y, m, day] = d.split("-").map(Number);
  return `${day} ${MONTHS[(m || 1) - 1]} ${y}`;
};

/** Подсвечивает найденное слово в строке результата. */
const Snippet: React.FC<{ text: string; needle: string; color: string; mark: string }> = ({ text, needle, color, mark }) => {
  const n = needle.trim().toLowerCase();
  if (!n) return <Text style={{ color, fontSize: 14 }} numberOfLines={2}>{text}</Text>;
  // показываем кусок вокруг совпадения, чтобы оно не уезжало за край строки
  const i = text.toLowerCase().indexOf(n);
  let from = 0;
  if (i > 40) from = i - 30;
  const shown = (from > 0 ? "…" : "") + text.slice(from);
  const j = shown.toLowerCase().indexOf(n);
  if (j < 0) return <Text style={{ color, fontSize: 14 }} numberOfLines={2}>{shown}</Text>;
  return (
    <Text style={{ color, fontSize: 14 }} numberOfLines={2}>
      {shown.slice(0, j)}
      <Text style={{ backgroundColor: mark, borderRadius: 3 }}>{shown.slice(j, j + n.length)}</Text>
      {shown.slice(j + n.length)}
    </Text>
  );
};

/**
 * Панель под строкой поиска: фильтры (ссылки, фото, видео, файлы, голосовые, участник, дата)
 * и список найденного. Выбор результата прокручивает чат к сообщению и подсвечивает его.
 */
export const ChatSearchPanel: React.FC<Props> = ({ query, kind, onKind, people, from, onFrom, date, onDate, hits, currentId, onPick, active, partial, onOpenPeople }) => {
  const { c } = useTheme();
  const lite = useLite();
  const [listOpen, setListOpen] = useState(true);
  const { width } = useWindowDimensions();
  const fromPerson = people.find((p) => p.id === from);
  const web = Platform.OS === "web";

  const chip = (selected: boolean) => [
    styles.chip,
    { backgroundColor: selected ? c.accent : c.surfaceAlt, borderColor: selected ? c.accent : c.glassBorder },
  ];

  const body = useMemo(() => {
    if (!active) {
      return (
        <View style={styles.hint}>
          <Ionicons name="search" size={26} color={c.textMuted} />
          <Text style={{ color: c.textSecondary, fontSize: 13.5, textAlign: "center", marginTop: 6, lineHeight: 19 }}>
            {`Введите слово или выберите фильтр: ссылки, фото, видео, файлы, участник${web ? ", дата" : ""}`}
          </Text>
        </View>
      );
    }
    if (!hits.length) {
      return (
        <View style={styles.hint}>
          <Ionicons name="alert-circle-outline" size={26} color={c.textMuted} />
          <Text style={{ color: c.text, fontSize: 14.5, fontWeight: "600", marginTop: 6 }}>Ничего не найдено</Text>
          <Text style={{ color: c.textSecondary, fontSize: 13, textAlign: "center", marginTop: 3, lineHeight: 18 }}>
            Попробуйте другое слово или уберите фильтры{partial ? ". Поиск идёт по загруженным сообщениям (последние 120)" : ""}
          </Text>
        </View>
      );
    }
    return null;
  }, [active, hits.length, partial, c]);

  return (
    <View style={[styles.wrap, { backgroundColor: lite ? c.surface : c.glass, borderBottomColor: c.glassBorder }]}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips} keyboardShouldPersistTaps="always">
        {KINDS.map((k) => {
          const sel = kind === k.key;
          return (
            <PressableScale key={k.key} onPress={() => onKind(sel && k.key !== "all" ? "all" : k.key)} scaleTo={0.94} style={chip(sel)} accessibilityLabel={`Искать: ${k.label}`} accessibilityState={{ selected: sel }}>
              <Ionicons name={k.icon} size={14} color={sel ? "#fff" : c.textSecondary} />
              <Text style={{ color: sel ? "#fff" : c.textSecondary, fontSize: 13, fontWeight: "600" }}>{k.label}</Text>
            </PressableScale>
          );
        })}
        <View style={[styles.sep, { backgroundColor: c.border }]} />
        {people.length > 1 && (
          <PressableScale onPress={() => (from ? onFrom(null) : onOpenPeople())} scaleTo={0.94} style={chip(!!from)} accessibilityLabel={from ? "Сбросить фильтр по участнику" : "Выбрать участника"}>
            <Ionicons name={from ? "close" : "person-outline"} size={14} color={from ? "#fff" : c.textSecondary} />
            <Text style={{ color: from ? "#fff" : c.textSecondary, fontSize: 13, fontWeight: "600" }} numberOfLines={1}>
              {fromPerson ? fromPerson.name : "Участник"}
            </Text>
          </PressableScale>
        )}
        {web && (
          <View style={chip(!!date)}>
            <Ionicons name="calendar-outline" size={14} color={date ? "#fff" : c.textSecondary} />
            <Text style={{ color: date ? "#fff" : c.textSecondary, fontSize: 13, fontWeight: "600" }}>{date ? dateLabel(date) : "Дата"}</Text>
            {/* настоящее поле даты лежит поверх подписи и прозрачно: нажатие открывает календарь браузера */}
            {React.createElement("input", {
              type: "date",
              value: date || "",
              "aria-label": "Сообщения за дату",
              onChange: (e: any) => onDate(e.target.value || null),
              onClick: (e: any) => {
                try {
                  e.currentTarget.showPicker?.();
                } catch {}
              },
              style: { position: "absolute", left: 0, top: 0, width: "100%", height: "100%", opacity: 0, cursor: "pointer", border: 0 },
            })}
            {!!date && (
              <Pressable onPress={() => onDate(null)} hitSlop={8} accessibilityLabel="Сбросить дату" style={{ zIndex: 2 }}>
                <Ionicons name="close" size={14} color="#fff" />
              </Pressable>
            )}
          </View>
        )}
      </ScrollView>

      {active && hits.length > 0 && (
        <Pressable onPress={() => setListOpen((v) => !v)} style={styles.listHead} accessibilityLabel={listOpen ? "Свернуть результаты" : "Показать результаты"}>
          <Text style={{ color: c.textSecondary, fontSize: 12.5, fontWeight: "700", flex: 1 }}>
            Найдено: {hits.length}
            {partial ? " (среди загруженных сообщений)" : ""}
          </Text>
          <Ionicons name={listOpen ? "chevron-up" : "chevron-down"} size={16} color={c.textSecondary} />
        </Pressable>
      )}

      {body}
      {active && hits.length > 0 && listOpen && (
        <FlatList
          data={hits}
          keyExtractor={(h) => h.id}
          style={styles.list}
          keyboardShouldPersistTaps="always"
          initialNumToRender={8}
          renderItem={({ item }) => {
            const cur = item.id === currentId;
            return (
              <Pressable
                onPress={() => {
                  onPick(item.id);
                  // на узком экране список закрывает чат, поэтому после выбора убираем его, чтобы было видно сообщение
                  if (width < 700) setListOpen(false);
                }}
                accessibilityLabel={`Перейти к сообщению: ${item.author}, ${item.when}`}
                style={({ hovered }: any) => [styles.hit, { backgroundColor: cur ? c.accentSoft : hovered ? c.hover : "transparent" }]}
              >
                <View style={{ flex: 1, minWidth: 0 }}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                    <Text style={{ color: c.accent, fontSize: 12.5, fontWeight: "700", flexShrink: 1 }} numberOfLines={1}>
                      {item.author}
                    </Text>
                    <Text style={{ color: c.textMuted, fontSize: 11.5 }}>{item.when}</Text>
                  </View>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 1 }}>
                    {!!item.icon && <Ionicons name={item.icon} size={14} color={c.textSecondary} />}
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Snippet text={item.text} needle={query} color={c.text} mark={c.accentSoft} />
                    </View>
                  </View>
                </View>
              </Pressable>
            );
          }}
        />
      )}

    </View>
  );
};

const styles = StyleSheet.create({
  wrap: { borderBottomWidth: StyleSheet.hairlineWidth, zIndex: 3 },
  chips: { paddingHorizontal: 10, paddingVertical: 8, gap: 8, alignItems: "center" },
  chip: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 11, height: 32, borderRadius: 16, borderWidth: 1, position: "relative", maxWidth: 190 },
  sep: { width: 1, height: 20, marginHorizontal: 2 },
  hint: { alignItems: "center", paddingHorizontal: 28, paddingVertical: 16 },
  listHead: { flexDirection: "row", alignItems: "center", paddingHorizontal: 14, height: 30 },
  list: { maxHeight: 250 },
  hit: { paddingHorizontal: 14, paddingVertical: 8 },
  sheetTitle: { fontSize: 18, fontWeight: "700", paddingHorizontal: 20, paddingTop: 18, paddingBottom: 8 },
  person: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 20, paddingVertical: 9 },
});

/** Окно «Сообщения от…»: выбор участника для фильтра поиска. */
export const SearchPeopleSheet: React.FC<{
  visible: boolean;
  onClose: () => void;
  people: SearchPerson[];
  from: string | null;
  onFrom: (id: string | null) => void;
}> = ({ visible, onClose, people, from, onFrom }) => {
  const { c } = useTheme();
  return (
    <BottomSheet visible={visible} onClose={onClose} heightRatio={0.55} compact>
      <Text style={[styles.sheetTitle, { color: c.text }]}>Сообщения от</Text>
      <ScrollView contentContainerStyle={{ paddingBottom: 16 }}>
        {people.map((p) => (
          <PressableScale
            key={p.id}
            onPress={() => {
              onFrom(p.id);
              onClose();
            }}
            scaleTo={0.985}
            hoverStyle={{ backgroundColor: c.hover }}
            style={styles.person}
            accessibilityLabel={p.name}
          >
            <Avatar url={p.avatar} name={p.name} size={40} />
            <Text style={{ color: c.text, fontSize: 16, fontWeight: "600", flex: 1 }} numberOfLines={1}>
              {p.name}
            </Text>
            {from === p.id && <Ionicons name="checkmark" size={20} color={c.accent} />}
          </PressableScale>
        ))}
      </ScrollView>
    </BottomSheet>
  );
};
