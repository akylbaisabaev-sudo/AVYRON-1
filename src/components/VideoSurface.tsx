import React, { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import { StyleSheet, View } from "react-native";
import type { VideoSurfaceHandle, VideoSurfaceProps } from "./VideoSurface.types";

export type { VideoSurfaceHandle, VideoSurfaceProps };

/**
 * Видео в рамке. В браузере это обычный элемент <video>: react-native-web рисует всё в DOM, поэтому его можно вставить напрямую.
 * На телефоне то же самое делает VideoSurface.native.tsx (expo-video) с теми же свойствами.
 */
export const VideoSurface = forwardRef<VideoSurfaceHandle, VideoSurfaceProps>(
  ({ uri, fit = "cover", muted, loop, autoPlay, controls, poster, lazy, mirror, style, onPlay, onPause, onEnded, onTime, onDuration, onError }, ref) => {
    const el = useRef<any>(null);

    useImperativeHandle(
      ref,
      () => ({
        play: () => el.current?.play?.() ?? Promise.resolve(),
        pause: () => el.current?.pause?.(),
        get paused() {
          return el.current ? !!el.current.paused : true;
        },
        seek: (t: number) => {
          try {
            if (el.current) el.current.currentTime = t;
          } catch {}
        },
        setMuted: (m: boolean) => {
          if (el.current) el.current.muted = m;
        },
      }),
      []
    );

    // Автозапуск: сначала со звуком, а если браузер его не разрешает — без звука, лишь бы видео пошло.
    useEffect(() => {
      const v = el.current;
      if (!autoPlay || !uri || !v?.play) return;
      v.play()?.catch?.(() => {
        v.muted = true;
        v.play()?.catch?.(() => {});
      });
    }, [autoPlay, uri]);

    return (
      <View style={[StyleSheet.absoluteFill, style]} pointerEvents={controls ? "auto" : "none"}>
        {React.createElement("video", {
          ref: el,
          // «#t=0.1» заставляет браузер показать первый кадр, не скачивая всё видео
          src: uri ? (lazy ? `${uri}#t=0.1` : uri) : undefined,
          poster,
          preload: lazy ? "metadata" : "auto",
          muted: !!muted,
          loop: !!loop,
          controls: !!controls,
          playsInline: true,
          onLoadedMetadata: (e: any) => {
            const d = e?.currentTarget?.duration;
            if (d && isFinite(d)) onDuration?.(d);
          },
          onPlay: () => onPlay?.(),
          onPause: () => onPause?.(),
          onEnded: () => onEnded?.(),
          onTimeUpdate: (e: any) => onTime?.(e.currentTarget.currentTime || 0),
          onError: () => onError?.(),
          style: {
            width: "100%",
            height: "100%",
            objectFit: fit,
            display: "block",
            background: "transparent",
            transform: mirror ? "scaleX(-1)" : undefined,
          },
        })}
      </View>
    );
  }
);
