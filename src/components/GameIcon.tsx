import React from "react";
import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import type { GameMeta } from "../lib/games";

/** Значок игры на цветной плитке (шахматного коня в наборе Ionicons нет, поэтому он из другого набора). */
export const GameIcon: React.FC<{ meta: GameMeta }> = ({ meta }) =>
  meta.kind === "chess" ? (
    <MaterialCommunityIcons name="chess-knight" size={30} color="#fff" />
  ) : (
    <Ionicons name={meta.icon} size={meta.icon === "close" ? 34 : 26} color="#fff" />
  );
