/** Avix — внутренняя валюта AVYRON. Её дают за призовые места в сезонах, а меняют на Pro.
 *  Цены проверяет сервер (функция avix_price в supabase/seasons.sql): меняете здесь — меняйте и там. */
import { PrizeStep, SeasonKind } from "../types";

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

/** Сколько осталось до конца сезона по серверному времени: «6 дн 4 ч», «3 ч 12 мин», «41 мин». */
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

/** Названия видов соревнований. Длительность и пороги задаёт сервер (season_rules в supabase/seasons.sql). */
export const SEASON_KINDS: Record<SeasonKind, { title: string; adj: string; days: number; color: string }> = {
  biweek: { title: "Двухнедельное соревнование", adj: "двухнедельного", days: 14, color: "#7C3AED" },
  month: { title: "Месячное соревнование", adj: "месячного", days: 30, color: "#F59E0B" },
};

export interface PrizeLine {
  /** «1», «2» или «4–10» */
  label: string;
  /** первое место группы: по нему красим медаль */
  first: number;
  text: string;
}

/** Сжимает план призов: подряд идущие места с одинаковым призом сливаются («4–10 места: 150 Avix»). */
export const planLines = (plan: PrizeStep[] | null | undefined): PrizeLine[] => {
  const out: PrizeLine[] = [];
  let lastEnd = 0;
  for (const step of [...(plan || [])].sort((a, b) => a.place - b.place)) {
    const text = prizeText(step);
    const prev = out[out.length - 1];
    if (prev && prev.text === text && step.place === lastEnd + 1) {
      prev.label = `${prev.first}–${step.place}`;
    } else {
      out.push({ label: String(step.place), first: step.place, text });
    }
    lastEnd = step.place;
  }
  return out;
};
