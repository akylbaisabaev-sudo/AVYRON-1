import React, { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { NoteRecorderLayout, NotePhase } from "./NoteRecorderLayout";
import { VideoSurface, VideoSurfaceHandle } from "./VideoSurface";
import { useHotkey } from "../lib/hotkeys";
import { hapticImpact, hapticTap } from "../lib/haptics";
import { MAX_NOTE_SEC, MIN_NOTE_SEC, NoteRecorder, NoteResult, openNoteStream, stopStream } from "../lib/videoNote";

interface Props {
  visible: boolean;
  onClose: () => void;
  onDone: (r: NoteResult) => void;
  onError: (msg: string) => void;
}

/**
 * Запись видео-кружка в браузере: камера и микрофон через getUserMedia, запись через MediaRecorder.
 * Окно и кнопки общие с телефоном — NoteRecorderLayout; на телефоне вместо этого файла работает VideoNoteRecorder.native.tsx.
 */
export const VideoNoteRecorder: React.FC<Props> = ({ visible, onClose, onDone, onError }) => {
  const [phase, setPhase] = useState<NotePhase>("starting");
  const [elapsed, setElapsed] = useState(0);
  const [devices, setDevices] = useState<string[]>([]);
  const [deviceIdx, setDeviceIdx] = useState(0);
  const [result, setResult] = useState<(NoteResult & { url: string }) | null>(null);
  const [playing, setPlaying] = useState(false);
  const [playPos, setPlayPos] = useState(0);
  const [stopping, setStopping] = useState(false);

  const liveRef = useRef<any>(null);
  const reviewRef = useRef<VideoSurfaceHandle>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recRef = useRef<NoteRecorder | null>(null);
  const cb = useRef({ onClose, onDone, onError });
  cb.current = { onClose, onDone, onError };
  const shown = useRef(visible);
  shown.current = visible;

  const releaseCamera = () => {
    stopStream(streamRef.current);
    streamRef.current = null;
  };

  // камера включается при открытии, после «переснять» и при смене устройства
  useEffect(() => {
    if (!visible || phase !== "starting") return;
    let dead = false;
    (async () => {
      try {
        const stream = await openNoteStream(devices[deviceIdx]);
        if (dead) {
          stopStream(stream);
          return;
        }
        releaseCamera();
        streamRef.current = stream;
        const el = liveRef.current;
        if (el) {
          el.srcObject = stream;
          await el.play().catch(() => {});
        }
        setPhase("ready");
      } catch (err: any) {
        if (dead) return;
        cb.current.onError(err?.message || "Не удалось включить камеру");
        cb.current.onClose();
      }
    })();
    return () => {
      dead = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, phase, deviceIdx]);

  // число камер известно только после разрешения доступа: считаем, когда камера уже включилась
  useEffect(() => {
    if (phase !== "ready" || devices.length) return;
    let dead = false;
    (globalThis as any).navigator.mediaDevices
      .enumerateDevices()
      .then((all: any[]) => {
        const cams = all.filter((d) => d.kind === "videoinput").map((d) => d.deviceId as string);
        if (!dead && cams.length > 1) setDevices(cams);
      })
      .catch(() => {});
    return () => {
      dead = true;
    };
  }, [phase, devices.length]);

  // окно закрыли — всё выключаем и готовимся к следующему разу
  useEffect(() => {
    if (visible) return;
    recRef.current?.cancel();
    recRef.current = null;
    releaseCamera();
    setResult((r) => {
      if (r) URL.revokeObjectURL(r.url);
      return null;
    });
    setPhase("starting");
    setElapsed(0);
    setDevices([]);
    setDeviceIdx(0);
    setPlaying(false);
    setPlayPos(0);
    setStopping(false);
  }, [visible]);

  useEffect(
    () => () => {
      recRef.current?.cancel();
      releaseCamera();
    },
    []
  );

  // запись просмотра: сразу играем со звуком (мы внутри нажатия «стоп», браузер это разрешает)
  useEffect(() => {
    if (phase !== "review") return;
    setPlayPos(0);
    reviewRef.current?.play().catch(() => setPlaying(false));
  }, [phase, result?.url]);

  const startRec = () => {
    const el = liveRef.current;
    const stream = streamRef.current;
    if (phase !== "ready" || !el || !stream) return;
    try {
      const r = new NoteRecorder(stream, el, {
        maxSeconds: MAX_NOTE_SEC,
        onTick: setElapsed,
        onLimit: () => stopRecRef.current(),
      });
      r.start();
      recRef.current = r;
      setElapsed(0);
      setPhase("recording");
      hapticImpact();
    } catch (err: any) {
      cb.current.onError(err?.message || "Не удалось начать запись");
      cb.current.onClose();
    }
  };

  const stopRec = async () => {
    const r = recRef.current;
    if (!r || stopping) return;
    setStopping(true);
    try {
      const res = await r.stop();
      recRef.current = null;
      releaseCamera();
      // пока запись дописывалась, окно закрыли — результат уже никому не нужен
      if (!shown.current) return;
      if (res.duration < MIN_NOTE_SEC) {
        cb.current.onError("Слишком короткий кружок — запишите хотя бы секунду");
        setPhase("starting");
        return;
      }
      setResult({ ...res, url: URL.createObjectURL(res.blob) });
      setPhase("review");
      hapticTap();
    } catch (err: any) {
      recRef.current = null;
      releaseCamera();
      cb.current.onError(err?.message || "Не удалось сохранить запись");
      setPhase("starting");
    } finally {
      setStopping(false);
    }
  };
  const stopRecRef = useRef(stopRec);
  stopRecRef.current = stopRec;

  const retake = () => {
    hapticTap();
    setResult((r) => {
      if (r) URL.revokeObjectURL(r.url);
      return null;
    });
    setPlaying(false);
    setPhase("starting");
  };

  const cancel = () => {
    recRef.current?.cancel();
    recRef.current = null;
    cb.current.onClose();
  };

  const send = () => {
    if (!result) return;
    hapticImpact();
    cb.current.onDone(result);
    cb.current.onClose();
  };

  const togglePlay = () => {
    const h = reviewRef.current;
    if (!h) return;
    if (h.paused) h.play().catch(() => {});
    else h.pause();
  };

  // Esc — закрыть, Enter — главное действие (снять / стоп / отправить)
  useHotkey("escape", cancel, { enabled: visible, allowInInput: true });
  useHotkey(
    "enter",
    () => {
      if (phase === "ready") startRec();
      else if (phase === "recording") void stopRec();
      else if (phase === "review") send();
      else return false;
    },
    { enabled: visible, allowInInput: true }
  );

  if (!visible) return null;

  return (
    <NoteRecorderLayout
      phase={phase}
      elapsed={elapsed}
      playPos={playPos}
      resultDuration={result?.duration || 0}
      playing={playing}
      stopping={stopping}
      canSwitchCamera={devices.length > 1}
      onTapCircle={togglePlay}
      onToggleRecord={phase === "recording" ? () => void stopRec() : startRec}
      onRetake={retake}
      onSend={send}
      onCancel={cancel}
      onSwitchCamera={() => {
        setDeviceIdx((i) => (i + 1) % devices.length);
        setPhase("starting");
      }}
    >
      {phase === "review" && result ? (
        <VideoSurface key={result.url} ref={reviewRef} uri={result.url} loop autoPlay onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onTime={setPlayPos} />
      ) : (
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
          {React.createElement("video", {
            ref: liveRef,
            muted: true,
            playsInline: true,
            autoPlay: true,
            // зеркало, как в зеркале: так привычнее наводиться. В записи кадр не отражён.
            style: { width: "100%", height: "100%", objectFit: "cover", display: "block", transform: "scaleX(-1)", opacity: phase === "starting" ? 0 : 1 },
          })}
        </View>
      )}
    </NoteRecorderLayout>
  );
};
