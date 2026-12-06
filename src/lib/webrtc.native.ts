import { NativeModules } from "react-native";
import type * as RTC from "react-native-webrtc";
import { ICE_SERVERS, turnConfigured } from "./webrtc.shared";
import type * as Web from "./webrtc";
import type * as Self from "./webrtc.native";

type Assert<T extends true> = T;
/** Телефонная версия обязана выглядеть для остального кода так же, как веб-версия (webrtc.ts). */
export type _SameApiAsWeb = Assert<typeof Self extends typeof Web ? true : false>;

/**
 * Звонки на телефоне: та же технология WebRTC, что и в браузере, её даёт пакет react-native-webrtc.
 *
 * В обычном Expo Go и в сборках без этого пакета его нет — тогда звонки просто отключены,
 * а приложение продолжает работать. Поэтому подключаем его не «в лоб», а проверяя, что он есть.
 */
const rtc: typeof RTC | null = NativeModules.WebRTCModule ? (require("react-native-webrtc") as typeof RTC) : null;

export const callsSupported = !!rtc;

export const callsUnavailableReason = (): string =>
  "Звонки не работают в этой сборке приложения. Установите AVYRON из магазина или из свежей сборки.";

export { ICE_SERVERS, turnConfigured };

// react-native-webrtc повторяет браузерный интерфейс WebRTC, но называет типы по-своему.
// Для остального кода это те же объекты, что и в браузере.
export const createPeer = (): RTCPeerConnection => {
  if (!rtc) throw new Error(callsUnavailableReason());
  return new rtc.RTCPeerConnection({
    iceServers: ICE_SERVERS,
    iceCandidatePoolSize: 4,
    bundlePolicy: "max-bundle",
    rtcpMuxPolicy: "require",
  } as any) as unknown as RTCPeerConnection;
};

export const createStream = (tracks?: MediaStreamTrack[]): MediaStream => {
  if (!rtc) throw new Error(callsUnavailableReason());
  return new rtc.MediaStream(tracks as any) as unknown as MediaStream;
};

export interface MediaResult {
  stream: MediaStream | null;
  error?: string;
}

const NO_ACCESS = "Нет доступа к микрофону или камере. Разрешите его в настройках телефона: Приложения → AVYRON → Разрешения.";

/** Просит доступ к микрофону и камере, с понятными ошибками. */
export const getLocalMedia = async (video: boolean): Promise<MediaResult> => {
  if (!rtc) return { stream: null, error: callsUnavailableReason() };
  let stream: RTC.MediaStream | null = null;
  try {
    stream = (await rtc.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } as any,
      video: video ? { facingMode: "user", width: { ideal: 960 }, height: { ideal: 720 }, frameRate: { ideal: 24, max: 30 } } : false,
    })) as RTC.MediaStream;
  } catch (err: any) {
    const name = err?.name || "";
    if (name === "SecurityError" || name === "NotAllowedError" || name === "PermissionDeniedError") return { stream: null, error: NO_ACCESS };
    if (name === "NotFoundError" || name === "OverconstrainedError") {
      return { stream: null, error: video ? "Камера не найдена. Попробуйте обычный звонок." : "Микрофон не найден." };
    }
    if (name === "NotReadableError" || name === "AbortError") return { stream: null, error: "Микрофон или камера заняты другим приложением." };
    return { stream: null, error: err?.message || "Не удалось включить микрофон" };
  }

  // Если человек разрешил только что-то одно, библиотека молча отдаёт неполный поток — проверяем сами.
  if (!stream.getAudioTracks().length || (video && !stream.getVideoTracks().length)) {
    stopStream(stream as unknown as MediaStream);
    return { stream: null, error: NO_ACCESS };
  }
  return { stream: stream as unknown as MediaStream };
};

/** Переключает переднюю и заднюю камеру прямо во время звонка. */
export const switchCamera: ((stream: MediaStream) => void) | null = (stream) => {
  const track = stream.getVideoTracks()[0] as any;
  track?._switchCamera?.();
};

export const stopStream = (stream?: MediaStream | null) => {
  if (!stream) return;
  stream.getTracks().forEach((t) => {
    try {
      t.stop();
    } catch {}
  });
  // на телефоне мало выключить дорожки: камеру и микрофон освобождает только release
  try {
    (stream as any).release?.();
  } catch {}
};
