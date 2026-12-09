/** Avix — внутренняя валюта AVYRON. Её дают за призовые места в соревнованиях, а меняют на Pro.
 *  Цены проверяет сервер (функция avix_price в supabase/avix.sql): меняете здесь — меняйте и там. */
import { PrizeStep, TourneyGame, TourneyKind } from "../types";

export const AVIX = "Avix";

export interface AvixPack {
  days: number;
  price: number;
  label: string;
}

export const AVIX_PACKS: AvixPack[] = [
  { days: 3, price: 100, label: "3 дня" },
  { days: 7, price: 220, label: "Неделя" },
  { days: 30, price: 800, label: "Месяц" },
  { days: 90, price: 2200, label: "3 месяца" },
  { days: 365, price: 8000, label: "Год" },
];

/** «100 Avix» без склонений: название валюты не меняется по падежам. */
export const avixText = (n: number) => `${n.toLocaleString("ru-RU")} ${AVIX}`;

/** Сколько осталось до срока по серверному времени: «6 дн 4 ч», «3 ч 12 мин», «41 мин». */
export const leftText = (endsAt: string, nowAt: string, tickMs = 0): string => {
  const ms = Math.max(0, new Date(endsAt).getTime() - new Date(nowAt).getTime() - tickMs);
  const min = Math.floor(ms / 60000);
  const d = Math.floor(min / 1440);
  const h = Math.floor((min % 1440) / 60);
  const m = min % 60;
  if (d > 0) return `${d} дн ${h} ч`;
  if (h > 0) return `${h} ч ${m} мин`;
  return `${Math.max(1, m)} мин`;
};

/** Приз за место, текстом: «Premium на 30 дн + 1 000 Avix». Подписка и Avix могут идти вместе. */
export const prizeText = (p: { tier?: string | null; days?: number | null; avix?: number | null }) => {
  const parts: string[] = [];
  if (p.tier === "premium" && p.days) parts.push(`Premium на ${p.days} дн`);
  else if (p.tier === "pro" && p.days) parts.push(`Pro на ${p.days} дн`);
  if (p.avix) parts.push(avixText(p.avix));
  return parts.length ? parts.join(" + ") : "—";
};

/** Названия видов соревнований. Сроки и призы задаёт сервер (tourney_plan, tourney_hours в supabase/tournaments.sql). */
export const TOURNEY_KINDS: Record<TourneyKind, { title: string; adj: string; color: string; colors: [string, string, string] }> = {
  biweek: { title: "Двухнедельное соревнование", adj: "двухнедельного", color: "#7C3AED", colors: ["#F59E0B", "#EC4899", "#7C3AED"] },
  month: { title: "Месячное соревнование", adj: "месячного", color: "#F59E0B", colors: ["#FBBF24", "#F97316", "#DB2777"] },
};

/** Игры турнира: только на двоих. */
export const TOURNEY_GAMES: TourneyGame[] = ["chess", "battleship", "tictactoe", "pool"];

/** Минимум человек в игре и сколько длится запись: те же числа, что на сервере. */
export const TOURNEY_MIN = 6;
export const TOURNEY_SIGNUP_DAYS = 5;

export interface PrizeLine {
  /** «1 место», «3–4 места» */
  label: string;
  /** место из плана: по нему красим медаль (1, 2, 3 или 5) */
  place: number;
  text: string;
}

const PLACE_LABELS: Record<number, string> = { 1: "1 место", 2: "2 место", 3: "3–4 места", 5: "5–8 места" };

/** План призов турнира по строкам: «1 место: Premium на 30 дн + 1 000 Avix». */
export const planLines = (plan: PrizeStep[] | null | undefined): PrizeLine[] =>
  [...(plan || [])]
    .sort((a, b) => a.place - b.place)
    .map((s) => ({ label: PLACE_LABELS[s.place] || `${s.place} место`, place: s.place, text: prizeText(s) }));

/** Название раунда по номеру и числу раундов: «Финал», «Полуфинал», «Четвертьфинал», «Раунд 1». */
export const roundName = (round: number, rounds: number): string => {
  const left = rounds - round;
  return left === 0 ? "Финал" : left === 1 ? "Полуфинал" : left === 2 ? "Четвертьфинал" : `Раунд ${round}`;
};

/** «осталось 3 ч 20 мин» от текущего времени до срока. */
export const tourneyLeft = (iso: string | null | undefined, nowAt: string, tickMs = 0): string => (iso ? leftText(iso, nowAt, tickMs) : "");
