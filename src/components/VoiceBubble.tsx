import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Animated, LayoutChangeEvent, Platform, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Attachment } from "../types";
import { useTheme } from "../theme/ThemeContext";
import { useToast } from "../context/ToastContext";
import { useLite } from "../context/SettingsContext";
import { useAuth } from "../context/AuthContext";
import { hasPremium } from "../types";
import { PremiumRequiredError, isUuid } from "../lib/api";
import { cachedTranscript, requestTranscript } from "../lib/voiceText";
import { emitUi } from "../lib/hotkeys";
import { PressableScale } from "./PressableScale";
import { formatMinSec } from "../lib/media";
import { hapticTap } from "../lib/haptics";
import { WAVE_BARS } from "../lib/voice";
import { createVoicePlayer, VoicePlayer } from "../lib/audioPlayer";
import { isVoicePlayed, markVoicePlayed } from "../lib/voicePlayed";
import { easeOut, ND } from "../lib/anim";

/** Играет одно голосовое за раз: новое останавливает прежнее. */
let active: { audio: VoicePlayer; reset: () => void } | null = null;

const CSS_ID = "nova-voice-css";
/** Кольцо вокруг кнопки во время воспроизведения рисует CSS — это почти бесплатно для процессора. */
const ensureCss = () => {
  if (Platform.OS !== "web" || typeof document === "undefined" || document.getElementById(CSS_ID)) return;
  const el = document.createElement("style");
  el.id = CSS_ID;
  el.textContent = `
    .nova-vring { position:absolute; left:-2px; top:-2px; right:-2px; bottom:-2px; border-radius:50%;
      border:2px solid var(--rc); opacity:0; pointer-events:none; animation:nova-vring 1.9s ease-out infinite; }
    @keyframes nova-vring { 0% { transform:scale(0.94); opacity:0.5; } 100% { transform:scale(1.32); opacity:0; } }
    @media (prefers-reduced-motion: reduce) { .nova-vring { display:none; } }
  `;
  document.head.appendChild(el);
};

/** Столбики волны: из записи или, если её нет, псевдослучайные (одинаковые для одного сообщения). */
const makeBars = (wave: number[] | undefined, seed: string): number[] => {
  if (wave && wave.length) {
    const out: number[] = [];
    for (let i = 0; i < WAVE_BARS; i++) out.push(wave[Math.min(wave.length - 1, Math.floor((i * wave.length) / WAVE_BARS))]);
    return out;
  }
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) | 0;
  return Array.from({ length: WAVE_BARS }, (_, i) => {
    h = (h * 1103515245 + 12345) & 0x7fffffff;
    return 0.25 + ((h >> 8) % 70) / 100 + (i % 7 === 0 ? 0.1 : 0);
  }).map((v) => Math.min(1, v));
};

