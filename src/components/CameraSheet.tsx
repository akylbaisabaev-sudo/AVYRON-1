import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Modal, Platform, StyleSheet, Text, View } from "react-native";
import { IconButton } from "./IconButton";
import { PressableScale } from "./PressableScale";
import { PendingAttachment, filesToPending } from "../lib/pickFiles";

interface Props {
  visible: boolean;
  onClose: () => void;
  onCapture: (items: PendingAttachment[]) => void;
  onError: (msg: string) => void;
}

const cameraError = (err: any): string => {
  const n = err?.name;
  if (n === "NotAllowedError" || n === "SecurityError") return "Нет доступа к камере. Разрешите его в настройках браузера (значок замка рядом с адресом) и попробуйте снова.";
  if (n === "NotFoundError" || n === "OverconstrainedError") return "Камера не найдена.";
  if (n === "NotReadableError") return "Камеру использует другая программа.";
  return err?.message || "Не удалось включить камеру";
};

/**
 * Съёмка фото с веб-камеры (для компьютера; на телефоне открывается системная камера).
 * Снимок попадает в обычное окно предпросмотра: его можно подписать и отправить или убрать.
 */
export const CameraSheet: React.FC<Props> = ({ visible, onClose, onCapture, onError }) => {
  const videoRef = useRef<any>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [ready, setReady] = useState(false);
  const [devices, setDevices] = useState<string[]>([]);
  const [deviceIdx, setDeviceIdx] = useState(0);
  const [busy, setBusy] = useState(false);
  const live = useRef({ onClose, onError });
  live.current = { onClose, onError };

  const stop = () => {
    try {
      streamRef.current?.getTracks().forEach((t) => t.stop());
    } catch {}
    streamRef.current = null;
    setReady(false);
  };

  // включаем камеру при открытии и при смене устройства
  useEffect(() => {
    if (!visible || Platform.OS !== "web") return;
    let dead = false;
    (async () => {
      try {
        const md: any = (globalThis as any).navigator?.mediaDevices;
        if (!md?.getUserMedia) throw Object.assign(new Error("Камера недоступна в этом браузере"), { name: "NotFoundError" });
        const id = devices[deviceIdx];
        const stream: MediaStream = await md.getUserMedia({
          video: id ? { deviceId: { exact: id }, width: { ideal: 1920 }, height: { ideal: 1080 } } : { width: { ideal: 1920 }, height: { ideal: 1080 } },
          audio: false,
        });
        if (dead) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        stop();
        streamRef.current = stream;
        const el = videoRef.current;
        if (el) {
          el.srcObject = stream;
          await el.play().catch(() => {});
        }
        setReady(true);
        // названия устройств доступны только после разрешения
        if (!devices.length) {
          const all: any[] = await md.enumerateDevices();
          const cams = all.filter((d) => d.kind === "videoinput").map((d) => d.deviceId as string);
          if (!dead && cams.length > 1) setDevices(cams);
        }
      } catch (err) {
        if (dead) return;
        live.current.onError(cameraError(err));
        live.current.onClose();
      }
    })();
    return () => {
      dead = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, deviceIdx]);

  useEffect(() => {
    if (visible) return;
    stop();
    setDevices([]);
    setDeviceIdx(0);
  }, [visible]);

  useEffect(() => () => stop(), []);

  useEffect(() => {
    if (!visible || Platform.OS !== "web") return;
    const doc: any = (globalThis as any).document;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") live.current.onClose();
    };
    doc.addEventListener("keydown", onKey);
    return () => doc.removeEventListener("keydown", onKey);
  }, [visible]);

  const shoot = async () => {
    const v = videoRef.current;
    if (!v || !ready || busy) return;
    setBusy(true);
    try {
      const w = v.videoWidth;
      const h = v.videoHeight;
      if (!w || !h) throw new Error("Камера ещё не готова");
      const canvas = (globalThis as any).document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      canvas.getContext("2d").drawImage(v, 0, 0, w, h);
      const blob: Blob | null = await new Promise((res) => canvas.toBlob(res, "image/jpeg", 0.92));
      canvas.width = canvas.height = 0;
      if (!blob) throw new Error("Не удалось сделать снимок");
      const file = new (globalThis as any).File([blob], `photo-${Date.now()}.jpg`, { type: "image/jpeg" });
      const res = await filesToPending([file]);
      stop();
      onClose();
      onCapture(res.items);
    } catch (err: any) {
      onError(err?.message || "Не удалось сделать снимок");
    } finally {
      setBusy(false);
    }
  };

  if (!visible || Platform.OS !== "web") return null;

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.root}>
        {React.createElement("video", {
          ref: videoRef,
          playsInline: true,
          muted: true,
          autoPlay: true,
          style: { position: "absolute", left: 0, top: 0, width: "100%", height: "100%", objectFit: "contain", background: "#000" },
        })}
        {!ready && (
          <View style={styles.wait}>
            <ActivityIndicator color="#fff" />
            <Text style={{ color: "rgba(255,255,255,0.8)", marginTop: 10 }}>Включаем камеру…</Text>
          </View>
        )}
        <View style={styles.top}>
          <IconButton name="close" size={26} color="#fff" onPress={onClose} accessibilityLabel="Закрыть камеру" />
        </View>
        <View style={styles.bottom}>
          <View style={{ width: 56 }} />
          <PressableScale onPress={shoot} scaleTo={0.9} accessibilityLabel="Сделать снимок" style={styles.shutterOuter}>
            <View style={[styles.shutter, busy && { opacity: 0.5 }]} />
          </PressableScale>
          <View style={{ width: 56, alignItems: "center" }}>
            {devices.length > 1 && (
              <IconButton name="camera-reverse-outline" size={28} color="#fff" onPress={() => setDeviceIdx((i) => (i + 1) % devices.length)} accessibilityLabel="Переключить камеру" box={48} />
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#000" },
  wait: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0, alignItems: "center", justifyContent: "center" },
  top: { position: "absolute", left: 8, top: 10 },
  bottom: { position: "absolute", left: 0, right: 0, bottom: 28, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 36 },
  shutterOuter: { width: 76, height: 76, borderRadius: 38, borderWidth: 4, borderColor: "#fff", alignItems: "center", justifyContent: "center" },
  shutter: { width: 58, height: 58, borderRadius: 29, backgroundColor: "#fff" },
});
