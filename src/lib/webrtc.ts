/**
 * Звонки работают через WebRTC — это умеет браузер.
 * На телефоне то же самое делает файл webrtc.native.ts, а общий код звонков (CallContext) работает с обоими одинаково.
 */
const hasRTC =
  typeof globalThis !== "undefined" &&
  typeof (globalThis as any).RTCPeerConnection !== "undefined" &&
  typeof navigator !== "undefined" &&
  !!navigator.mediaDevices?.getUserMedia;

export const callsSupported = hasRTC;

/** Почему звонки недоступны — текст для человека. */
export const callsUnavailableReason = (): string => {
  if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
    return "Браузер не даёт доступ к микрофону. Откройте сайт по https, а не по http.";
  }
  return "Этот браузер не поддерживает звонки. Попробуйте Chrome.";
};

export { ICE_SERVERS, turnConfigured } from "./webrtc.shared";
import { ICE_SERVERS } from "./webrtc.shared";

export const createPeer = (): RTCPeerConnection =>
  new (globalThis as any).RTCPeerConnection({
    iceServers: ICE_SERVERS,
    iceCandidatePoolSize: 4,
    bundlePolicy: "max-bundle",
    rtcpMuxPolicy: "require",
  });

export interface MediaResult {
  stream: MediaStream | null;
  error?: string;
}

/** Просит доступ к микрофону и камере, с понятными ошибками. */
export const getLocalMedia = async (video: boolean): Promise<MediaResult> => {
  if (!hasRTC) return { stream: null, error: callsUnavailableReason() };
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      video: video ? { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: "user" } : false,
    });
    return { stream };
  } catch (err: any) {
    const name = err?.name || "";
    if (name === "NotAllowedError" || name === "SecurityError") {
      return { stream: null, error: "Доступ к микрофону запрещён. Разрешите его в настройках браузера и попробуйте снова." };
    }
    if (name === "NotFoundError" || name === "OverconstrainedError") {
      return { stream: null, error: video ? "Камера не найдена. Попробуйте обычный звонок." : "Микрофон не найден." };
    }
    if (name === "NotReadableError") {
      return { stream: null, error: "Микрофон или камера заняты другой программой." };
    }
    return { stream: null, error: err?.message || "Не удалось включить микрофон" };
  }
};

/** Новый поток из готовых дорожек (звук и видео собеседника собираются по частям). */
export const createStream = (tracks?: MediaStreamTrack[]): MediaStream => (tracks ? new MediaStream(tracks) : new MediaStream());

/**
 * Переключает переднюю и заднюю камеру. В браузере её нет: на компьютере обычно одна камера,
 * а выбор из нескольких делает сам браузер.
 */
export const switchCamera: ((stream: MediaStream) => void) | null = null;

export const stopStream = (stream?: MediaStream | null) => {
  stream?.getTracks().forEach((t) => {
    try {
      t.stop();
    } catch {}
  });
};