export const VoiceBubble: React.FC<{ att: Attachment; isMine: boolean; /** id сообщения — нужен для «Голос в текст» */ messageId?: string }> = ({ att, isMine, messageId }) => {
  const { c } = useTheme();
  const { showToast } = useToast();
  const { user } = useAuth();
  const lite = useLite();
  const [playing, setPlaying] = useState(false);
  const [touched, setTouched] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [rate, setRate] = useState(1);
  const [waveW, setWaveW] = useState(0);
  // «Голос в текст» (Premium): расшифровку можно просить только у сообщения, которое уже дошло до сервера
  const canAsk = !!messageId && isUuid(messageId);
  const [text, setText] = useState<string | null>(() => (messageId ? cachedTranscript(messageId, att.id) : null));
  const [txOpen, setTxOpen] = useState(!!text);
  const [txBusy, setTxBusy] = useState(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  /** входящее голосовое ещё не слушали — рядом с временем горит точка */
  const [heard, setHeard] = useState(() => isMine || isVoicePlayed(att.id));
  /** палец или мышь ведут по волне: заливку двигаем сами, а не по звуку */
  const scrub = useRef({ on: false, p: 0 });
  const audioRef = useRef<VoicePlayer | null>(null);
  const total = att.duration && att.duration > 0 ? att.duration : 0;
  const totalRef = useRef(total);
  totalRef.current = total;
  const bars = useMemo(() => makeBars(att.waveform, att.id || att.url), [att.waveform, att.id, att.url]);

  /** 0…1 — доля проигранного. Меняется каждый кадр и двигает заливку напрямую, без перерисовки компонента. */
  const prog = useRef(new Animated.Value(0)).current;
  const iconA = useRef(new Animated.Value(0)).current;
  const raf = useRef<number | null>(null);
  const secRef = useRef(-1);
  const loopRef = useRef<() => void>(() => {});

  loopRef.current = () => {
    const a = audioRef.current;
    if (!a) {
      raf.current = null;
      return;
    }
    const dur = totalRef.current || (isFinite(a.duration) ? a.duration : 0);
    const t = a.currentTime;
    if (!scrub.current.on) {
      if (dur) prog.setValue(Math.min(1, t / dur));
      // подпись времени обновляем только при смене секунды — иначе лишние перерисовки
      const sec = Math.floor(t);
      if (sec !== secRef.current) {
        secRef.current = sec;
        setElapsed(t);
      }
    }
    raf.current = requestAnimationFrame(() => loopRef.current());
  };
  const startLoop = () => {
    if (raf.current == null && typeof requestAnimationFrame !== "undefined") raf.current = requestAnimationFrame(() => loopRef.current());
  };
  const stopLoop = () => {
    if (raf.current != null) {
      cancelAnimationFrame(raf.current);
      raf.current = null;
    }
  };

  const reset = useCallback(() => {
    stopLoop();
    setPlaying(false);
    setTouched(false);
    setElapsed(0);
    secRef.current = -1;
    // заливка мягко откатывается к началу, а не «прыгает»
    Animated.timing(prog, { toValue: 0, duration: 260, easing: easeOut, useNativeDriver: false }).start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prog]);

  useEffect(() => {
    Animated.timing(iconA, { toValue: playing ? 1 : 0, duration: 180, easing: easeOut, useNativeDriver: ND }).start();
  }, [playing, iconA]);

  useEffect(
    () => () => {
      stopLoop();
      const a = audioRef.current;
      if (a) {
        if (active?.audio === a) active = null;
        a.release();
        audioRef.current = null;
      }
    },
    []
  );

  const ensureAudio = () => {
    if (audioRef.current) return audioRef.current;
    const a = createVoicePlayer(att.url);
    a.onplay = () => {
      setPlaying(true);
      setTouched(true);
      setHeard(true);
      markVoicePlayed(att.id);
      startLoop();
    };
    a.onpause = () => {
      stopLoop();
      setPlaying(false);
      setElapsed(a.currentTime);
      const dur = totalRef.current || (isFinite(a.duration) ? a.duration : 0);
      if (dur && !a.ended) prog.setValue(Math.min(1, a.currentTime / dur));
    };
    a.onended = () => {
      stopLoop();
      if (active?.audio === a) active = null;
      setPlaying(false);
      setTouched(false);
      setElapsed(0);
      secRef.current = -1;
      // дорисовать до конца и плавно вернуться к началу
      Animated.sequence([
        Animated.timing(prog, { toValue: 1, duration: 140, easing: easeOut, useNativeDriver: false }),
        Animated.timing(prog, { toValue: 0, duration: 420, easing: easeOut, useNativeDriver: false }),
      ]).start();
    };
    a.onerror = () => {
      stopLoop();
      setPlaying(false);
      showToast("Не удалось воспроизвести голосовое — формат не поддерживается на этом устройстве", "alert-circle");
    };
    audioRef.current = a;
    return a;
  };

  const toggle = async () => {
    hapticTap();
    const a = ensureAudio();
    if (!a.paused) {
      a.pause();
      return;
    }
    if (active && active.audio !== a) {
      try {
        active.audio.pause();
        active.audio.currentTime = 0;
      } catch {}
      active.reset();
    }
    active = { audio: a, reset };
    a.playbackRate = rate;
    ensureCss();
    try {
      await a.play();
    } catch {
      showToast("Не удалось воспроизвести голосовое", "alert-circle");
    }
  };

  /** Длина записи в секундах: из сообщения, а если её там нет — из самого файла. */
  const lengthSec = () => {
    const a = audioRef.current;
    return totalRef.current || (a && isFinite(a.duration) ? a.duration : 0);
  };

  /** Нажали или ведут по волне: показываем место, а перематываем, когда отпустили. Одна логика для мыши и для пальца. */
  const scrubBegin = (p: number) => {
    const dur = lengthSec();
    if (!dur) return;
    scrub.current = { on: true, p };
    setTouched(true);
    prog.setValue(p);
    setElapsed(p * dur);
  };
  const scrubMove = (p: number) => {
    if (!scrub.current.on) return;
    scrub.current.p = p;
    prog.setValue(p);
    setElapsed(p * lengthSec());
  };
  const scrubEnd = () => {
    if (!scrub.current.on) return;
    scrub.current.on = false;
    const dur = lengthSec();
    if (!dur) return;
    ensureAudio().seek(scrub.current.p * dur);
  };
  const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

  // браузер
  const posFrom = (e: any): number => {
    const r = e.currentTarget.getBoundingClientRect();
    return clamp01((e.clientX - r.left) / Math.max(1, r.width));
  };
  const onWaveDown = (e: any) => {
    if (!lengthSec()) return;
    e.preventDefault?.();
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {}
    scrubBegin(posFrom(e));
  };
  const onWaveMove = (e: any) => scrubMove(posFrom(e));

  // телефон: палец ведёт по волне, список сообщений при этом не прокручивается
  const touchPos = (e: any) => clamp01(e.nativeEvent.locationX / Math.max(1, waveW));
  const touchHandlers = {
    onStartShouldSetResponder: () => lengthSec() > 0,
    onResponderTerminationRequest: () => false,
    onResponderGrant: (e: any) => scrubBegin(touchPos(e)),
    onResponderMove: (e: any) => scrubMove(touchPos(e)),
    onResponderRelease: scrubEnd,
    onResponderTerminate: scrubEnd,
  };
  /** ← и → на волне: на 5 секунд назад и вперёд */
  const onWaveKey = (e: any) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    const dur = lengthSec();
    if (!dur) return;
    e.preventDefault();
    const a = ensureAudio();
    const next = Math.min(dur, Math.max(0, (a.currentTime || 0) + (e.key === "ArrowRight" ? 5 : -5)));
    a.seek(next);
    prog.setValue(next / dur);
    setTouched(true);
    setElapsed(next);
  };

  const askPremium = () => {
    showToast("Голос в текст доступен с AVYRON Premium", "star");
    emitUi("openPremium");
  };
  const onText = async () => {
    if (!canAsk || txBusy) return;
    if (text) {
      setTxOpen((o) => !o);
      return;
    }
    if (!hasPremium(user)) return askPremium();
    hapticTap();
    setTxBusy(true);
    try {
      const t = await requestTranscript(messageId!, att.id);
      if (alive.current) {
        setText(t);
        setTxOpen(true);
      }
    } catch (err: any) {
      if (err instanceof PremiumRequiredError) askPremium();
      else showToast(err?.message || "Не удалось расшифровать голосовое", "alert-circle");
    } finally {
      if (alive.current) setTxBusy(false);
    }
  };

  const cycleRate = () => {
    const next = rate === 1 ? 1.5 : rate === 1.5 ? 2 : 1;
    setRate(next);
    if (audioRef.current) audioRef.current.playbackRate = next;
  };

  const btnBg = isMine ? "rgba(255,255,255,0.26)" : c.accent;
  const played = isMine ? "#FFFFFF" : c.accent;
  const idle = isMine ? "rgba(255,255,255,0.42)" : c.textMuted;
  const sub = isMine ? "rgba(255,255,255,0.8)" : c.textSecondary;

  // Два одинаковых ряда столбиков: бледный и яркий. Яркий обрезается по ширине прогресса,
  // поэтому заливка идёт непрерывно, а не «по столбику».
  const idleBars = useMemo(
    () => bars.map((v, i) => <View key={i} style={[styles.bar, { height: 4 + v * 22, backgroundColor: idle }]} />),
    [bars, idle]
  );
  const playedBars = useMemo(
    () => bars.map((v, i) => <View key={i} style={[styles.bar, { height: 4 + v * 22, backgroundColor: played }]} />),
    [bars, played]
  );

  const onWaveLayout = (e: LayoutChangeEvent) => {
    const w = Math.round(e.nativeEvent.layout.width);
    if (w !== waveW) setWaveW(w);
  };
  const fillW = prog.interpolate({ inputRange: [0, 1], outputRange: [0, waveW], extrapolate: "clamp" });
  const headX = prog.interpolate({ inputRange: [0, 1], outputRange: [0, waveW], extrapolate: "clamp" });
  const headOpacity = prog.interpolate({ inputRange: [0, 0.004, 0.996, 1], outputRange: [0, 1, 1, 0] });

  const pillBg = isMine ? "rgba(255,255,255,0.22)" : c.accentSoft;
  const pillFg = isMine ? "#fff" : c.accent;

  return (
    <View>
    <View style={styles.row}>
      <PressableScale onPress={toggle} scaleTo={0.9} style={[styles.btn, { backgroundColor: btnBg }]} accessibilityLabel={playing ? "Пауза" : "Воспроизвести"}>
        {playing && !lite && Platform.OS === "web" && React.createElement("div", { className: "nova-vring", style: { "--rc": played } })}
        <Animated.View style={[styles.iconAbs, { opacity: iconA.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }), transform: [{ scale: iconA.interpolate({ inputRange: [0, 1], outputRange: [1, 0.5] }) }] }]}>
          <Ionicons name="play" size={20} color="#fff" style={{ marginLeft: 2 }} />
        </Animated.View>
        <Animated.View style={[styles.iconAbs, { opacity: iconA, transform: [{ scale: iconA.interpolate({ inputRange: [0, 1], outputRange: [0.5, 1] }) }] }]}>
          <Ionicons name="pause" size={20} color="#fff" />
        </Animated.View>
      </PressableScale>

      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={styles.wave} onLayout={onWaveLayout}>
          <View pointerEvents="none" style={styles.barsRow}>{idleBars}</View>
          <Animated.View pointerEvents="none" style={[styles.fillClip, { width: fillW }]}>
            <View style={[styles.barsRow, { width: waveW }]}>{playedBars}</View>
          </Animated.View>
          {Platform.OS !== "web" && <View style={styles.touchPad} accessibilityLabel="Перемотка голосового" {...touchHandlers} />}
          {Platform.OS === "web" &&
            React.createElement("div", {
              role: "slider",
              tabIndex: 0,
              "aria-label": "Перемотка голосового",
              "aria-valuemin": 0,
              "aria-valuemax": Math.round(total),
              "aria-valuenow": Math.round(elapsed),
              onPointerDown: onWaveDown,
              onPointerMove: onWaveMove,
              onPointerUp: scrubEnd,
              onPointerCancel: scrubEnd,
              onKeyDown: onWaveKey,
              style: { position: "absolute", left: 0, right: 0, top: -6, bottom: -6, cursor: "pointer", touchAction: "none", outline: "none" },
            })}
          <Animated.View
            pointerEvents="none"
            style={[
              styles.head,
              { backgroundColor: played, opacity: headOpacity, transform: [{ translateX: headX }] },
              !lite && ({ boxShadow: `0 0 8px ${played}` } as object),
            ]}
          />
        </View>
        <View style={styles.infoRow}>
          <View style={styles.timeRow}>
            <Text style={{ color: sub, fontSize: 12.5, fontVariant: ["tabular-nums"] }}>{formatMinSec(touched ? elapsed : total) || "0:00"}</Text>
            {!heard && <View style={[styles.unplayed, { backgroundColor: c.accent }]} accessibilityLabel="Не прослушано" />}
          </View>
          <View style={styles.pills}>
            {touched && (
              <PressableScale onPress={cycleRate} scaleTo={0.92} style={[styles.rate, { backgroundColor: pillBg }]} accessibilityLabel="Скорость воспроизведения" tooltip="Скорость воспроизведения">
                <Text style={{ color: pillFg, fontSize: 11.5, fontWeight: "800" }}>{rate}×</Text>
              </PressableScale>
            )}
            {canAsk && (
              <PressableScale
                onPress={onText}
                scaleTo={0.92}
                style={[styles.rate, { backgroundColor: pillBg }]}
                accessibilityLabel={text ? (txOpen ? "Скрыть текст" : "Показать текст") : "Расшифровать в текст"}
                tooltip={text ? (txOpen ? "Скрыть текст" : "Показать текст") : "Расшифровать в текст"}
              >
                {txBusy ? (
                  <ActivityIndicator size="small" color={pillFg} />
                ) : text ? (
                  <Ionicons name={txOpen ? "chevron-up" : "chevron-down"} size={14} color={pillFg} />
                ) : (
                  <Text style={{ color: pillFg, fontSize: 11.5, fontWeight: "800" }}>Aa</Text>
                )}
              </PressableScale>
            )}
          </View>
        </View>
      </View>
    </View>
    {txOpen && !!text && (
      <Text selectable style={[styles.tx, { color: isMine ? "#fff" : c.text }]}>
        {text}
      </Text>
    )}
    </View>
  );
};

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 10, minWidth: 220, maxWidth: 270, paddingHorizontal: 6, paddingTop: 5, paddingBottom: 2 },
  btn: { width: 42, height: 42, borderRadius: 21, alignItems: "center", justifyContent: "center" },
  iconAbs: { position: "absolute", alignItems: "center", justifyContent: "center" },
  wave: { height: 28, justifyContent: "center" },
  touchPad: { position: "absolute", left: 0, right: 0, top: -8, bottom: -8 },
  barsRow: { flexDirection: "row", alignItems: "center", height: 28, gap: 2 },
  fillClip: { position: "absolute", left: 0, top: 0, bottom: 0, overflow: "hidden" },
  head: { position: "absolute", left: -1.25, top: -2, bottom: -2, width: 2.5, borderRadius: 2 },
  bar: { flex: 1, maxWidth: 4, minWidth: 2, borderRadius: 2 },
  infoRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 1, minHeight: 20 },
  timeRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  unplayed: { width: 8, height: 8, borderRadius: 4 },
  pills: { flexDirection: "row", alignItems: "center", gap: 6 },
  rate: { paddingHorizontal: 7, minWidth: 28, height: 20, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  tx: { fontSize: 14.5, lineHeight: 20, paddingHorizontal: 6, paddingTop: 6, paddingBottom: 6, maxWidth: 270 },
});
