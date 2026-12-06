import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useVideoPlayer, VideoView } from "expo-video";
import type { VideoSurfaceHandle, VideoSurfaceProps } from "./VideoSurface.types";

export type { VideoSurfaceHandle, VideoSurfaceProps };

/**
 * Сам плеер. Живёт, пока показывается видео с одним адресом: сменился адрес — компонент создаётся заново (key),
 * поэтому плеер никогда не подменяется «на ходу». Раньше при первом запуске ленивого видео плеер подменялся,
 * а быстрое второе нажатие обращалось к уже закрытому, и приложение падало в пустой экран.
 */
const NativePlayer = forwardRef<VideoSurfaceHandle, VideoSurfaceProps>(
  ({ uri, fit = "cover", muted, loop, autoPlay, controls, mirror, style, onPlay, onPause, onEnded, onTime, onDuration, onError }, ref) => {
    const wantPlay = useRef(!!autoPlay);
    /** дошли до конца: следующий play() должен начать сначала */
    const finished = useRef(false);
    const cb = useRef({ onPlay, onPause, onEnded, onTime, onDuration, onError });
    cb.current = { onPlay, onPause, onEnded, onTime, onDuration, onError };

    const player = useVideoPlayer(uri || null, (p) => {
      p.loop = !!loop;
      p.muted = !!muted;
      p.timeUpdateEventInterval = 0.1;
    });

    useEffect(() => {
      try {
        player.muted = !!muted;
        player.loop = !!loop;
      } catch {}
    }, [player, muted, loop]);

    useEffect(() => {
      const startIfWanted = () => {
        if (!wantPlay.current) return;
        wantPlay.current = false;
        try {
          player.play();
        } catch {}
      };
      const subs = [
        player.addListener("playingChange", ({ isPlaying }) => (isPlaying ? cb.current.onPlay?.() : cb.current.onPause?.())),
        player.addListener("playToEnd", () => {
          finished.current = true;
          cb.current.onEnded?.();
        }),
        player.addListener("timeUpdate", ({ currentTime }) => cb.current.onTime?.(currentTime)),
        player.addListener("sourceLoad", ({ duration }) => {
          if (duration && isFinite(duration)) cb.current.onDuration?.(duration);
        }),
        player.addListener("statusChange", ({ status }) => {
          if (status === "error") cb.current.onError?.();
          else if (status === "readyToPlay") startIfWanted();
        }),
      ];
      // видео могло стать готовым до того, как мы подписались
      try {
        if (player.status === "readyToPlay") startIfWanted();
      } catch {}
      return () => subs.forEach((s) => {
        try {
          s.remove();
        } catch {}
      });
    }, [player]);

    useImperativeHandle(
      ref,
      () => ({
        play: async () => {
          try {
            if (finished.current) {
              finished.current = false;
              player.replay();
            } else if (player.status === "readyToPlay") player.play();
            else wantPlay.current = true;
          } catch {
            wantPlay.current = false;
          }
        },
        pause: () => {
          wantPlay.current = false;
          try {
            player.pause();
          } catch {}
        },
        get paused() {
          try {
            return !player.playing;
          } catch {
            return true;
          }
        },
        seek: (t: number) => {
          try {
            player.currentTime = Math.max(0, t);
          } catch {}
        },
        setMuted: (m: boolean) => {
          try {
            player.muted = m;
          } catch {}
        },
      }),
      [player]
    );

    return (
      <View style={[StyleSheet.absoluteFill, style]} pointerEvents={controls ? "auto" : "none"}>
        <VideoView
          player={player}
          contentFit={fit}
          nativeControls={!!controls}
          allowsPictureInPicture={false}
          style={[StyleSheet.absoluteFill, mirror ? { transform: [{ scaleX: -1 }] } : null]}
        />
      </View>
    );
  }
);

/** Видео в рамке на телефоне (в браузере то же рисует VideoSurface.tsx). */
export const VideoSurface = forwardRef<VideoSurfaceHandle, VideoSurfaceProps>((props, ref) => {
  const { uri, lazy, autoPlay, muted, style, onPlay } = props;
  // ленивое видео получает плеер только после первого play(): так лента с десятками кружков не заводит десятки плееров
  const [armed, setArmed] = useState(!lazy);
  const inner = useRef<VideoSurfaceHandle>(null);
  /** play() позвали до того, как завели плеер: запустим сразу, как он появится */
  const playLater = useRef(false);
  /** звук, выбранный снаружи (setMuted) до появления плеера */
  const mutedNow = useRef<boolean | undefined>(undefined);

  // Внешний «пульт» один на всё время жизни компонента: он не меняется, даже когда внутри заводится плеер.
  useImperativeHandle(
    ref,
    () => ({
      play: async () => {
        const h = inner.current;
        if (!h) {
          playLater.current = true;
          setArmed(true);
          return;
        }
        await h.play();
      },
      pause: () => {
        playLater.current = false;
        try {
          inner.current?.pause();
        } catch {}
      },
      get paused() {
        return inner.current ? inner.current.paused : true;
      },
      seek: (t: number) => {
        try {
          inner.current?.seek(t);
        } catch {}
      },
      setMuted: (m: boolean) => {
        mutedNow.current = m;
        try {
          inner.current?.setMuted(m);
        } catch {}
      },
    }),
    []
  );

  if (!armed || !uri) return <View style={[StyleSheet.absoluteFill, style]} pointerEvents="none" />;

  return (
    <NativePlayer
      key={uri}
      ref={inner}
      {...props}
      autoPlay={autoPlay || playLater.current}
      muted={mutedNow.current ?? muted}
      onPlay={() => {
        playLater.current = false;
        onPlay?.();
      }}
    />
  );
});
