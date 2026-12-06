import React, { useEffect, useMemo, useRef, useState } from "react";
import { Animated, Platform, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { useTheme } from "../theme/ThemeContext";
import { IconButton } from "./IconButton";
import { PressableScale } from "./PressableScale";
import { formatMinSec } from "../lib/media";
import { MAX_VOICE_SEC, VoiceRecorder, VoiceResult } from "../lib/voice";
import { createVoicePlayer, VoicePlayer } from "../lib/audioPlayer";
import { ND } from "../lib/anim";
import { useLite } from "../context/SettingsContext";
import { hapticImpact, hapticTap } from "../lib/haptics";

interface Props {
  bottomInset: number;
  onCancel: () => void;
  onDone: (r: VoiceResult) => void;
  onError: (msg: string) => void;
}

const LIVE_BARS = 30;
/** Короче этого — считаем случайным нажатием и выбрасываем. */
const MIN_SEC = 1;

/**
 * Панель голосового сообщения.
 * Запись: корзина, красная точка с таймером, живая волна. Запись идёт без удержания кнопки.
 * «Стоп» переводит в прослушивание: пауза/пуск, перемотка по волне, потом отправить или удалить.
 * «Отправить» прямо во время записи отправляет сразу.
 */
export const VoiceRecordBar: React.FC<Props> = ({ bottomInset, onCancel, onDone, onError }) => {
  const { c } = useTheme();
  const [sec, setSec] = useState(0);
  const [levels, setLevels] = useState<number[]>([]);
  const [ready, setReady] = useState(false);
  const readyRef = useRef(false);
  const recRef = useRef<VoiceRecorder | null>(null);
  const busy = useRef(false);
  const pulse = useRef(new Animated.Value(0)).current;

  // прослушивание перед отправкой
  const [review, setReview] = useState<{ r: VoiceResult; url: string } | null>(null);
  const reviewRef = useRef<typeof review>(null);
  reviewRef.current = review;
  const [playing, setPlaying] = useState(false);
  const [pos, setPos] = useState(0);
  const audioRef = useRef<VoicePlayer | null>(null);
  const scrub = useRef({ on: false, p: 0 });
  const [waveW, setWaveW] = useState(0);

  // колбэки всегда свежие, даже если пришли из таймера записи
  const cb = useRef({ onCancel, onDone, onError });
  cb.current = { onCancel, onDone, onError };

  /** Остановить запись и получить файл. null — слишком коротко или ошибка (панель уже закрыта). */
  const stopRecording = async (): Promise<VoiceResult | null> => {
    if (busy.current || !recRef.current || !readyRef.current) return null;
    busy.current = true;
    try {
      const r = await recRef.current.stop();
      if (r.duration < MIN_SEC) {
        cb.current.onError("Голосовое слишком короткое — запишите подольше");
        cb.current.onCancel();
        return null;
      }
      return r;
    } catch (err: any) {
      cb.current.onError(err?.message || "Не удалось сохранить запись");
      cb.current.onCancel();
      return null;
    }
  };

  /** «Отправить» во время записи: останавливаем и отправляем сразу. */
  const sendNow = async () => {
    const r = await stopRecording();
    if (!r) return;
    hapticImpact();
    cb.current.onDone(r);
  };

  /** «Стоп»: переходим к прослушиванию. */
  const toReview = async () => {
    const r = await stopRecording();
    if (!r) return;
    hapticTap();
    setPos(0);
    // на телефоне играем прямо из записанного файла, в браузере — из blob
    setReview({ r, url: r.uri ?? URL.createObjectURL(r.blob) });
  };

  const sendReview = () => {
    const cur = reviewRef.current;
    if (!cur) return;
    hapticImpact();
    cb.current.onDone(cur.r);
  };

  /** Любая кнопка «отправить» и клавиша Enter. */
  const send = () => (reviewRef.current ? sendReview() : void sendNow());

  const cancel = () => {
    if (reviewRef.current) {
      cb.current.onCancel();
      return;
    }
    if (busy.current) return;
    busy.current = true;
    recRef.current?.cancel();
    cb.current.onCancel();
  };

  const toggleRef = useRef<() => void>(() => {});
  const sendRef = useRef(send);
  sendRef.current = send;
  const cancelRef = useRef(cancel);
  cancelRef.current = cancel;
  const limitRef = useRef(toReview);
  limitRef.current = toReview;

  useEffect(() => {
    let dead = false;
    const rec = new VoiceRecorder({
      maxSeconds: MAX_VOICE_SEC,
      onTick: setSec,
      onLevels: (l) => setLevels(l.slice(-LIVE_BARS)),
      onLimit: () => {
        cb.current.onError("Достигнут предел записи — 10 минут");
        void limitRef.current();
      },
    });
    recRef.current = rec;
    rec
      .start()
      .then(() => {
        if (dead) rec.cancel();
        else {
          readyRef.current = true;
          setReady(true);
        }
      })
      .catch((err: any) => {
        if (dead) return;
        busy.current = true;
        cb.current.onError(err?.message || "Не удалось включить микрофон");
        cb.current.onCancel();
      });

    // Esc — удалить, Enter — отправить, пробел — слушать / пауза
    const doc: any = Platform.OS === "web" ? (globalThis as any).document : null;
    const onKey = (e: any) => {
      if (e.key === "Escape") cancelRef.current();
      else if (e.key === "Enter") {
        e.preventDefault?.();
        sendRef.current();
      } else if (e.key === " " && reviewRef.current) {
        e.preventDefault?.();
        toggleRef.current();
      }
    };
    doc?.addEventListener?.("keydown", onKey);

    return () => {
      dead = true;
      doc?.removeEventListener?.("keydown", onKey);
      rec.cancel();
    };
  }, []);

  const lite = useLite();
  useEffect(() => {
    if (lite) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 700, useNativeDriver: ND }),
        Animated.timing(pulse, { toValue: 0, duration: 700, useNativeDriver: ND }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [pulse, lite]);

  // плеер для прослушивания — создаётся, когда запись остановлена
  useEffect(() => {
    if (!review) return;
    const a = createVoicePlayer(review.url);
    a.onplay = () => setPlaying(true);
    a.onpause = () => setPlaying(false);
    a.onended = () => {
      setPlaying(false);
      setPos(0);
      a.currentTime = 0;
    };
    a.onerror = () => {
      setPlaying(false);
      cb.current.onError("Не удалось воспроизвести запись");
    };
    audioRef.current = a;
    return () => {
      a.release();
      audioRef.current = null;
      if (review.url.startsWith("blob:")) {
        try {
          URL.revokeObjectURL(review.url);
        } catch {}
      }
    };
  }, [review]);

  // положение воспроизведения — по кадрам, чтобы волна двигалась плавно
  useEffect(() => {
    if (!playing) return;
    let id = 0;
    let last = -1;
    const tick = () => {
      const a = audioRef.current;
      if (a && !scrub.current.on && Math.abs(a.currentTime - last) > 0.04) {
        last = a.currentTime;
        setPos(a.currentTime);
      }
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [playing]);

  const toggle = async () => {
    const a = audioRef.current;
    if (!a) return;
    hapticTap();
    if (!a.paused) {
      a.pause();
      return;
    }
    try {
      await a.play();
    } catch {
      cb.current.onError("Не удалось воспроизвести запись");
    }
  };
  toggleRef.current = toggle;

  const total = review?.r.duration || 0;
  const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
  // перемотка по волне: одна логика для мыши и для пальца
  const scrubTo = (p: number) => {
    scrub.current.p = p;
    setPos(p * total);
  };
  const scrubBegin = (p: number) => {
    scrub.current.on = true;
    scrubTo(p);
  };
  const scrubMove = (p: number) => {
    if (scrub.current.on) scrubTo(p);
  };
  const scrubEnd = () => {
    if (!scrub.current.on) return;
    scrub.current.on = false;
    const t = scrub.current.p * total;
    setPos(t);
    audioRef.current?.seek(t);
  };
  // браузер
  const posFrom = (e: any): number => {
    const rect = e.currentTarget.getBoundingClientRect();
    return clamp01((e.clientX - rect.left) / Math.max(1, rect.width));
  };
  const onWaveDown = (e: any) => {
    if (!total) return;
    e.preventDefault?.();
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {}
    scrubBegin(posFrom(e));
  };
  const onWaveMove = (e: any) => scrubMove(posFrom(e));
  // телефон
  const touchPos = (e: any) => clamp01(e.nativeEvent.locationX / Math.max(1, waveW));
  const touchHandlers = {
    onStartShouldSetResponder: () => total > 0,
    onResponderTerminationRequest: () => false,
    onResponderGrant: (e: any) => scrubBegin(touchPos(e)),
    onResponderMove: (e: any) => scrubMove(touchPos(e)),
    onResponderRelease: scrubEnd,
    onResponderTerminate: scrubEnd,
  };
  const playedAt = (i: number) => !!total && i / Math.max(1, reviewBars.length) < pos / total;

  const liveBars = [...Array(Math.max(0, LIVE_BARS - levels.length)).fill(0), ...levels];
  const left = Math.max(0, MAX_VOICE_SEC - sec);
  const reviewBars = useMemo(() => review?.r.waveform || [], [review]);

  return (
    <View style={[styles.row, { paddingBottom: bottomInset + 8 }]}>
      <IconButton name="trash-outline" size={24} onPress={cancel} color={c.danger} box={46} accessibilityLabel={review ? "Удалить запись" : "Отменить запись"} />

      {!review ? (
        <View style={[styles.field, { backgroundColor: c.surfaceAlt, borderColor: c.glassBorder }]}>
          <Animated.View style={[styles.dot, { backgroundColor: c.danger, opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 0.25] }) }]} />
          <Text style={[styles.timer, { color: c.text }]}>{ready ? formatMinSec(sec) : "…"}</Text>
          <View style={styles.wave}>
            {liveBars.map((v, i) => (
              <View key={i} style={[styles.bar, { height: 3 + v * 22, backgroundColor: v > 0 ? c.accent : c.textMuted, opacity: v > 0 ? 1 : 0.35 }]} />
            ))}
          </View>
          {left <= 30 && <Text style={{ color: c.danger, fontSize: 12, fontWeight: "700", marginRight: 2 }}>{left} с</Text>}
          <IconButton name="stop-circle-outline" size={26} onPress={toReview} color={c.accent} box={36} accessibilityLabel="Остановить и прослушать" />
        </View>
      ) : (
        <View style={[styles.field, { backgroundColor: c.surfaceAlt, borderColor: c.glassBorder, paddingLeft: 6 }]}>
          <PressableScale onPress={toggle} scaleTo={0.9} style={[styles.play, { backgroundColor: c.accent }]} accessibilityLabel={playing ? "Пауза" : "Прослушать"}>
            <Ionicons name={playing ? "pause" : "play"} size={18} color="#fff" style={playing ? undefined : { marginLeft: 2 }} />
          </PressableScale>
          {Platform.OS === "web" &&
            React.createElement(
              "div",
              {
                role: "slider",
                "aria-label": "Перемотка записи",
                "aria-valuemin": 0,
                "aria-valuemax": Math.round(total),
                "aria-valuenow": Math.round(pos),
                onPointerDown: onWaveDown,
                onPointerMove: onWaveMove,
                onPointerUp: scrubEnd,
                onPointerCancel: scrubEnd,
                style: { flex: 1, minWidth: 0, height: 34, display: "flex", alignItems: "center", gap: 2, cursor: "pointer", touchAction: "none", userSelect: "none" },
              },
              reviewBars.map((v, i) =>
                React.createElement("div", {
                  key: i,
                  style: {
                    flex: 1,
                    maxWidth: 4,
                    minWidth: 2,
                    height: 4 + v * 22,
                    borderRadius: 2,
                    pointerEvents: "none",
                    background: playedAt(i) ? c.accent : c.textMuted,
                    opacity: playedAt(i) ? 1 : 0.5,
                  },
                })
              )
            )}
          {Platform.OS !== "web" && (
            <View style={styles.reviewWave} onLayout={(e) => setWaveW(e.nativeEvent.layout.width)} accessibilityLabel="Перемотка записи" {...touchHandlers}>
              {reviewBars.map((v, i) => (
                <View
                  key={i}
                  pointerEvents="none"
                  style={{ flex: 1, maxWidth: 4, minWidth: 2, height: 4 + v * 22, borderRadius: 2, backgroundColor: playedAt(i) ? c.accent : c.textMuted, opacity: playedAt(i) ? 1 : 0.5 }}
                />
              ))}
            </View>
          )}
          <Text style={[styles.timer, { color: c.text, minWidth: 40, textAlign: "right" }]}>{formatMinSec(pos > 0 ? pos : total)}</Text>
        </View>
      )}

      <PressableScale onPress={send} scaleTo={0.86} style={styles.sendWrap} accessibilityLabel="Отправить голосовое">
        <LinearGradient colors={c.outGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.send}>
          <Ionicons name="send" size={20} color="#fff" style={{ marginLeft: 3 }} />
        </LinearGradient>
      </PressableScale>
    </View>
  );
};

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", paddingHorizontal: 8, paddingTop: 8, gap: 8 },
  field: { flex: 1, flexDirection: "row", alignItems: "center", borderRadius: 24, borderWidth: 1, height: 46, paddingHorizontal: 14, gap: 10 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  timer: { fontSize: 16, fontWeight: "600", minWidth: 42, fontVariant: ["tabular-nums"] },
  wave: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: 2, height: 28, overflow: "hidden" },
  bar: { width: 3, borderRadius: 2 },
  reviewWave: { flex: 1, minWidth: 0, height: 34, flexDirection: "row", alignItems: "center", gap: 2 },
  play: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center" },
  sendWrap: { borderRadius: 23, boxShadow: "0 6px 20px rgba(124,92,255,0.55)" },
  send: { width: 46, height: 46, borderRadius: 23, alignItems: "center", justifyContent: "center", overflow: "hidden" },
});
