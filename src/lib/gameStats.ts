import type { ComponentProps } from "react";
import type { Ionicons } from "@expo/vector-icons";
import type { GameKind } from "../types";

type IconName = ComponentProps<typeof Ionicons>["name"];

/** Игры, в которых ведётся рейтинг (на сервере то же самое: supabase/game_stats.sql). */
export const RATED_KINDS: GameKind[] = ["chess", "battleship", "tictactoe", "pool"];
export const isRatedKind = (kind?: string) => RATED_KINDS.includes(kind as GameKind);

export interface AchievementDef {
  code: string;
  title: string;
  text: string;
  icon: IconName;
  color: string;
}

/** Достижения. Коды выдаёт сервер (supabase/game_stats.sql): добавляете здесь — добавьте и там. */
export const ACHIEVEMENTS: AchievementDef[] = [
  { code: "first_game", title: "Дебют", text: "Сыграть первую партию", icon: "game-controller", color: "#7C5CFF" },
  { code: "first_win", title: "Первая победа", text: "Выиграть партию", icon: "trophy", color: "#F59E0B" },
  { code: "wins_10", title: "Десятка", text: "Одержать 10 побед", icon: "medal", color: "#F97316" },
  { code: "wins_50", title: "Чемпион", text: "Одержать 50 побед", icon: "ribbon", color: "#EF4444" },
  { code: "streak_3", title: "На волне", text: "3 победы подряд", icon: "flame", color: "#F97316" },
  { code: "streak_5", title: "Неудержимый", text: "5 побед подряд", icon: "flash", color: "#EC4899" },
  { code: "rating_1200", title: "Мастер", text: "Рейтинг 1200 в любой игре", icon: "trending-up", color: "#14B8A6" },
  { code: "rating_1500", title: "Гроссмейстер", text: "Рейтинг 1500 в любой игре", icon: "diamond", color: "#0EA5E9" },
  { code: "all_rounder", title: "Универсал", text: "Сыграть в 5 разных игр", icon: "apps", color: "#8B5CF6" },
  { code: "chess_mate", title: "Мат!", text: "Поставить мат в шахматах", icon: "extension-puzzle", color: "#F59E0B" },
  { code: "sea_wolf", title: "Морской волк", text: "5 побед в морском бое", icon: "boat", color: "#0EA5E9" },
  { code: "party_soul", title: "Душа компании", text: "10 партий в играх для компании", icon: "people", color: "#EC4899" },
  { code: "season_winner", title: "Победитель соревнования", text: "Выиграть соревнование AVYRON: стать чемпионом в своей игре", icon: "podium", color: "#F59E0B" },
  { code: "month_champion", title: "Чемпион месяца", text: "Выиграть месячное соревнование", icon: "star", color: "#DB2777" },
];

export const achievementDef = (code: string): AchievementDef | undefined => ACHIEVEMENTS.find((a) => a.code === code);

/** Звание по рейтингу. */
export const ratingTitle = (rating?: number | null): string => {
  const r = rating ?? 1000;
  return r >= 1500 ? "Гроссмейстер" : r >= 1300 ? "Эксперт" : r >= 1150 ? "Опытный игрок" : r >= 1000 ? "Игрок" : "Новичок";
};
