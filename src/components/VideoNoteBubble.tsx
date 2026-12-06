import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Attachment } from "../types";
import { useTheme } from "../theme/ThemeContext";
import { useUpload } from "../lib/uploadStore";
import { formatMinSec } from "../lib/media";
import { hapticTap } from "../lib/haptics";
import { formatFileSize } from "../lib/format";
import { UploadRing } from "./UploadRing";
import { ArcRing } from "./ArcRing";
import { VideoSurface, VideoSurfaceHandle } from "./VideoSurface";
import { useVideoPoster } from "../lib/videoPoster";

/** Играет один кружок за раз: новый останавливает прежний. */
let active: { h: VideoSurfaceHandle; stop: () => void } | null = null;

interface Props {
  att: Attachment;
  size: number;
  /** id сообщения — по нему берём прогресс отправки */
  messageId?: string;
  failed?: boolean;
  /** режим выделения сообщений: нажатие выделяет, а не играет */
  selectMode?: boolean;
  onSelect?: () => void;
  onCancel?: () => void;
  onRetry?: () => void;
}

/**
 * Видео-кружок в ленте: круглое видео, нажатие — играть со звуком / пауза.
 * Пока играет, вокруг идёт кольцо прогресса, а сверху показывается сколько осталось.
 */
export const VideoNoteBubble: React.FC<Props> = ({ att, size, messageId, failed, selectMode, onSelect, onCancel, onRetry }) => {
  const { c } = useTheme();
  const up = useUpload(messageId || "");
  const item = up?.items[att.id];
  const uploading = !!item && !item.done;
  const pct = item && item.total ? item.loaded / item.total : 0;
  const elRef = useRef<VideoSurfaceHandle>(null);
  const [playing, setPlaying] = useState(false);
  const [pos, setPos] = useState(0);
  const [dur, setDur] = useState(att.duration || 0);
  const [broken, setBroken] = useState(false);
  /** нажали «играть», но видео ещё не пошло (качается) */
  const [starting, setStarting] = useState(false);
  /** первый кадр: виден, пока кружок не играл */
  const poster = useVideoPoster(att.url, !broken);
  const lastTap = useRef(0);
  const inset = 4;

  // выбросили из ленты (прокрутили, удалили) — не оставляем звук играть
  useEffect(
    () => () => {
      if (active && active.h === elRef.current) active = null;
      try {
        elRef.current?.pause();
      } catch {}
    },
    []
  );

  const toggle = () => {
    if (selectMode) return onSelect?.();
    if (failed) return onRetry?.();
    if (uploading) return;
    // Второе нажатие сразу вслед за первым (двойной тап) пропускаем: оно только мешало плееру запуститься.
    const now = Date.now();
    if (now - lastTap.current < 400) return;
    lastTap.current = now;
    hapticTap();
    const h = elRef.current;
    if (!h) return;
    try {
      if (playing || starting) {
        h.pause();
        setStarting(false);
        return;
      }
      if (active && active.h !== h) active.stop();
      h.setMuted(false);
      active = {
        h,
        stop: () => {
          try {
            h.pause();
          } catch {}
        },
      };
      setStarting(true);
      h.play().catch(() => {
        setStarting(false);
        setPlaying(false);
      });
    } catch {
      setStarting(false);
      setPlaying(false);
    }
  };

  const left = Math.max(0, dur - pos);
  return (
    <Pressable
      onPress={toggle}
      accessibilityRole="button"
      accessibilityLabel={failed ? "Кружок не отправлен, нажмите, чтобы повторить" : playing ? "Поставить кружок на паузу" : "Воспроизвести кружок"}
      style={{ width: size, height: size }}
    >
      <View style={[styles.circle, { left: inset, top: inset, width: size - inset * 2, height: size - inset * 2, borderRadius: size }]}>
        {broken ? (
          <Ionicons name="videocam-off-outline" size={34} color="rgba(255,255,255,0.5)" />
        ) : (
          <VideoSurface
            ref={elRef}
            uri={att.url}
            lazy
            muted
            onDuration={(d) => {
              if (!att.duration) setDur(Math.round(d));
            }}
            onPlay={() => {
              setPlaying(true);
              setStarting(false);
            }}
            onPause={() => setPlaying(false)}
            onEnded={() => {
              setPlaying(false);
              setStarting(false);
              setPos(0);
              elRef.current?.seek(0);
              if (active && active.h === elRef.current) active = null;
            }}
            onTime={setPos}
            onError={() => {
              setStarting(false);
              setBroken(true);
            }}
          />
        )}
        {/* первый кадр поверх видео: пока оно не пошло, вместо пустого тёмного круга видно, что в кружке */}
        {!broken && !!poster && pos === 0 && <Image source={{ uri: poster.uri }} style={StyleSheet.absoluteFill as any} resizeMode="cover" />}
      </View>

      {/* кольцо: рамка круга, а при просмотре — ход воспроизведения */}
      <ArcRing size={size} progress={playing || pos > 0 ? pos / Math.max(0.1, dur) : 0} thickness={3} color={c.accent} track="rgba(255,255,255,0.0)" smooth />

      <View pointerEvents="box-none" style={styles.center}>
        {uploading ? (
          <UploadRing progress={pct} size={52} onCancel={onCancel} />
        ) : failed ? (
          <View style={styles.round}>
            <Ionicons name="refresh" size={26} color="#fff" />
          </View>
        ) : broken ? null : starting && !playing ? (
          <View style={styles.round}>
            <ActivityIndicator color="#fff" />
          </View>
        ) : !playing ? (
          <View style={[styles.round, styles.play]}>
            <Ionicons name="play" size={26} color="#fff" style={{ marginLeft: 3 }} />
          </View>
        ) : null}
      </View>

      {broken && (
        <Text style={styles.brokenText} numberOfLines={2}>
          Кружок недоступен
        </Text>
      )}

      {/* сверху: сколько осталось (или вся длина) либо ход отправки */}
      {(uploading || !!dur) && !broken && (
        <View style={styles.top} pointerEvents="none">
          <Ionicons name={playing ? "volume-high" : "videocam"} size={11} color="#fff" />
          <Text style={styles.topText}>
            {uploading ? (item!.total ? `${formatFileSize(item!.loaded) || "0 Б"} из ${formatFileSize(item!.total)}` : "Отправка…") : formatMinSec(playing || pos > 0 ? Math.ceil(left) : dur)}
          </Text>
        </View>
      )}
    </Pressable>
  );
};

const styles = StyleSheet.create({
  center: { position: "absolute", left: 0, top: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center" },
  round: { width: 52, height: 52, borderRadius: 26, backgroundColor: "rgba(10,10,18,0.55)", alignItems: "center", justifyContent: "center" },
  play: { borderWidth: 2, borderColor: "rgba(255,255,255,0.75)" },
  circle: { position: "absolute", overflow: "hidden", backgroundColor: "#0A0A12", alignItems: "center", justifyContent: "center" },
  brokenText: { position: "absolute", left: 0, right: 0, bottom: "28%", textAlign: "center", color: "rgba(255,255,255,0.7)", fontSize: 12.5, paddingHorizontal: 24 },
  top: {
    position: "absolute",
    top: 10,
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "rgba(10,10,18,0.62)",
    borderRadius: 10,
    paddingHorizontal: 7,
    paddingVertical: 3,
  },
  topText: { color: "#fff", fontSize: 11.5, fontWeight: "600", fontVariant: ["tabular-nums"] as any },
});
