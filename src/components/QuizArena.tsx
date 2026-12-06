import React, { useEffect, useRef, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Game, Profile } from "../types";
import { useTheme } from "../theme/ThemeContext";
import { PressableScale } from "./PressableScale";
import { Avatar } from "./Avatar";
import * as api from "../lib/api";
import { publishGame } from "../lib/gameStore";
import { hapticTap } from "../lib/haptics";

interface Props {
  game: Game;
  myId?: string;
  busy: boolean;
  /** выполнить действие на сервере и показать результат (общая обвязка окна игры) */
  run: (fn: () => Promise<Game>) => Promise<void>;
  nameOf: (id?: string | null) => string;
  avatarOf: (id?: string | null) => Profile | undefined;
}

const GOOD = "#2FB36B";
const LETTERS = ["А", "Б", "В", "Г"];

/**
 * Викторина: вопрос открыт у всех сразу. Время и очки считает сервер, телефон только показывает секундомер.
 * Верный ответ приходит в игру, когда ответили все или вышло время.
 */
export const QuizArena: React.FC<Props> = ({ game, myId, busy, run, nameOf, avatarOf }) => {
  const { c } = useTheme();
  const s = game.state || {};
  const players: string[] = Array.isArray(s.players) ? s.players : [];
  const scores: number[] = Array.isArray(s.scores) ? s.scores : [];
  const got: string[] = Array.isArray(s.got) ? s.got : [];
  const q = s.q as { t?: string; o?: string[]; k?: string } | undefined;
  const ph = s.ph as string | undefined;
  const qn = Number(s.qn) || 1;
  const total = Number(s.total) || 10;
  const secs = Number(s.secs) || 20;
  const t0 = Number(s.t0) || 0;
  const nxt = Number(s.nxt) || 0;
  const show = s.show as { c?: number; picks?: Record<string, number>; gain?: Record<string, number> } | undefined;
  const live = game.status === "playing";
  const iAmPlayer = !!myId && players.includes(myId);
  const answered = !!myId && got.includes(myId);

  // Часы телефона могут спешить или отставать. Сравниваем время сервера в записи игры с нашим временем получения
  // и запоминаем наименьшую разницу: это и есть сдвиг часов (плюс самая быстрая доставка).
  const skew = useRef<number | null>(null);
  useEffect(() => {
    const d = Date.now() - Date.parse(game.updated_at);
    if (Number.isFinite(d) && (skew.current === null || d < skew.current)) skew.current = d;
  }, [game.updated_at]);
  const srvNow = () => Date.now() - (skew.current ?? 0);

  // секундомер: перерисовываем четыре раза в секунду, пока идёт игра
  const [, setClock] = useState(0);
  useEffect(() => {
    if (!live) return;
    const t = setInterval(() => setClock((x) => x + 1), 250);
    return () => clearInterval(t);
  }, [live]);

  // Когда время вопроса вышло или пора открывать следующий, спрашиваем у сервера. Решает он, а не часы телефона:
  // если ещё рано, ответ придёт тот же, и мы чуть позже спросим снова.
  const [retry, setRetry] = useState(0);
  useEffect(() => setRetry(0), [game.move_no]);
  useEffect(() => {
    if (!live || !iAmPlayer || retry > 40) return;
    const due = ph === "ask" ? t0 + secs * 1000 + 1600 : ph === "show" ? nxt + 200 : 0;
    if (!due) return;
    const timer = setTimeout(() => {
      api
        .gameMove(game.id, { act: "tick" })
        .then((g) => {
          publishGame(g);
          if (g.move_no === game.move_no) setRetry((r) => r + 1);
        })
        .catch(() => setRetry((r) => r + 1));
    }, Math.max(retry ? 1200 : 400, due - srvNow()));
    return () => clearTimeout(timer);
  }, [live, iAmPlayer, ph, qn, t0, nxt, game.id, game.move_no, secs, retry]);

  // мой выбор на экране: сервер его скрывает до конца вопроса
  const [pick, setPick] = useState<{ qn: number; i: number } | null>(null);
  const myPick = pick && pick.qn === qn ? pick.i : null;

  if (!q || !Array.isArray(q.o)) return null;

  const left = ph === "ask" ? Math.max(0, t0 + secs * 1000 - srvNow()) : 0;
  const leftSec = Math.ceil(left / 1000);
  const nextIn = ph === "show" && live ? Math.max(0, Math.ceil((nxt - srvNow()) / 1000)) : 0;
  const canAnswer = live && iAmPlayer && ph === "ask" && !answered && !busy && left > 0;
  const revealed = ph === "show";
  const correct = revealed && typeof show?.c === "number" ? show.c : -1;
  const myShown = revealed && myId ? show?.picks?.[myId] : undefined;
  const myGain = revealed && myId ? show?.gain?.[myId] ?? 0 : 0;

  const answer = (i: number) => {
    if (!canAnswer) return;
    hapticTap();
    setPick({ qn, i });
    run(() => api.gameMove(game.id, { act: "answer", i }));
  };

  const pickersOf = (i: number) => (revealed && show?.picks ? players.filter((id) => show.picks?.[id] === i) : []);

  const standings = players
    .map((id, k) => ({ id, score: Number(scores[k]) || 0, gain: show?.gain?.[id] ?? 0 }))
    .sort((a, b) => b.score - a.score);

  const status = (() => {
    if (!revealed) {
      if (!iAmPlayer) return `Ответили ${got.length} из ${players.length}`;
      if (answered) return `Ответ принят · ответили ${got.length} из ${players.length}`;
      if (left <= 0) return "Время вышло, подводим итог…";
      return "Выберите ответ";
    }
    if (!iAmPlayer) return "";
    if (typeof myShown !== "number") return "Вы не ответили: 0 очков";
    return myShown === correct ? `Верно! +${myGain} очков` : "Неверно: 0 очков";
  })();
  const statusGood = revealed && iAmPlayer && typeof myShown === "number" && myShown === correct;

  return (
    <View style={styles.wrap}>
      <View style={styles.head}>
        <Text maxFontSizeMultiplier={1.2} style={{ color: c.textSecondary, fontWeight: "700", fontSize: 14 }}>
          Вопрос {qn} из {total}
        </Text>
        {!!q.k && (
          <View style={[styles.chip, { backgroundColor: c.accentSoft }]}>
            <Text maxFontSizeMultiplier={1.2} style={{ color: c.accent, fontWeight: "700", fontSize: 12 }}>
              {q.k}
            </Text>
          </View>
        )}
      </View>

      {ph === "ask" ? (
        <View style={styles.timerRow}>
          <View style={[styles.track, { backgroundColor: c.surfaceAlt }]}>
            <View style={[styles.fill, { width: `${Math.min(100, (left / (secs * 1000)) * 100)}%`, backgroundColor: leftSec <= 5 ? c.danger : c.accent }]} />
          </View>
          <Text allowFontScaling={false} style={{ color: leftSec <= 5 ? c.danger : c.textSecondary, fontWeight: "800", fontSize: 15, width: 26, textAlign: "right" }}>
            {leftSec}
          </Text>
        </View>
      ) : (
        <View style={styles.timerRow}>
          <View style={[styles.track, { backgroundColor: c.surfaceAlt }]} />
          <Text allowFontScaling={false} style={{ width: 26 }} />
        </View>
      )}

      <View style={[styles.qBox, { backgroundColor: c.surfaceAlt }]}>
        <Text maxFontSizeMultiplier={1.25} style={{ color: c.text, fontWeight: "700", fontSize: 19, lineHeight: 26, textAlign: "center" }}>
          {q.t}
        </Text>
      </View>

      <View style={{ gap: 10, alignSelf: "stretch" }}>
        {q.o.map((text, i) => {
          const isCorrect = revealed && i === correct;
          const isMineWrong = revealed && myShown === i && i !== correct;
          const isPicked = !revealed && myPick === i;
          const dim = (revealed && !isCorrect && !isMineWrong) || (!revealed && (answered || !canAnswer) && !isPicked && (answered || left <= 0));
          const border = isCorrect ? GOOD : isMineWrong ? c.danger : isPicked ? c.accent : "transparent";
          const bg = isCorrect ? "rgba(47,179,107,0.16)" : isMineWrong ? "rgba(229,72,77,0.14)" : isPicked ? c.accentSoft : c.surfaceAlt;
          const who = pickersOf(i);
          return (
            <PressableScale key={i} onPress={() => answer(i)} disabled={!canAnswer} scaleTo={0.98} accessibilityLabel={`Вариант ${LETTERS[i]}: ${text}`}>
              <View style={[styles.opt, { backgroundColor: bg, borderColor: border, opacity: dim ? 0.55 : 1 }]}>
                <View style={[styles.letter, { backgroundColor: isCorrect ? GOOD : isMineWrong ? c.danger : isPicked ? c.accent : c.surface }]}>
                  <Text allowFontScaling={false} style={{ color: isCorrect || isMineWrong || isPicked ? "#fff" : c.textSecondary, fontWeight: "800", fontSize: 14 }}>
                    {LETTERS[i]}
                  </Text>
                </View>
                <Text maxFontSizeMultiplier={1.25} style={{ color: c.text, fontWeight: "600", fontSize: 16, flex: 1 }}>
                  {text}
                </Text>
                {who.length > 0 && (
                  <View style={{ flexDirection: "row", marginLeft: 4 }}>
                    {who.map((id, k) => (
                      <View key={id} style={{ marginLeft: k === 0 ? 0 : -8 }}>
                        <Avatar url={avatarOf(id)?.avatar_url} name={nameOf(id)} size={22} />
                      </View>
                    ))}
                  </View>
                )}
              </View>
            </PressableScale>
          );
        })}
      </View>

      {!!status && (
        <Text maxFontSizeMultiplier={1.2} style={{ color: statusGood ? GOOD : c.textSecondary, fontWeight: statusGood ? "800" : "600", fontSize: 15, textAlign: "center", marginTop: 14 }}>
          {status}
        </Text>
      )}
      {revealed && live && (
        <Text maxFontSizeMultiplier={1.2} style={{ color: c.textMuted, fontSize: 13, textAlign: "center", marginTop: 4 }}>
          Следующий вопрос через {nextIn}
        </Text>
      )}

      {revealed && (live || game.status === "finished") && players.length > 1 && (
        <View style={[styles.board, { backgroundColor: c.surfaceAlt }]}>
          <Text maxFontSizeMultiplier={1.2} style={{ color: c.textSecondary, fontWeight: "700", fontSize: 13, marginBottom: 6 }}>
            {game.status === "finished" ? "Итоги игры" : "Очки"}
          </Text>
          {standings.map((p, rank) => (
            <View key={p.id} style={styles.boardRow}>
              <Text allowFontScaling={false} style={{ color: rank === 0 ? c.accent : c.textMuted, fontWeight: "800", width: 22 }}>
                {rank + 1}
              </Text>
              <Avatar url={avatarOf(p.id)?.avatar_url} name={nameOf(p.id)} size={26} />
              <Text maxFontSizeMultiplier={1.2} numberOfLines={1} style={{ color: c.text, fontWeight: p.id === myId ? "800" : "600", fontSize: 15, flex: 1 }}>
                {p.id === myId ? "Вы" : nameOf(p.id)}
              </Text>
              {p.gain > 0 && <Text style={{ color: GOOD, fontWeight: "700", fontSize: 13 }}>+{p.gain}</Text>}
              <Text allowFontScaling={false} style={{ color: c.text, fontWeight: "800", fontSize: 16, minWidth: 48, textAlign: "right" }}>
                {p.score}
              </Text>
            </View>
          ))}
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: { alignSelf: "stretch", paddingHorizontal: 4 },
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 8 },
  chip: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  timerRow: { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 12 },
  track: { flex: 1, height: 8, borderRadius: 4, overflow: "hidden" },
  fill: { height: 8, borderRadius: 4 },
  qBox: { borderRadius: 18, paddingVertical: 20, paddingHorizontal: 16, marginBottom: 14, minHeight: 92, justifyContent: "center" },
  opt: { flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 14, borderWidth: 2, paddingVertical: 11, paddingHorizontal: 12, minHeight: 54 },
  letter: { width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center" },
  board: { alignSelf: "stretch", borderRadius: 16, padding: 14, marginTop: 16 },
  boardRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 5 },
});
