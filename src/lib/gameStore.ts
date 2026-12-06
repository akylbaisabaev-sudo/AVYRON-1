import { useEffect, useState } from "react";
import { Game } from "../types";
import * as api from "./api";
import { isSupabaseConfigured, supabase } from "./supabase";

/**
 * Общее хранилище игр: карточка в чате и открытый экран игры видят одно и то же состояние.
 * Обновления приходят по realtime; для игр, которые уже закончились, подписка не держится.
 */
const games = new Map<string, Game>();
const listeners = new Map<string, Set<() => void>>();
const channels = new Map<string, { ch: any; users: number }>();

const isOver = (g: Game) => g.status === "finished" || g.status === "cancelled";

const notify = (id: string) => listeners.get(id)?.forEach((fn) => fn());

/** Принять свежую версию игры (из ответа сервера или из realtime). Старые версии не затирают новые. */
export const publishGame = (g: Game) => {
  const cur = games.get(g.id);
  if (cur) {
    // Закончившаяся игра не «оживает» от запоздавшего ответа; более ранний ход не затирает более поздний.
    if (isOver(cur) && !isOver(g)) return;
    if (cur.move_no > g.move_no) return;
    if (cur.move_no === g.move_no && Date.parse(cur.updated_at) > Date.parse(g.updated_at)) return;
  }
  games.set(g.id, g);
  notify(g.id);
};

export const cachedGame = (id?: string | null) => (id ? games.get(id) || null : null);

const watch = (id: string) => {
  const hit = channels.get(id);
  if (hit) {
    hit.users += 1;
    return;
  }
  if (!isSupabaseConfigured) return;
  try {
    const ch = supabase
      .channel(`nova-game-${id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "games", filter: `id=eq.${id}` }, (p: any) => {
        if (p?.new && p.new.id) publishGame(p.new as Game);
      })
      .subscribe();
    channels.set(id, { ch, users: 1 });
  } catch {}
};

const unwatch = (id: string) => {
  const hit = channels.get(id);
  if (!hit) return;
  hit.users -= 1;
  if (hit.users > 0) return;
  channels.delete(id);
  try {
    supabase.removeChannel(hit.ch);
  } catch {}
};

export const refreshGame = async (id: string): Promise<Game | null> => {
  const g = await api.gameGet(id);
  if (g) publishGame(g);
  return g;
};

/**
 * Игра по номеру: загружается один раз и дальше обновляется сама, пока не закончится.
 * `missing` — игры нет или она недоступна этому человеку (например, карточка из другого чата).
 */
export const useGame = (id?: string | null): { game: Game | null; loading: boolean; missing: boolean } => {
  const [, bump] = useState(0);
  const [loading, setLoading] = useState(() => !!id && !games.has(id));
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    if (!id) return;
    let alive = true;
    let watching = false;
    const sync = () => {
      const g = games.get(id);
      const want = !!g && !isOver(g);
      if (want && !watching) {
        watching = true;
        watch(id);
      } else if (!want && watching) {
        watching = false;
        unwatch(id);
      }
    };
    const onChange = () => {
      if (!alive) return;
      bump((n) => n + 1);
      sync();
    };
    if (!listeners.has(id)) listeners.set(id, new Set());
    listeners.get(id)!.add(onChange);
    sync();
    // свежее состояние берём всегда: карточка могла «застрять» с прошлого раза
    refreshGame(id)
      .then((g) => {
        if (!alive) return;
        setMissing(!g);
        setLoading(false);
        sync();
      })
      .catch(() => alive && setLoading(false));
    return () => {
      alive = false;
      listeners.get(id)?.delete(onChange);
      if (watching) unwatch(id);
    };
  }, [id]);

  return { game: id ? games.get(id) || null : null, loading, missing };
};
