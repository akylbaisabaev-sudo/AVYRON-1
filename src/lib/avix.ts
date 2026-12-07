/** Avix — внутренняя валюта AVYRON. Её дают за призовые места в сезонах, а меняют на Pro.
 *  Цены проверяет сервер (функция avix_price в supabase/seasons.sql): меняете здесь — меняйте и там. */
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

/** Приз за место в сезоне, текстом. */
export const prizeText = (p: { tier: string | null; days: number | null; avix: number | null }) =>
  p.tier === "premium" ? `Premium на ${p.days} дн` : p.tier === "pro" ? `Pro на ${p.days} дн` : p.avix ? avixText(p.avix) : "—";

/** Призы за места: показываем до начала сезона и в правилах (на сервере: season_close в supabase/seasons.sql). */
export const SEASON_PRIZES = [
  { place: 1, title: "Premium на неделю", color: "#F59E0B" },
  { place: 2, title: "Pro на неделю", color: "#94A3B8" },
  { place: 3, title: `300 ${AVIX}`, color: "#C2410C" },
];
