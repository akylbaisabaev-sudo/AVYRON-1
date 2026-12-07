import { useCallback, useEffect, useRef, useState } from "react";
import { isSupabaseConfigured, supabase } from "./supabase";
import type { VideoSurfaceHandle } from "../components/VideoSurface.types";

/**
 * «Смотреть вместе»: все, кто открыл одну комнату, видят одно видео в такт.
 * Сервер не нужен: команды (старт, пауза, перемотка) и смайлики идут по общему каналу realtime,
 * а список зрителей — по присутствию в этом же канале.
 */
export interface WatchPeer {
  id: string;
  name: string;
  avatar?: string | null;
}

export interface WatchEmoji {
  key: number;
  emoji: string;
  /** где всплывает, доля ширины от 0 до 1 */
  x: number;
}

interface Msg {
  t: "state" | "tick" | "hello" | "emoji";
  from: string;
  playing?: boolean;
  pos?: number;
  emoji?: string;
}

/** Мелкая поправка на задержку сети: пока команда дошла, видео у отправителя ушло вперёд. */
const LAG = 0.25;
/** Насколько можно разойтись, прежде чем подтянуть кадр. */
const DRIFT = 1.2;

interface Options {
  /** номер комнаты; пусто — подключаться не к чему */
  roomId?: string | null;
  me: WatchPeer;
  video: React.RefObject<VideoSurfaceHandle | null>;
  /** где сейчас наше видео, секунды */
  getPos: () => number;
  /** длина видео, секунды (0 — ещё не известна) */
  getDur: () => number;
  /** браузер не дал включить звук без нажатия: играем без звука */
  onSoundBlocked?: () => void;
}

