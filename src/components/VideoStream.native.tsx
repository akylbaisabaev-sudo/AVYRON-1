import React from "react";
import { View } from "react-native";
import type { RTCView as RTCViewType } from "react-native-webrtc";
import { callsSupported } from "../lib/webrtc";
import type { VideoStreamProps } from "./VideoStream.types";

/** Видео в звонке на телефоне рисует RTCView из react-native-webrtc; пакет подключаем, только если он есть в сборке. */
const RTCView: typeof RTCViewType | null = callsSupported ? (require("react-native-webrtc").RTCView as typeof RTCViewType) : null;

/**
 * Показывает видеопоток на телефоне. Звук собеседника играет сам, через соединение, — отдельный «проигрыватель» ему не нужен,
 * поэтому у потока без видео здесь только пустое место (ему же служит скрытый элемент в обычном звонке).
 */
export const VideoStream: React.FC<VideoStreamProps> = ({ stream, mirror, style, objectFit = "cover", overlay }) => {
  const hasVideo = !!stream && stream.getVideoTracks().length > 0;
  if (!RTCView || !stream || !hasVideo) return <View style={style} />;
  return (
    <View style={style}>
      <RTCView
        streamURL={(stream as any).toURL()}
        mirror={!!mirror}
        objectFit={objectFit}
        zOrder={overlay ? 1 : 0}
        style={{ width: "100%", height: "100%" }}
      />
    </View>
  );
};
