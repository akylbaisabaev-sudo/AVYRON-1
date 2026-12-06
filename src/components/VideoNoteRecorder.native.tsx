import React, { useEffect, useRef, useState } from "react";
import { Linking, StyleSheet, View } from "react-native";
import { Camera, CameraView } from "expo-camera";
import { NoteRecorderLayout, NotePhase } from "./NoteRecorderLayout";
import { VideoSurface, VideoSurfaceHandle } from "./VideoSurface";
import { hapticImpact, hapticTap } from "../lib/haptics";
import { MAX_NOTE_SEC, MIN_NOTE_SEC, NOTE_PX, NoteResult } from "../lib/videoNoteCommon";

interface Props {
  visible: boolean;
  onClose: () => void;
  onDone: (r: NoteResult) => void;
  onError: (msg: string) => void;
}

const NO_ACCESS = "Нет доступа к камере или микрофону. Разрешите их в настройках телефона: Приложения → AVYRON → Разрешения.";

/**
 * Запись видео-кружка на телефоне: камера и микрофон через expo-camera.
 * Окно и кнопки общие с браузером — NoteRecorderLayout; в кадре-круге видна середина картинки камеры.
 */
export const VideoNoteRecorder: React.FC<Props> = ({ visible, onClose, onDone, onError }) => {
  const [phase, setPhase] = useState<NotePhase>("starting");
  const [elapsed, setElapsed] = useState(0);
  const [front, setFront] = useState(true);
  const [stopping, setStopping] = useState(false);
  const [result, setResult] = useState<{ uri: string; duration: number } | null>(null);
  const [playing, setPlaying] = useState(false);
  const [playPos, setPlayPos] = useState(0);
  const [granted, setGranted] = useState(false);

  const camRef = useRef<CameraView>(null);
  const reviewRef = useRef<VideoSurfaceHandle>(null);
  const startedAt = useRef(0);
  const tick = useRef<ReturnType<typeof setInterval> | null>(null);
  /** запись бросили (отмена, окно закрыли): готовый файл никому не нужен */
  const discard = useRef(false);
  const cb = useRef({ onClose, onDone, onError });
  cb.current = { onClose, onDone, onError };

  const stopTick = () => {
    if (tick.current) clearInterval(tick.current);
    tick.current = null;
  };

  // при открытии окна просим доступ к камере и микрофону
  useEffect(() => {
    if (!visible) return;
    let dead = false;
    (async () => {
      try {
        const cam = await Camera.requestCameraPermissionsAsync();
        const mic = await Camera.requestMicrophonePermissionsAsync();
        if (dead) return;
        if (!cam.granted || !mic.granted) {
          cb.current.onError(NO_ACCESS);
          // если система больше не спрашивает, ведём человека в настройки
          if (!cam.canAskAgain || !mic.canAskAgain) Linking.openSettings().catch(() => {});
          cb.current.onClose();
          return;
        }
        setGranted(true);
      } catch (err: any) {
        if (dead) return;
        cb.current.onError(err?.message || "Не удалось включить камеру");
        cb.current.onClose();
      }
    })();
    return () => {
      dead = true;
    };
  }, [visible]);

  // окно закрыли — всё выключаем и готовимся к следующему разу
  useEffect(() => {
    if (visible) return;
    discard.current = true;
    stopTick();
    try {
      camRef.current?.stopRecording();
    } catch {}
    setPhase("starting");
    setElapsed(0);
    setFront(true);
    setStopping(false);
    setResult(null);
    setPlaying(false);
    setPlayPos(0);
    setGranted(false);
  }, [visible]);

  useEffect(
    () => () => {
      discard.current = true;
      stopTick();
    },
    []
  );

  const startRec = async () => {
    const cam = camRef.current;
    if (phase !== "ready" || !cam) return;
    discard.current = false;
    setElapsed(0);
    setPhase("recording");
    hapticImpact();
    startedAt.current = Date.now();
    tick.current = setInterval(() => setElapsed(Math.min((Date.now() - startedAt.current) / 1000, MAX_NOTE_SEC)), 200);
    try {
      // обещание выполнится, когда запись остановят кнопкой или она дойдёт до предела
      const rec = await cam.recordAsync({ maxDuration: MAX_NOTE_SEC });
      stopTick();
      if (discard.current) return;
      const duration = Math.min((Date.now() - startedAt.current) / 1000, MAX_NOTE_SEC);
      setStopping(false);
      if (!rec?.uri) {
        cb.current.onError("Запись получилась пустой");
        setPhase("ready");
        return;
      }
      if (duration < MIN_NOTE_SEC) {
        cb.current.onError("Слишком короткий кружок — запишите хотя бы секунду");
        setPhase("ready");
        return;
      }
      setResult({ uri: rec.uri, duration });
      setPlayPos(0);
      setPhase("review");
      hapticTap();
    } catch (err: any) {
      stopTick();
      setStopping(false);
      if (discard.current) return;
      cb.current.onError(err?.message || "Не удалось записать кружок");
      setPhase("ready");
    }
  };

  const stopRec = () => {
    if (phase !== "recording" || stopping) return;
    setStopping(true);
    try {
      camRef.current?.stopRecording();
    } catch {
      setStopping(false);
    }
  };

  const retake = () => {
    hapticTap();
    setResult(null);
    setPlaying(false);
    setPlayPos(0);
    setPhase("starting");
  };

  const cancel = () => {
    discard.current = true;
    stopTick();
    try {
      camRef.current?.stopRecording();
    } catch {}
    cb.current.onClose();
  };

  const send = async () => {
    if (!result) return;
    hapticImpact();
    try {
      // файл остаётся на телефоне, а blob нужен общему коду отправки
      const blob = await (await fetch(result.uri)).blob();
      if (!blob.size) throw new Error("Запись получилась пустой");
      const mov = /\.mov$/i.test(result.uri);
      cb.current.onDone({ blob, uri: result.uri, mime: mov ? "video/quicktime" : "video/mp4", ext: mov ? "mov" : "mp4", duration: result.duration, size: NOTE_PX });
      cb.current.onClose();
    } catch (err: any) {
      cb.current.onError(err?.message || "Не удалось подготовить кружок к отправке");
    }
  };

  const togglePlay = () => {
    const h = reviewRef.current;
    if (!h) return;
    if (h.paused) h.play().catch(() => {});
    else h.pause();
  };

  if (!visible) return null;

  return (
    <NoteRecorderLayout
      phase={phase}
      elapsed={elapsed}
      playPos={playPos}
      resultDuration={result?.duration || 0}
      playing={playing}
      stopping={stopping}
      canSwitchCamera
      onTapCircle={togglePlay}
      onToggleRecord={phase === "recording" ? stopRec : () => void startRec()}
      onRetake={retake}
      onSend={() => void send()}
      onCancel={cancel}
      onSwitchCamera={() => {
        setFront((f) => !f);
        setPhase("starting");
      }}
    >
      {phase === "review" && result ? (
        <VideoSurface ref={reviewRef} uri={result.uri} loop autoPlay onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onTime={setPlayPos} />
      ) : granted ? (
        <View style={StyleSheet.absoluteFill}>
          <CameraView
            key={front ? "front" : "back"}
            ref={camRef}
            style={StyleSheet.absoluteFill}
            facing={front ? "front" : "back"}
            mode="video"
            videoQuality="480p"
            videoBitrate={900000}
            onCameraReady={() => setPhase((p) => (p === "starting" ? "ready" : p))}
            onMountError={() => {
              cb.current.onError("Не удалось включить камеру");
              cb.current.onClose();
            }}
          />
        </View>
      ) : null}
    </NoteRecorderLayout>
  );
};
