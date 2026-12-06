import React, { useEffect, useRef } from "react";
import { View } from "react-native";
import type { VideoStreamProps } from "./VideoStream.types";

/**
 * Показывает видеопоток. На вебе это обычный элемент <video>:
 * react-native-web рисует всё в DOM, поэтому его можно вставить напрямую.
 * На телефоне то же делает VideoStream.native.tsx.
 */
export const VideoStream: React.FC<VideoStreamProps> = ({ stream, muted, mirror, style, objectFit = "cover" }) => {
  const ref = useRef<any>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (el.srcObject !== stream) {
      el.srcObject = stream || null;
    }
    if (stream) {
      const play = el.play?.();
      if (play?.catch) play.catch(() => {});
    }
  }, [stream]);

  return (
    <View style={style}>
      {React.createElement("video", {
        ref,
        autoPlay: true,
        playsInline: true,
        muted: !!muted,
        style: {
          width: "100%",
          height: "100%",
          objectFit,
          transform: mirror ? "scaleX(-1)" : undefined,
          display: "block",
          backgroundColor: "transparent",
        },
      })}
    </View>
  );
};