export const useWatchRoom = ({ roomId, me, video, getPos, getDur, onSoundBlocked }: Options) => {
  const [peers, setPeers] = useState<WatchPeer[]>([me]);
  const [playing, setPlayingState] = useState(false);
  const [emojis, setEmojis] = useState<WatchEmoji[]>([]);
  const [online, setOnline] = useState(false);

  const live = useRef({ me, getPos, getDur, onSoundBlocked });
  live.current = { me, getPos, getDur, onSoundBlocked };
  const chRef = useRef<any>(null);
  const playingRef = useRef(false);
  /** последняя известная команда: по ней отвечаем новичкам */
  const lastRef = useRef<{ playing: boolean; pos: number } | null>(null);
  /** кто сейчас ведёт: только он подтягивает остальных, чтобы два телефона не дёргали друг друга */
  const leaderRef = useRef<string | null>(null);
  /** видео ещё не загрузилось: команда ждёт здесь */
  const pendingRef = useRef<{ playing: boolean; pos: number } | null>(null);
  const readyRef = useRef(false);
  const keyRef = useRef(1);

  const setPlaying = (v: boolean) => {
    playingRef.current = v;
    setPlayingState(v);
  };

  const send = useCallback((msg: Omit<Msg, "from">) => {
    try {
      chRef.current?.send({ type: "broadcast", event: "w", payload: { ...msg, from: live.current.me.id } });
    } catch {}
  }, []);

  /** Привести своё видео к команде. */
  const apply = useCallback(
    (wantPlay: boolean, pos: number) => {
      const v = video.current;
      if (!v) return;
      const cur = live.current.getPos();
      if (Math.abs(cur - pos) > 0.5) v.seek(Math.max(0, pos));
      if (wantPlay) {
        const p: any = v.play();
        Promise.resolve(p).catch(() => {
          // браузер не разрешает звук без нажатия — включаем без звука, лишь бы шло в такт
          live.current.onSoundBlocked?.();
          try {
            v.setMuted(true);
            Promise.resolve(v.play()).catch(() => {});
          } catch {}
        });
      } else v.pause();
      setPlaying(wantPlay);
    },
    [video]
  );

  /** Своя команда: делаем у себя и сразу рассылаем остальным. */
  const command = useCallback(
    (wantPlay: boolean, pos: number) => {
      leaderRef.current = live.current.me.id;
      lastRef.current = { playing: wantPlay, pos };
      apply(wantPlay, pos);
      send({ t: "state", playing: wantPlay, pos });
    },
    [apply, send]
  );

  const play = useCallback(() => {
    const dur = live.current.getDur();
    let pos = live.current.getPos();
    // досмотрели до конца — начинаем сначала
    if (dur > 0 && pos >= dur - 0.5) pos = 0;
    command(true, pos);
  }, [command]);
  const pause = useCallback(() => command(false, live.current.getPos()), [command]);
  const toggle = useCallback(() => (playingRef.current ? pause() : play()), [pause, play]);
  const seekTo = useCallback(
    (t: number) => {
      const dur = live.current.getDur();
      const pos = Math.max(0, dur > 0 ? Math.min(t, dur - 0.05) : t);
      command(playingRef.current, pos);
    },
    [command]
  );

  const pushEmoji = useCallback((emoji: string) => {
    const key = keyRef.current++;
    setEmojis((l) => [...l.slice(-14), { key, emoji, x: 0.12 + Math.random() * 0.76 }]);
    setTimeout(() => setEmojis((l) => l.filter((e) => e.key !== key)), 2600);
  }, []);
  const sendEmoji = useCallback(
    (emoji: string) => {
      pushEmoji(emoji);
      send({ t: "emoji", emoji });
    },
    [pushEmoji, send]
  );

  /** Видео загрузилось: выполняем то, что пришло, пока оно грузилось. */
  const onReady = useCallback(() => {
    readyRef.current = true;
    const p = pendingRef.current;
    if (p) {
      pendingRef.current = null;
      apply(p.playing, p.pos + (p.playing ? LAG : 0));
    }
  }, [apply]);

  /** Дошло до конца: у всех то же самое произойдёт само, нам остаётся показать «пауза». */
  const onEnded = useCallback(() => {
    setPlaying(false);
    if (leaderRef.current === live.current.me.id) lastRef.current = { playing: false, pos: live.current.getDur() };
  }, []);

  useEffect(() => {
    readyRef.current = false;
    pendingRef.current = null;
    lastRef.current = null;
    leaderRef.current = null;
    setPlaying(false);
    setPeers([live.current.me]);
    setOnline(false);
    if (!roomId || !isSupabaseConfigured) return;

    const ch = supabase.channel(`nova-watch-${roomId}`, { config: { broadcast: { self: false }, presence: { key: live.current.me.id } } });
    chRef.current = ch;

    ch.on("broadcast", { event: "w" }, ({ payload }: any) => {
      const m = payload as Msg;
      if (!m || m.from === live.current.me.id) return;
      if (m.t === "emoji" && m.emoji) pushEmoji(String(m.emoji).slice(0, 8));
      else if (m.t === "hello") {
        // новичку отвечает тот, кто знает, что происходит; если таких несколько, ответы совпадут
        if (lastRef.current) send({ t: "state", playing: playingRef.current, pos: live.current.getPos() });
      } else if (m.t === "state" && typeof m.pos === "number") {
        leaderRef.current = m.from;
        const want = !!m.playing;
        lastRef.current = { playing: want, pos: m.pos };
        if (!readyRef.current) {
          pendingRef.current = { playing: want, pos: m.pos };
          setPlaying(want);
        } else apply(want, m.pos + (want ? LAG : 0));
      } else if (m.t === "tick" && typeof m.pos === "number" && m.playing) {
        if (!readyRef.current) return;
        if (!playingRef.current) apply(true, m.pos + LAG);
        else if (Math.abs(live.current.getPos() - (m.pos + LAG)) > DRIFT) video.current?.seek(m.pos + LAG);
      }
    });

    ch.on("presence", { event: "sync" }, () => {
      const st = ch.presenceState() as Record<string, any[]>;
      const seen = new Map<string, WatchPeer>();
      Object.values(st).forEach((arr) =>
        arr.forEach((p: any) => {
          if (p?.id && !seen.has(p.id)) seen.set(p.id, { id: p.id, name: p.name || "Зритель", avatar: p.avatar ?? null });
        })
      );
      if (!seen.has(live.current.me.id)) seen.set(live.current.me.id, live.current.me);
      // себя ставим первым
      const list = [live.current.me, ...[...seen.values()].filter((p) => p.id !== live.current.me.id)];
      setPeers(list);
    });

    ch.subscribe((status: string) => {
      if (status === "SUBSCRIBED") {
        setOnline(true);
        try {
          ch.track({ id: live.current.me.id, name: live.current.me.name, avatar: live.current.me.avatar ?? null });
        } catch {}
        send({ t: "hello" });
      } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") setOnline(false);
    });

    return () => {
      chRef.current = null;
      try {
        supabase.removeChannel(ch);
      } catch {}
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId, me.id]);

  // Пока играем, ведущий раз в 4 секунды сверяет остальных с собой.
  useEffect(() => {
    if (!playing || !roomId) return;
    const timer = setInterval(() => {
      if (leaderRef.current === live.current.me.id && playingRef.current) send({ t: "tick", playing: true, pos: live.current.getPos() });
    }, 4000);
    return () => clearInterval(timer);
  }, [playing, roomId, send]);

  return { peers, playing, emojis, online, play, pause, toggle, seekTo, sendEmoji, onReady, onEnded };
};
