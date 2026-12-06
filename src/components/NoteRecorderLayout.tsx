import React from "react";
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "../theme/ThemeContext";
import { IconButton } from "./IconButton";
import { PressableScale } from "./PressableScale";
import { ArcRing } from "./ArcRing";
import { formatMinSec } from "../lib/media";
import { MAX_NOTE_SEC } from "../lib/videoNoteCommon";

export type NotePhase = "starting" | "ready" | "recording" | "review";

interface Props {
  phase: NotePhase;
  /** сколько секунд записано */
  elapsed: number;
  /** положение просмотра, секунды */
  playPos: number;
  /** длина записанного кружка, секунды */
  resultDuration: number;
  playing: boolean;
  stopping: boolean;
  /** есть вторая камера — показать кнопку переключения */
  canSwitchCamera: boolean;
  /** то, что показывается в круге: живая камера или просмотр записи */
  children: React.ReactNode;
  onTapCircle: () => void;
  onToggleRecord: () => void;
  onRetake: () => void;
  onSend: () => void;
  onCancel: () => void;
  onSwitchCamera: () => void;
}

/**
 * Окно записи видео-кружка: круг с живым предпросмотром, красная кнопка (старт/стоп, до минуты),
 * потом просмотр записи: переснять или отправить. Одинаково выглядит в браузере и на телефоне;
 * саму камеру и запись подставляют VideoNoteRecorder.tsx (браузер) и VideoNoteRecorder.native.tsx (телефон).
 */
export const NoteRecorderLayout: React.FC<Props> = ({
  phase,
  elapsed,
  playPos,
  resultDuration,
  playing,
  stopping,
  canSwitchCamera,
  children,
  onTapCircle,
  onToggleRecord,
  onRetake,
  onSend,
  onCancel,
  onSwitchCamera,
}) => {
  const { c } = useTheme();
  const { width, height } = useWindowDimensions();
  const size = Math.max(200, Math.min(340, width - 48, height - 320));

  const recording = phase === "recording";
  const review = phase === "review";
  const ringProgress = recording ? elapsed / MAX_NOTE_SEC : review ? playPos / Math.max(0.1, resultDuration) : 0;
  const pad = 6;
  const inner = size - pad * 2;

  const hint = recording
    ? ""
    : review
      ? "Нажмите на кружок, чтобы поставить на паузу"
      : phase === "ready"
        ? "Нажмите на красную кнопку, чтобы начать запись. До 1 минуты"
        : "Включаем камеру…";

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onCancel} statusBarTranslucent>
      <View style={styles.root}>
        <View style={{ alignItems: "center" }}>
          <View style={{ width: size, height: size }}>
            <Pressable
              onPress={review ? onTapCircle : undefined}
              disabled={!review}
              accessibilityLabel={review ? (playing ? "Поставить на паузу" : "Воспроизвести") : undefined}
              style={[styles.circle, { left: pad, top: pad, width: inner, height: inner, borderRadius: inner }]}
            >
              {children}
            </Pressable>
            <ArcRing size={size} progress={ringProgress} thickness={4} color={recording ? "#EF4444" : c.accent} smooth />
            {phase === "starting" && (
              <View style={styles.wait} pointerEvents="none">
                <ActivityIndicator color="#fff" />
              </View>
            )}
            {review && !playing && (
              <View style={styles.wait} pointerEvents="none">
                <View style={styles.playBadge}>
                  <Ionicons name="play" size={30} color="#fff" style={{ marginLeft: 3 }} />
                </View>
              </View>
            )}
          </View>

          <View style={styles.infoRow}>
            {recording ? (
              <>
                <View style={styles.recDot} />
                <Text style={styles.time}>
                  {formatMinSec(Math.floor(elapsed))} / {formatMinSec(MAX_NOTE_SEC)}
                </Text>
              </>
            ) : review ? (
              <Text style={styles.time}>{formatMinSec(Math.max(1, Math.round(resultDuration)))}</Text>
            ) : null}
          </View>
          <Text style={[styles.hint, { minHeight: 20 }]}>{hint}</Text>

          <View style={[styles.controls, { width: Math.min(size + 40, 380) }]}>
            <View style={styles.side}>
              {review ? (
                <IconButton name="refresh" size={26} color="#fff" box={52} style={styles.sideBtn} onPress={onRetake} accessibilityLabel="Переснять" />
              ) : (
                <IconButton name="close" size={26} color="#fff" box={52} style={styles.sideBtn} onPress={onCancel} accessibilityLabel="Отмена" shortcut="escape" />
              )}
            </View>

            {review ? (
              <PressableScale onPress={onSend} scaleTo={0.9} accessibilityLabel="Отправить кружок" tooltip="Отправить" tooltipShortcut="enter" style={[styles.main, { backgroundColor: c.accent }]}>
                <Ionicons name="send" size={28} color="#fff" style={{ marginLeft: 3 }} />
              </PressableScale>
            ) : (
              <PressableScale
                onPress={onToggleRecord}
                scaleTo={0.92}
                disabled={phase === "starting" || stopping}
                accessibilityLabel={recording ? "Остановить запись" : "Начать запись"}
                tooltip={recording ? "Остановить запись" : "Начать запись"}
                tooltipShortcut="enter"
                style={[styles.main, styles.mainRec, (phase === "starting" || stopping) && { opacity: 0.45 }]}
              >
                <View style={recording ? styles.stopSq : styles.recCircle} />
              </PressableScale>
            )}

            <View style={styles.side}>
              {review ? (
                <IconButton name="close" size={26} color="#fff" box={52} style={styles.sideBtn} onPress={onCancel} accessibilityLabel="Отмена" shortcut="escape" />
              ) : phase === "ready" && canSwitchCamera ? (
                <IconButton name="camera-reverse-outline" size={26} color="#fff" box={52} style={styles.sideBtn} onPress={onSwitchCamera} accessibilityLabel="Переключить камеру" />
              ) : null}
            </View>
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "rgba(4,4,10,0.9)", alignItems: "center", justifyContent: "center" },
  circle: { position: "absolute", overflow: "hidden", backgroundColor: "#0A0A12" },
  wait: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0, alignItems: "center", justifyContent: "center" },
  playBadge: { width: 72, height: 72, borderRadius: 36, backgroundColor: "rgba(0,0,0,0.45)", alignItems: "center", justifyContent: "center" },
  infoRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", height: 30, marginTop: 14 },
  recDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: "#EF4444", marginRight: 8 },
  time: { color: "#fff", fontSize: 16, fontWeight: "700", fontVariant: ["tabular-nums"] as any },
  hint: { color: "rgba(255,255,255,0.7)", fontSize: 13.5, textAlign: "center", paddingHorizontal: 24 },
  controls: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 22 },
  side: { width: 56, alignItems: "center" },
  sideBtn: { backgroundColor: "rgba(255,255,255,0.14)" },
  main: { width: 76, height: 76, borderRadius: 38, alignItems: "center", justifyContent: "center" },
  mainRec: { borderWidth: 4, borderColor: "#fff" },
  recCircle: { width: 56, height: 56, borderRadius: 28, backgroundColor: "#EF4444" },
  stopSq: { width: 28, height: 28, borderRadius: 7, backgroundColor: "#EF4444" },
});
