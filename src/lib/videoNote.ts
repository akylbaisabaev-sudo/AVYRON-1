import { Platform } from "react-native";
import { MAX_NOTE_SEC, NOTE_PX, NoteResult } from "./videoNoteCommon";

export { MAX_NOTE_SEC, MIN_NOTE_SEC, NOTE_PX } from "./videoNoteCommon";
export type { NoteResult };

/**
 * Запись видео-кружков в браузере: камера и микрофон → квадратное видео 480×480 → MediaRecorder.
 * Квадрат вырезаем из центра кадра через canvas, поэтому файл одинаково выглядит везде, даже как обычное видео.
 */

const MIME_CANDIDATES = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm", "video/mp4"];

export const videoNoteSupported = (): boolean => {
  if (Platform.OS !== "web") return false;
  const g: any = globalThis;
  return !!(g.MediaRecorder && g.navigator?.mediaDevices?.getUserMedia && g.document?.createElement);
};

const pickMime = (): string => {
  const MR = (globalThis as any).MediaRecorder;
  for (const m of MIME_CANDIDATES) if (MR?.isTypeSupported?.(m)) return m;
  return "";
};

export const noteError = (err: any): string => {
  const name = err?.name;
  if (name === "NotAllowedError" || name === "SecurityError")
    return "Нет доступа к камере или микрофону. Разрешите их в настройках браузера (значок замка рядом с адресом) и попробуйте снова.";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "Камера или микрофон не найдены.";
  if (name === "NotReadableError") return "Камеру или микрофон использует другая программа.";
  return err?.message || "Не удалось включить камеру";
};

/** Включает камеру и микрофон. deviceId — конкретная камера (если их несколько). */
export const openNoteStream = async (deviceId?: string): Promise<MediaStream> => {
  const md: any = (globalThis as any).navigator?.mediaDevices;
  if (!md?.getUserMedia) throw Object.assign(new Error("Камера недоступна в этом браузере"), { name: "NotFoundError" });
  try {
    return await md.getUserMedia({
      video: deviceId
        ? { deviceId: { exact: deviceId }, width: { ideal: 720 }, height: { ideal: 720 } }
        : { facingMode: "user", width: { ideal: 720 }, height: { ideal: 720 } },
      audio: { echoCancellation: true, noiseSuppression: true },
    });
  } catch (err) {
    throw new Error(noteError(err));
  }
};

export const stopStream = (s: MediaStream | null | undefined) => {
  try {
    s?.getTracks().forEach((t) => t.stop());
  } catch {}
};

interface Options {
  maxSeconds?: number;
  /** раз в ~200 мс: сколько секунд (дробных) записано */
  onTick?: (sec: number) => void;
  /** достигнут предел длины */
  onLimit?: () => void;
}

/**
 * Запись одного кружка. Камеру открывает и закрывает вызывающий код (ему нужен живой предпросмотр),
 * здесь только квадратная картинка и запись.
 */
export class NoteRecorder {
  private rec: any = null;
  private chunks: Blob[] = [];
  private canvas: any = null;
  private drawTimer: any = null;
  private tickTimer: any = null;
  private startedAt = 0;
  private mime = "";
  private limitFired = false;
  private square = false;

  constructor(private stream: MediaStream, private video: any, private opts: Options = {}) {}

  start(): void {
    const g: any = globalThis;
    let out: MediaStream = this.stream;
    try {
      const cv = g.document.createElement("canvas");
      cv.width = cv.height = NOTE_PX;
      const ctx = cv.getContext("2d");
      const draw = () => {
        const v = this.video;
        const w = v?.videoWidth;
        const h = v?.videoHeight;
        if (!ctx || !w || !h) return;
        const s = Math.min(w, h);
        ctx.drawImage(v, (w - s) / 2, (h - s) / 2, s, s, 0, 0, NOTE_PX, NOTE_PX);
      };
      draw();
      if (typeof cv.captureStream === "function") {
        const cs: MediaStream = cv.captureStream(30);
        out = new g.MediaStream([...cs.getVideoTracks(), ...this.stream.getAudioTracks()]);
        this.canvas = cv;
        this.square = true;
        this.drawTimer = setInterval(draw, 1000 / 30);
      }
    } catch {
      // без canvas пишем кадр камеры как есть: показывать его всё равно будем в круге
      out = this.stream;
      this.square = false;
    }

    try {
      const MR = g.MediaRecorder;
      const mime = pickMime();
      const o: any = { videoBitsPerSecond: 900000, audioBitsPerSecond: 64000 };
      if (mime) o.mimeType = mime;
      this.rec = new MR(out, o);
      this.mime = this.rec.mimeType || mime || "video/webm";
      this.rec.ondataavailable = (e: any) => {
        if (e.data && e.data.size) this.chunks.push(e.data);
      };
      this.rec.start(250);
    } catch (err) {
      this.cleanup();
      throw new Error(noteError(err));
    }
    this.startedAt = Date.now();
    const max = this.opts.maxSeconds ?? MAX_NOTE_SEC;
    this.tickTimer = setInterval(() => {
      const s = (Date.now() - this.startedAt) / 1000;
      this.opts.onTick?.(Math.min(s, max));
      if (s >= max && !this.limitFired) {
        this.limitFired = true;
        this.opts.onLimit?.();
      }
    }, 200);
  }

  /** Останавливает запись и отдаёт готовый файл. */
  stop(): Promise<NoteResult> {
    return new Promise((resolve, reject) => {
      const rec = this.rec;
      if (!rec) {
        reject(new Error("Запись не идёт"));
        return;
      }
      const duration = (Date.now() - this.startedAt) / 1000;
      const finish = () => {
        const mime = (this.mime || "video/webm").split(";")[0];
        const blob = new Blob(this.chunks, { type: mime });
        const size = this.square ? NOTE_PX : Math.min(this.video?.videoWidth || NOTE_PX, this.video?.videoHeight || NOTE_PX);
        this.cleanup();
        if (!blob.size) {
          reject(new Error("Запись получилась пустой"));
          return;
        }
        resolve({ blob, mime, ext: mime.includes("mp4") ? "mp4" : "webm", duration: Math.min(duration, this.opts.maxSeconds ?? MAX_NOTE_SEC), size });
      };
      rec.onstop = finish;
      try {
        if (rec.state !== "inactive") rec.stop();
        else finish();
      } catch {
        finish();
      }
    });
  }

  /** Бросает запись, ничего не сохраняя. */
  cancel(): void {
    try {
      if (this.rec) {
        this.rec.onstop = null;
        if (this.rec.state !== "inactive") this.rec.stop();
      }
    } catch {}
    this.cleanup();
  }

  private cleanup() {
    if (this.tickTimer) clearInterval(this.tickTimer);
    if (this.drawTimer) clearInterval(this.drawTimer);
    this.tickTimer = this.drawTimer = null;
    if (this.canvas) {
      this.canvas.width = this.canvas.height = 0;
      this.canvas = null;
    }
    this.rec = null;
  }
}
