import React, { useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { GameKind } from "../types";
import { useTheme } from "../theme/ThemeContext";
import { BottomSheet } from "./BottomSheet";
import { PressableScale } from "./PressableScale";
import { GameIcon } from "./GameIcon";
import { useTourney } from "./TournamentPanel";
import { TOURNEY_KINDS } from "../lib/avix";
import { GAMES, GameMeta, SOON_GAMES } from "../lib/games";
import { FONT_DISPLAY } from "../lib/anim";
import { hapticTap } from "../lib/haptics";

interface Props {
  visible: boolean;
  onClose: () => void;
  onPick: (kind: GameKind) => void;
  /** это групповой чат: мафия есть только в нём */
  group?: boolean;
  /** открыть «Рейтинг и достижения» */
  onOpenStats?: () => void;
}

type Filter = "all" | "duo" | "party";
const FILTERS: { key: Filter; label: string }[] = [
  { key: "all", label: "Все" },
  { key: "duo", label: "Вдвоём" },
  { key: "party", label: "Компанией" },
];

const gamesWord = (n: number) => (n === 1 ? "игра" : n >= 2 && n <= 4 ? "игры" : "игр");

/** Выбор игры для чата: большая карточка, фильтр «вдвоём / компанией», плитки игр и то, что скоро появится. */
export const GamePickerSheet: React.FC<Props> = ({ visible, onClose, onPick, group = true, onOpenStats }) => {
  const { c } = useTheme();
  const [filter, setFilter] = useState<Filter>("all");
  const tourney = useTourney(visible && !!onOpenStats);
  const ready = GAMES.filter((g) => g.ready && (group || !g.groupOnly));
  const isDuo = (g: GameMeta) => g.who === "2 игрока";
  const list = ready.filter((g) => filter === "all" || (filter === "duo" ? isDuo(g) : !isDuo(g)));
  const rows: GameMeta[][] = [];
  for (let i = 0; i < list.length; i += 2) rows.push(list.slice(i, i + 2));
  const hero = ready.find((g) => g.kind === "quiz");
  const pick = (kind: GameKind) => {
    hapticTap();
    onPick(kind);
  };

  return (
    <BottomSheet visible={visible} onClose={onClose} heightRatio={0.92}>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        <View style={styles.titleRow}>
          <Text maxFontSizeMultiplier={1.2} style={[styles.title, { color: c.text, fontFamily: FONT_DISPLAY }]}>
            Играть
          </Text>
          {!!onOpenStats && (
            <PressableScale
              scaleTo={0.96}
              onPress={() => {
                hapticTap();
                onOpenStats();
              }}
              accessibilityRole="button"
              accessibilityLabel="Рейтинг и достижения"
              style={[styles.statsBtn, { backgroundColor: c.accentSoft }]}
            >
              <Ionicons name="trophy-outline" size={18} color={c.accent} />
              <Text maxFontSizeMultiplier={1.2} style={{ color: c.accent, fontWeight: "700", fontSize: 14, marginLeft: 6 }}>
                Рейтинг
              </Text>
            </PressableScale>
          )}
        </View>
        <Text style={{ color: c.textSecondary, fontSize: 14.5, lineHeight: 20, marginTop: 4 }}>Выберите игру и позовите собеседников прямо в чате</Text>


        {!!onOpenStats && !!tourney.info && (() => {
          const t = tourney.info;
          const live = t.active && !!t.status;
          const my = t.my;
          const title = !live
            ? "Скоро новое соревнование"
            : t.status === "signup"
              ? `Идёт запись на соревнование: ещё ${tourney.left(t.signup_ends_at)}`
              : t.status === "repick"
                ? my?.orphan
                  ? "Выберите другую игру: ваша отменена"
                  : `Повторный выбор игры: ещё ${tourney.left(t.repick_ends_at)}`
                : my?.match
                  ? "Ваш матч в соревновании готов"
                  : "Идёт турнир соревнования";
          const sub = !live
            ? "Турнир на вылет, призы: Premium, Pro и Avix"
            : t.status === "signup"
              ? my
                ? "Вы записаны, игру можно сменить"
                : "Выберите игру и участвуйте"
              : t.status === "repick"
                ? "Выберите из игр, которые состоятся"
                : my?.match
                  ? `Соперник: ${my.match.opponent.display_name}. Играть`
                  : "Сетка и призы";
          const hot = live && (my?.orphan || !!my?.match);
          return (
            <PressableScale
              scaleTo={0.98}
              onPress={() => {
                hapticTap();
                onOpenStats();
              }}
              accessibilityRole="button"
              accessibilityLabel={title}
              containerStyle={{ marginTop: 16 }}
              style={styles.season}
            >
              <LinearGradient colors={!live ? ["#475569", "#6D28D9"] : hot ? ["#16A34A", "#0D9488"] : TOURNEY_KINDS[t.kind || "biweek"].colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
              <Ionicons name="trophy" size={26} color="#fff" />
              <View style={{ flex: 1, marginLeft: 12 }}>
                <Text maxFontSizeMultiplier={1.2} style={{ color: "#fff", fontWeight: "800", fontSize: 15 }}>
                  {title}
                </Text>
                <Text maxFontSizeMultiplier={1.2} numberOfLines={1} style={{ color: "rgba(255,255,255,0.92)", fontSize: 12.5, marginTop: 2 }}>
                  {sub}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={20} color="#fff" />
            </PressableScale>
          );
        })()}

        <View style={styles.chips}>
          {FILTERS.map((f) => {
            const on = filter === f.key;
            return (
              <PressableScale
                key={f.key}
                scaleTo={0.96}
                onPress={() => setFilter(f.key)}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                accessibilityLabel={f.label}
                style={[styles.chip, { borderColor: on ? "transparent" : c.border, backgroundColor: on ? "transparent" : c.surfaceAlt }]}
              >
                {on && <LinearGradient colors={["#693BFA", "#398BFF"]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />}
                <Text style={{ color: on ? "#fff" : c.textSecondary, fontSize: 14, fontWeight: "600" }}>{f.label}</Text>
              </PressableScale>
            );
          })}
        </View>

        {!!hero && filter !== "duo" && (
          <PressableScale scaleTo={0.98} onPress={() => pick(hero.kind)} accessibilityLabel="Создать викторину" containerStyle={{ marginTop: 18 }} style={styles.hero}>
            <LinearGradient colors={["#5B2FE8", "#3B5FEA", "#2F78E0"]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
            <Ionicons name="bulb-outline" size={140} color="rgba(255,255,255,0.17)" style={styles.heroIcon} />
            <View style={styles.heroTag}>
              <Text style={{ color: "#fff", fontSize: 11.5, fontWeight: "700", letterSpacing: 0.6 }}>ДО 6 ИГРОКОВ</Text>
            </View>
            <Text maxFontSizeMultiplier={1.2} style={{ color: "#fff", fontFamily: FONT_DISPLAY, fontSize: 24, lineHeight: 30, marginTop: 8 }}>
              Викторина
            </Text>
            <Text style={{ color: "rgba(255,255,255,0.92)", fontSize: 14, lineHeight: 20, marginTop: 6, maxWidth: 230 }}>10 вопросов. Чем быстрее ответ, тем больше очков.</Text>
            <View style={styles.heroBtn}>
              <Ionicons name="play" size={17} color="#1A1250" />
              <Text style={{ color: "#1A1250", fontSize: 15, fontWeight: "700" }}>Создать игру</Text>
            </View>
          </PressableScale>
        )}

        <View style={styles.sectionHead}>
          <Text maxFontSizeMultiplier={1.2} style={{ color: c.text, fontFamily: FONT_DISPLAY, fontSize: 16 }}>
            Все игры
          </Text>
          <Text style={{ color: c.textSecondary, fontSize: 13 }}>
            {list.length} {gamesWord(list.length)}
          </Text>
        </View>

        <View style={{ gap: 12 }}>
          {rows.map((row, ri) => (
            <View key={ri} style={{ flexDirection: "row", gap: 12 }}>
              {row.map((g) => (
                <PressableScale
                  key={g.kind}
                  scaleTo={0.97}
                  onPress={() => pick(g.kind)}
                  accessibilityLabel={`${g.title}, ${g.who}`}
                  containerStyle={{ flex: 1 }}
                  style={[styles.card, { backgroundColor: c.surfaceAlt, borderColor: c.border }]}
                >
                  <LinearGradient colors={[g.color, g.color2]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.tile}>
                    <GameIcon meta={g} />
                  </LinearGradient>
                  <Text maxFontSizeMultiplier={1.2} style={{ color: c.text, fontSize: 15.5, fontWeight: "700", marginTop: 10 }}>
                    {g.title}
                  </Text>
                  <Text maxFontSizeMultiplier={1.2} style={{ color: c.textSecondary, fontSize: 12.5, lineHeight: 17, marginTop: 4, flex: 1 }}>
                    {g.blurb}
                  </Text>
                  <View style={[styles.who, { backgroundColor: c.accentSoft }]}>
                    <Text style={{ color: c.accent, fontSize: 11.5, fontWeight: "700" }}>{g.who}</Text>
                  </View>
                </PressableScale>
              ))}
              {row.length === 1 && <View style={{ flex: 1 }} />}
            </View>
          ))}
        </View>

        {SOON_GAMES.length > 0 && (
          <>
        <View style={[styles.sectionHead, { marginTop: 28 }]}>
          <Text maxFontSizeMultiplier={1.2} style={{ color: c.text, fontFamily: FONT_DISPLAY, fontSize: 16 }}>
            Скоро в AVYRON
          </Text>
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.soonScroll} contentContainerStyle={{ paddingHorizontal: 20, gap: 10 }}>
          {SOON_GAMES.map((s) => (
            <View key={s.title} style={[styles.soon, { borderColor: c.border, backgroundColor: c.surface }]} accessible accessibilityLabel={`${s.title}, скоро`}>
              <Text style={{ color: c.text, fontSize: 15, fontWeight: "600" }}>{s.title}</Text>
              <Text style={{ color: c.textSecondary, fontSize: 12.5, lineHeight: 17, marginTop: 4 }}>{s.text}</Text>
            </View>
          ))}
        </ScrollView>
          </>
        )}
      </ScrollView>
    </BottomSheet>
  );
};

const styles = StyleSheet.create({
  content: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 26 },
  titleRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  statsBtn: { height: 40, paddingHorizontal: 14, borderRadius: 20, flexDirection: "row", alignItems: "center", justifyContent: "center" },
  title: { fontSize: 28, lineHeight: 34 },
  season: { flexDirection: "row", alignItems: "center", padding: 14, borderRadius: 20, overflow: "hidden" },
  chips: { flexDirection: "row", gap: 8, marginTop: 18 },
  chip: { height: 44, paddingHorizontal: 18, borderRadius: 22, borderWidth: 1, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  hero: { borderRadius: 26, padding: 20, overflow: "hidden" },
  heroIcon: { position: "absolute", right: -16, top: -6 },
  heroTag: { alignSelf: "flex-start", paddingHorizontal: 10, paddingVertical: 5, borderRadius: 10, backgroundColor: "rgba(255,255,255,0.18)" },
  heroBtn: { alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 8, height: 48, paddingHorizontal: 20, borderRadius: 24, backgroundColor: "#fff", marginTop: 16 },
  sectionHead: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", marginTop: 26, marginBottom: 12, paddingHorizontal: 2 },
  card: { flex: 1, padding: 14, borderRadius: 22, borderWidth: 1 },
  tile: { width: 50, height: 50, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  who: { alignSelf: "flex-start", paddingHorizontal: 9, paddingVertical: 4, borderRadius: 9, marginTop: 10 },
  soonScroll: { marginHorizontal: -20 },
  soon: { width: 150, padding: 14, borderRadius: 20, borderWidth: 1, borderStyle: "dashed" },
});
