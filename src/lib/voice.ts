import { Platform } from "react-native";
import { downsample, MAX_VOICE_SEC, VoiceRecorderOptions, VoiceResult, WAVE_BARS } from "./voiceCommon";

/** Запись голосовых сообщений в браузере (MediaRecorder). Без сторонних библиотек. На телефоне вместо этого файла работает voice.native.ts. */

export { MAX_VOICE_SEC, WAVE_BARS };
export type { VoiceResult };

const MIME_CANDIDATES = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];

export const voiceSupported = (): boolean => {
  if (Platform.OS !== "web") return false;
  const g: any = globalThis;
  return !!(g.MediaRecorder && g.navigator?.mediaDevices?.getUserMedia);
};

const pickMime = (): string => {
  const MR = (globalThis as any).MediaRecorder;
  for (const m of MIME_CANDIDATES) if (MR?.isTypeSupported?.(m)) return m;
  return "";
};

const mapError = (err: any): string => {
  const name = err?.name;
  if (name === "NotAllowedError" || name === "SecurityError")
    return "Нет доступа к микрофону. Разрешите его в настройках браузера (значок замка рядом с адресом) и попробуйте снова.";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "Микрофон не найден.";
  if (name === "NotReadableError") return "Микрофон занят другой программой.";
  return err?.message || "Не удалось включить микрофон";
};

export class VoiceRecorder {
  private stream: MediaStream | null = null;
  private rec: any = null;
  private chunks: Blob[] = [];
  private ctx: any = null;
  private tickTimer: any = null;
  private levelTimer: any = null;
  private startedAt = 0;
  private peaks: number[] = [];
  private mime = "";
  private limitFired = false;

  constructor(private opts: VoiceRecorderOptions = {}) {}

  async start(): Promise<void> {
    const g: any = globalThis;
    let stream: MediaStream;
    try {
      stream = await g.navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch (err) {
      throw new Error(mapError(err));
    }
    this.stream = stream;
    try {
      const MR = g.MediaRecorder;
      const mime = pickMime();
      this.rec = mime ? new MR(stream, { mimeType: mime, audioBitsPerSecond: 32000 }) : new MR(stream);
      this.mime = this.rec.mimeType || mime || "audio/webm";
      this.rec.ondataavailable = (e: any) => {
        if (e.data && e.data.size) this.chunks.push(e.data);
      };
      this.rec.start(250);
    } catch (err) {
      this.cleanup();
      throw new Error(mapError(err));
    }
    this.startedAt = Date.now();

    // громкость — для живой волны и для картинки волны в сообщении
    try {
      const AC = g.AudioContext || g.webkitAudioContext;
      this.ctx = new AC();
      const src = this.ctx.createMediaStreamSource(stream);
      const an = this.ctx.createAnalyser();
      an.fftSize = 512;
      src.connect(an);
      const buf = new Uint8Array(an.fftSize);
      this.levelTimer = setInterval(() => {
        an.getByteTimeDomainData(buf);
        let sum = 0;
        for (let i = 0; i < buf.length; i++) {
          const v = (buf[i] - 128) / 128;
          sum += v * v;
        }
        const lvl = Math.min(1, Math.sqrt(sum / buf.length) * 4);
        this.peaks.push(lvl);
        this.opts.onLevels?.(this.peaks.slice(-30));
      }, 90);
    } catch {
      /* без волны тоже работает */
    }

    const max = this.opts.maxSeconds ?? MAX_VOICE_SEC;
    this.tickTimer = setInterval(() => {
      const s = (Date.now() - this.startedAt) / 1000;
      this.opts.onTick?.(Math.floor(s));
      if (s >= max && !this.limitFired) {
        this.limitFired = true;
        this.opts.onLimit?.();
      }
    }, 250);
  }

  /** Останавливает запись и отдаёт готовый файл. */
  stop(): Promise<VoiceResult> {
    return new Promise((resolve, reject) => {
      const rec = this.rec;
      if (!rec) {
        reject(new Error("Запись не идёт"));
        return;
      }
      const duration = (Date.now() - this.startedAt) / 1000;
      const finish = () => {
        const mime = (this.mime || "audio/webm").split(";")[0];
        const blob = new Blob(this.chunks, { type: mime });
        const waveform = downsample(this.peaks);
        this.cleanup();
        if (!blob.size) {
          reject(new Error("Запись получилась пустой"));
          return;
        }
        const ext = mime.includes("mp4") ? "m4a" : mime.includes("ogg") ? "ogg" : "webm";
        resolve({ blob, mime, ext, duration, waveform });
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
    if (this.levelTimer) clearInterval(this.levelTimer);
    this.tickTimer = this.levelTimer = null;
    try {
      this.stream?.getTracks().forEach((t) => t.stop());
    } catch {}
    try {
      this.ctx?.close?.();
    } catch {}
    this.stream = null;
    this.ctx = null;
  }
}
