import React, { useState } from "react";
import { Image, Platform, Pressable, StyleProp, StyleSheet, Text, View, ViewStyle } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Attachment } from "../types";
import { useUpload } from "../lib/uploadStore";
import { formatFileSize } from "../lib/format";
import { formatMinSec } from "../lib/media";
import { UploadRing } from "./UploadRing";
import { useVideoPoster } from "../lib/videoPoster";

interface Props {
  att: Attachment;
  width: number;
  height: number;
  radius?: StyleProp<ViewStyle>;
  /** id сообщения — по нему берём прогресс отправки */
  messageId?: string;
  failed?: boolean;
  onOpen?: (att: Attachment) => void;
  onCancel?: () => void;
  onRetry?: () => void;
}

/**
 * Одно фото или видео в сообщении (и ячейка альбома).
 * Видео: первый кадр, длительность, кнопка «играть». Пока файл отправляется — кольцо с отменой;
 * не отправилось — кнопка «повторить».
 */
export const MediaTile: React.FC<Props> = ({ att, width, height, radius, messageId, failed, onOpen, onCancel, onRetry }) => {
  const up = useUpload(messageId || "");
  const item = up?.items[att.id];
  const uploading = !!item && !item.done;
  const isVideo = att.type === "video";
  const [dur, setDur] = useState(att.duration || 0);
  const [broken, setBroken] = useState(false);
  const small = Math.min(width, height) < 150;
  // на телефоне первый кадр видео делаем картинкой (в браузере его показывает сам <video>)
  const poster = useVideoPoster(att.url, isVideo && Platform.OS !== "web" && !broken);
  const pct = item && item.total ? item.loaded / item.total : 0;

  return (
    <Pressable
      onPress={() => (failed ? onRetry?.() : uploading ? undefined : onOpen?.(att))}
      accessibilityLabel={isVideo ? "Открыть видео" : "Открыть фото"}
      style={[{ width, height, overflow: "hidden", backgroundColor: "#0A0A12" }, radius]}
    >
      {broken ? (
        <View style={styles.center}>
          <Ionicons name={isVideo ? "videocam-off-outline" : "image-outline"} size={30} color="rgba(255,255,255,0.45)" />
        </View>
      ) : isVideo ? (
        Platform.OS === "web" ? (
          React.createElement("video", {
            // «#t=0.1» заставляет браузер показать первый кадр, не скачивая всё видео
            src: att.url ? `${att.url}#t=0.1` : undefined,
            preload: "metadata",
            muted: true,
            playsInline: true,
            onLoadedMetadata: (e: any) => {
              const d = e?.currentTarget?.duration;
              if (!att.duration && d && isFinite(d)) setDur(Math.round(d));
            },
            onError: () => setBroken(true),
            style: { position: "absolute", left: 0, top: 0, width: "100%", height: "100%", objectFit: "cover", pointerEvents: "none", display: "block" },
          })
        ) : poster ? (
          <Image source={{ uri: poster.uri }} style={StyleSheet.absoluteFill as any} resizeMode="cover" />
        ) : null
      ) : Platform.OS === "web" ? (
        React.createElement("img", {
          src: att.url,
          alt: "",
          draggable: false,
          onError: () => setBroken(true),
          style: { position: "absolute", left: 0, top: 0, width: "100%", height: "100%", objectFit: "cover", display: "block" },
        })
      ) : (
        <Image source={{ uri: att.url }} style={StyleSheet.absoluteFill as any} resizeMode="cover" onError={() => setBroken(true)} />
      )}

      {/* центр: отправка / повтор / «играть» */}
      <View pointerEvents="box-none" style={styles.center}>
        {uploading ? (
          <UploadRing progress={pct} size={small ? 40 : 52} onCancel={onCancel} />
        ) : failed ? (
          <View style={[styles.round, { width: small ? 40 : 52, height: small ? 40 : 52 }]}>
            <Ionicons name="refresh" size={small ? 20 : 26} color="#fff" />
          </View>
        ) : isVideo ? (
          <View style={[styles.round, styles.play, { width: small ? 40 : 56, height: small ? 40 : 56 }]}>
            <Ionicons name="play" size={small ? 20 : 28} color="#fff" style={{ marginLeft: 3 }} />
          </View>
        ) : null}
      </View>

      {/* подпись снизу: длительность видео или «передано из» */}
      {(uploading || (isVideo && !!dur)) && (
        <View style={styles.badge}>
          {isVideo && <Ionicons name="videocam" size={12} color="#fff" />}
          <Text style={styles.badgeText}>
            {uploading ? (item!.total ? `${formatFileSize(item!.loaded) || "0 Б"} из ${formatFileSize(item!.total)}` : "Отправка…") : formatMinSec(dur)}
          </Text>
        </View>
      )}
    </Pressable>
  );
};

const styles = StyleSheet.create({
  center: { position: "absolute", left: 0, top: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center" },
  round: { borderRadius: 30, backgroundColor: "rgba(10,10,18,0.55)", alignItems: "center", justifyContent: "center" },
  play: { borderWidth: 2, borderColor: "rgba(255,255,255,0.75)" },
  badge: {
    position: "absolute",
    left: 7,
    bottom: 7,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "rgba(10,10,18,0.62)",
    borderRadius: 10,
    paddingHorizontal: 7,
    paddingVertical: 3,
  },
  badgeText: { color: "#fff", fontSize: 11.5, fontWeight: "600", fontVariant: ["tabular-nums"] },
});
