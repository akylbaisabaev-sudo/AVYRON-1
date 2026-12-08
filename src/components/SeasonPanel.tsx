import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { PrizeStep, SeasonInfo, SeasonKind, SeasonPrizeNote } from "../types";
import { useTheme } from "../theme/ThemeContext";
import { useAuth } from "../context/AuthContext";
import { Avatar } from "./Avatar";
import * as api from "../lib/api";
import { AVIX, avixText, leftText, planLines, prizeText, SEASON_KINDS } from "../lib/avix";
import { FONT_DISPLAY } from "../lib/anim";

/** Данные текущего сезона. Время до конца считаем по часам сервера, чтобы неверные часы телефона ничего не сломали. */
export const useSeason = (active: boolean) => {
  const [info, setInfo] = useState<SeasonInfo | null>(null);
  const [loading, setLoading] = useState(false);
  const fetchedAt = useRef(0);
  const [, setTick] = useState(0);

  useEffect(() => {
    if (!active) return;
    let alive = true;
    setLoading(true);
    api
      .seasonCurrent()
      .then((r) => {
        if (!alive) return;
        fetchedAt.current = Date.now();
        setInfo(r);
      })
      .catch(() => null)
      .finally(() => alive && setLoading(false));
    const t = setInterval(() => setTick((x) => x + 1), 30000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [active]);

  const left = info?.active && info.ends_at ? leftText(info.ends_at, info.now, Date.now() - fetchedAt.current) : "";
  return { info, loading, left };
};

const medalColor = (place: number) => (place === 1 ? "#F59E0B" : place === 2 ? "#94A3B8" : place === 3 ? "#C2410C" : null);
const placeWord = (n: number) => `${n} место`;

/** Список призов по местам: «1 место: Premium на 30 дн + 1 000 Avix». Одинаковые подряд идущие места сливаются в одну строку. */
export const PrizeList: React.FC<{ plan: PrizeStep[] | null | undefined }> = ({ plan }) => {
  const { c } = useTheme();
  return (
    <View style={{ gap: 8 }}>
      {planLines(plan).map((l) => {
        const medal = medalColor(l.first);
        return (
          <View key={l.label} style={[styles.prizeRow, { backgroundColor: c.surfaceAlt }]}>
            <View style={[styles.medalPill, { backgroundColor: medal || c.surface, minWidth: 34 }]}>
              <Text allowFontScaling={false} style={{ color: medal ? "#fff" : c.textSecondary, fontWeight: "800", fontSize: 13.5 }}>
                {l.label}
              </Text>
            </View>
            <Text maxFontSizeMultiplier={1.2} style={{ color: c.text, fontWeight: "700", fontSize: 14.5, flex: 1, marginLeft: 12 }}>
              {l.text}
            </Text>
          </View>
        );
      })}
    </View>
  );
};

interface Props {
  active: boolean;
}

/** Вкладка «Сезон»: сколько осталось, мои очки и место, призы, таблица, итоги прошлого сезона. */
export const SeasonPanel: React.FC<Props> = ({ active }) => {
  const { c } = useTheme();
  const { user, refreshProfile } = useAuth();
  const { info, loading, left } = useSeason(active);
  const [balance, setBalance] = useState<number | null>(null);
  const [won, setWon] = useState<SeasonPrizeNote[]>([]);

  useEffect(() => {
    if (!active) return;
    let alive = true;
    api.avixBalance().then((b) => alive && setBalance(b));
    api.seasonPrizesUnseen().then((list) => {
      if (!alive || list.length === 0) return;
      setWon(list);
      api.seasonPrizesSeen();
      // Premium или Avix уже начислены сервером: подтягиваем свежий профиль
      refreshProfile().catch(() => null);
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  if (loading && !info) return <ActivityIndicator color={c.accent} style={{ marginTop: 28 }} />;
  if (!info) {
    return (
      <Text style={{ color: c.textSecondary, fontSize: 14.5, lineHeight: 21, marginTop: 22 }}>
        Сезон пока недоступен. Проверьте интернет и откройте раздел ещё раз.
      </Text>
    );
  }

  const my = info.my;
  const kind: SeasonKind = info.kind || "biweek";
  const meta = SEASON_KINDS[kind];
  const rules = info.rules;
  const lastKind = info.last_kind ? SEASON_KINDS[info.last_kind] : null;

  let progress = 0;
  if (info.active && info.starts_at && info.ends_at) {
    const total = new Date(info.ends_at).getTime() - new Date(info.starts_at).getTime();
    const gone = Math.max(0, Math.min(total, new Date(info.now).getTime() - new Date(info.starts_at).getTime()));
    progress = total > 0 ? gone / total : 0;
  }

  return (
    <>
      {won.map((w) => (
        <View key={w.season_id} style={[styles.congrats, { backgroundColor: c.accentSoft, borderColor: c.accent }]}>
          <Ionicons name="trophy" size={26} color="#F59E0B" />
          <View style={{ flex: 1, marginLeft: 12 }}>
            <Text maxFontSizeMultiplier={1.2} style={{ color: c.text, fontWeight: "800", fontSize: 15.5 }}>
              Соревнование №{w.season_id}: {placeWord(w.place)}!
            </Text>
            <Text maxFontSizeMultiplier={1.2} style={{ color: c.textSecondary, fontSize: 13.5, marginTop: 2 }}>
              Ваш приз: {prizeText(w)}. Он уже на вашем аккаунте.
            </Text>
          </View>
        </View>
      ))}

      {info.active ? (
        <View style={styles.hero}>
          <LinearGradient
            colors={kind === "month" ? ["#FBBF24", "#F97316", "#DB2777"] : ["#F59E0B", "#EC4899", "#7C3AED"]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={StyleSheet.absoluteFill}
          />
          <Ionicons name="trophy" size={130} color="rgba(255,255,255,0.18)" style={{ position: "absolute", right: -8, top: -6 }} />
          <Text style={{ color: "rgba(255,255,255,0.88)", fontSize: 12, fontWeight: "800", letterSpacing: 0.6 }}>
            {kind === "month" ? "МЕСЯЧНОЕ" : "ДВУХНЕДЕЛЬНОЕ"} СОРЕВНОВАНИЕ №{info.id} · ВЕСЬ МИР
          </Text>
          <Text maxFontSizeMultiplier={1.2} style={{ color: "#fff", fontFamily: FONT_DISPLAY, fontSize: 30, lineHeight: 38, marginTop: 4 }}>
            Осталось {left}
          </Text>
          <View style={styles.track}>
            <View style={[styles.trackFill, { width: `${Math.round(progress * 100)}%` }]} />
          </View>
          <View style={styles.statsRow}>
            <View style={styles.stat}>
              <Text maxFontSizeMultiplier={1.2} style={styles.statNum}>
                {my.points}
              </Text>
              <Text style={styles.statLabel}>очков</Text>
            </View>
            <View style={styles.stat}>
              <Text maxFontSizeMultiplier={1.2} style={styles.statNum}>
                {my.place ? `#${my.place}` : "—"}
              </Text>
              <Text style={styles.statLabel}>место</Text>
            </View>
            <View style={styles.stat}>
              <Text maxFontSizeMultiplier={1.2} style={styles.statNum}>
                {my.games}
              </Text>
              <Text style={styles.statLabel}>партий</Text>
            </View>
          </View>
        </View>
      ) : (
        <View style={styles.hero}>
          <LinearGradient colors={["#475569", "#6D28D9"]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
          <Ionicons name="trophy" size={130} color="rgba(255,255,255,0.14)" style={{ position: "absolute", right: -8, top: -6 }} />
          <Text style={{ color: "rgba(255,255,255,0.88)", fontSize: 12, fontWeight: "800", letterSpacing: 0.6 }}>СОРЕВНОВАНИЯ AVYRON · ВЕСЬ МИР</Text>
          <Text maxFontSizeMultiplier={1.2} style={{ color: "#fff", fontFamily: FONT_DISPLAY, fontSize: 28, lineHeight: 36, marginTop: 4 }}>
            Скоро новое
          </Text>
          <Text maxFontSizeMultiplier={1.2} style={{ color: "rgba(255,255,255,0.92)", fontSize: 14, lineHeight: 20, marginTop: 6 }}>
            Команда AVYRON объявит следующее: двухнедельное или месячное. Тренируйтесь и копите рейтинг, а призы смотрите ниже.
          </Text>
        </View>
      )}

      {info.active && !my.eligible && rules && (
        <View style={[styles.note, { backgroundColor: c.surfaceAlt }]}>
          <Ionicons name="flag-outline" size={20} color={c.accent} />
          <Text maxFontSizeMultiplier={1.2} style={{ color: c.textSecondary, fontSize: 13.5, lineHeight: 19, marginLeft: 10, flex: 1 }}>
            Чтобы претендовать на приз, сыграйте не меньше {rules.min_games} партий минимум с {rules.min_opps} разными соперниками. Сейчас: {Math.min(my.games, rules.min_games)} из {rules.min_games} партий, {Math.min(my.opponents, rules.min_opps)} из {rules.min_opps} соперников.
          </Text>
        </View>
      )}

      {info.active ? (
        <>
          <Text style={[styles.section, { color: c.text, fontFamily: FONT_DISPLAY }]}>Призы</Text>
          <PrizeList plan={info.plan} />
        </>
      ) : (
        (["biweek", "month"] as SeasonKind[]).map((k) => (
          <View key={k}>
            <Text style={[styles.section, { color: c.text, fontFamily: FONT_DISPLAY }]}>
              {SEASON_KINDS[k].title}
              <Text style={{ color: c.textMuted, fontSize: 13.5, fontFamily: undefined, fontWeight: "600" }}> · {SEASON_KINDS[k].days} дней</Text>
            </Text>
            <PrizeList plan={info.plans[k]} />
          </View>
        ))
      )}

      <View style={[styles.note, { backgroundColor: c.surfaceAlt, marginTop: 12 }]}>
        <Ionicons name="diamond" size={20} color="#14B8A6" />
        <View style={{ marginLeft: 10, flex: 1 }}>
          <Text maxFontSizeMultiplier={1.2} style={{ color: c.text, fontSize: 14.5 }}>
            Ваш баланс: <Text style={{ fontWeight: "800" }}>{balance == null ? "—" : avixText(balance)}</Text>
          </Text>
          <Text maxFontSizeMultiplier={1.2} style={{ color: c.textMuted, fontSize: 12.5, marginTop: 2 }}>
            Обменять на Pro можно в разделе Premium
          </Text>
        </View>
      </View>

      {info.active && <Text style={[styles.section, { color: c.text, fontFamily: FONT_DISPLAY }]}>Таблица</Text>}
      {info.active && info.top.length === 0 ? (
        <Text style={{ color: c.textSecondary, fontSize: 14.5, lineHeight: 21 }}>Соревнование только началось. Сыграйте партию в шахматы, морской бой, крестики-нолики или бильярд, и вы первым попадёте в таблицу.</Text>
      ) : info.active ? (
        <View style={{ gap: 8 }}>
          {info.top.map((r) => {
            const me = r.user_id === user?.id;
            const medal = medalColor(r.place);
            return (
              <View key={r.user_id} style={[styles.leader, { backgroundColor: me ? c.accentSoft : c.surfaceAlt, borderColor: me ? c.accent : "transparent" }]}>
                <View style={[styles.place, { backgroundColor: medal || "transparent" }]}>
                  <Text allowFontScaling={false} style={{ color: medal ? "#fff" : c.textMuted, fontWeight: "800", fontSize: 13 }}>
                    {r.place}
                  </Text>
                </View>
                <Avatar url={r.avatar_url} name={r.display_name} size={38} />
                <View style={{ flex: 1, marginLeft: 10 }}>
                  <Text maxFontSizeMultiplier={1.2} numberOfLines={1} style={{ color: c.text, fontWeight: "700", fontSize: 15 }}>
                    {me ? "Вы" : r.display_name}
                  </Text>
                  <Text maxFontSizeMultiplier={1.2} numberOfLines={1} style={{ color: c.textSecondary, fontSize: 12.5 }}>
                    партий {r.games} · побед {r.wins}
                    {!r.eligible ? " · ещё не допущен к призу" : ""}
                  </Text>
                </View>
                <Text maxFontSizeMultiplier={1.2} style={{ color: c.accent, fontFamily: FONT_DISPLAY, fontSize: 18 }}>
                  {r.points}
                </Text>
              </View>
            );
          })}
        </View>
      ) : null}

      {info.last.length > 0 && info.last_id != null && (
        <>
          <Text style={[styles.section, { color: c.text, fontFamily: FONT_DISPLAY }]}>
            Победители {lastKind ? `${lastKind.adj} соревнования` : "соревнования"} №{info.last_id}
          </Text>
          <View style={{ gap: 8 }}>
            {info.last.map((r) => (
              <View key={r.place} style={[styles.leader, { backgroundColor: c.surfaceAlt, borderColor: "transparent" }]}>
                <View style={[styles.place, { backgroundColor: medalColor(r.place) || "transparent" }]}>
                  <Text allowFontScaling={false} style={{ color: "#fff", fontWeight: "800", fontSize: 13 }}>
                    {r.place}
                  </Text>
                </View>
                <Avatar url={r.avatar_url} name={r.display_name} size={38} />
                <View style={{ flex: 1, marginLeft: 10 }}>
                  <Text maxFontSizeMultiplier={1.2} numberOfLines={1} style={{ color: c.text, fontWeight: "700", fontSize: 15 }}>
                    {r.user_id === user?.id ? "Вы" : r.display_name}
                  </Text>
                  <Text maxFontSizeMultiplier={1.2} numberOfLines={1} style={{ color: c.textSecondary, fontSize: 12.5 }}>
                    {r.points} очков · {prizeText(r)}
                  </Text>
                </View>
              </View>
            ))}
          </View>
        </>
      )}

      <Text style={[styles.section, { color: c.text, fontFamily: FONT_DISPLAY }]}>Как это работает</Text>
      <View style={{ gap: 6 }}>
        {[
          info.active
            ? `${kind === "month" ? "Месячное" : "Двухнедельное"} соревнование идёт ${meta.days} дней и общее для всех. Его запускает команда AVYRON.`
            : "Соревнования запускает команда AVYRON: двухнедельные и месячные, общие для всех. Месячные с призами побольше.",
          "Очки идут за партии в шахматы, морской бой, крестики-нолики и бильярд: победа 3, ничья 1.",
          `С одним и тем же соперником очки считаются за первые ${rules ? rules.pair_cap : "5 или 8"} партий соревнования. Играйте с разными людьми.`,
          `Призы выдаются автоматически, когда соревнование заканчивается. ${AVIX} можно обменять на Pro в разделе Premium.`,
        ].map((t) => (
          <View key={t} style={{ flexDirection: "row" }}>
            <Text style={{ color: c.textMuted, fontSize: 14, lineHeight: 20, width: 16 }}>•</Text>
            <Text style={{ color: c.textSecondary, fontSize: 13.5, lineHeight: 20, flex: 1 }}>{t}</Text>
          </View>
        ))}
      </View>
    </>
  );
};

const styles = StyleSheet.create({
  hero: { borderRadius: 26, padding: 20, overflow: "hidden", marginTop: 16 },
  track: { height: 8, borderRadius: 4, backgroundColor: "rgba(255,255,255,0.28)", marginTop: 12, overflow: "hidden" },
  trackFill: { height: 8, borderRadius: 4, backgroundColor: "#fff" },
  statsRow: { flexDirection: "row", marginTop: 16, gap: 10 },
  stat: { flex: 1, backgroundColor: "rgba(0,0,0,0.18)", borderRadius: 16, paddingVertical: 10, alignItems: "center" },
  statNum: { color: "#fff", fontFamily: FONT_DISPLAY, fontSize: 22, lineHeight: 28 },
  statLabel: { color: "rgba(255,255,255,0.85)", fontSize: 12, marginTop: 1 },
  congrats: { flexDirection: "row", alignItems: "center", padding: 14, borderRadius: 18, borderWidth: 1.5, marginTop: 16 },
  note: { flexDirection: "row", alignItems: "center", padding: 14, borderRadius: 16, marginTop: 14 },
  section: { fontSize: 17, marginTop: 24, marginBottom: 12 },
  prize: { flex: 1, alignItems: "center", paddingVertical: 14, paddingHorizontal: 6, borderRadius: 18 },
  medal: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center" },
  leader: { flexDirection: "row", alignItems: "center", paddingVertical: 10, paddingHorizontal: 10, borderRadius: 16, borderWidth: 1.5 },
  prizeRow: { flexDirection: "row", alignItems: "center", padding: 10, borderRadius: 16 },
  medalPill: { height: 30, borderRadius: 15, paddingHorizontal: 10, alignItems: "center", justifyContent: "center" },
  place: { width: 28, height: 28, borderRadius: 14, alignItems: "center", justifyContent: "center", marginRight: 8 },
});
