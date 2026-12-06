import { AudioModule, AudioQuality, RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync } from "expo-audio";
import { downsample, MAX_VOICE_SEC, VoiceRecorderOptions, VoiceResult, WAVE_BARS } from "./voiceCommon";

/**
 * Запись голосовых сообщений на телефоне (Android и iPhone) через expo-audio.
 * Те же имена и поведение, что у voice.ts для браузера: экраны не знают, где работают.
 */

export { MAX_VOICE_SEC, WAVE_BARS };
export type { VoiceResult };

export const voiceSupported = (): boolean => true;

/** Для голоса хватает одного канала и 32 кбит/с: файл маленький, а речь чистая. Формат m4a (AAC) играет везде. */
const RECORDING_OPTIONS = {
  ...RecordingPresets.HIGH_QUALITY,
  sampleRate: 24000,
  numberOfChannels: 1,
  bitRate: 32000,
  isMeteringEnabled: true,
  ios: { ...RecordingPresets.HIGH_QUALITY.ios, audioQuality: AudioQuality.MEDIUM },
};

/** Уровень в децибелах (около −60 тишина, 0 максимум) → 0…1 для волны. */
const levelFromDb = (db: number | undefined): number => {
  if (typeof db !== "number" || !isFinite(db)) return 0;
  return Math.min(1, Math.max(0, (db + 55) / 55)) ** 1.6;
};

const MIC_DENIED = "Нет доступа к микрофону. Разрешите его в настройках телефона: Приложения → AVYRON → Разрешения → Микрофон.";

/** После записи звук должен идти через динамик, а не через разговорный: выключаем режим записи. */
const playbackMode = () => setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});

export class VoiceRecorder {
  private rec: InstanceType<typeof AudioModule.AudioRecorder> | null = null;
  private tickTimer: any = null;
  private levelTimer: any = null;
  private peaks: number[] = [];
  private limitFired = false;
  private cancelled = false;

  constructor(private opts: VoiceRecorderOptions = {}) {}

  async start(): Promise<void> {
    let granted = false;
    try {
      granted = (await requestRecordingPermissionsAsync()).granted;
    } catch {}
    if (!granted) throw new Error(MIC_DENIED);

    try {
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      const rec = new AudioModule.AudioRecorder({});
      this.rec = rec;
      await rec.prepareToRecordAsync(RECORDING_OPTIONS);
      if (this.cancelled) {
        this.release();
        return;
      }
      rec.record();
    } catch (err: any) {
      this.release();
      throw new Error(err?.message ? `Не удалось включить микрофон: ${err.message}` : "Не удалось включить микрофон");
    }

    const max = this.opts.maxSeconds ?? MAX_VOICE_SEC;
    this.levelTimer = setInterval(() => {
      const st = this.rec?.getStatus();
      this.peaks.push(levelFromDb(st?.metering));
      this.opts.onLevels?.(this.peaks.slice(-30));
    }, 90);
    this.tickTimer = setInterval(() => {
      const s = (this.rec?.getStatus().durationMillis ?? 0) / 1000;
      this.opts.onTick?.(Math.floor(s));
      if (s >= max && !this.limitFired) {
        this.limitFired = true;
        this.opts.onLimit?.();
      }
    }, 250);
  }

  /** Останавливает запись и отдаёт готовый файл. */
  async stop(): Promise<VoiceResult> {
    const rec = this.rec;
    if (!rec) throw new Error("Запись не идёт");
    const duration = (rec.getStatus().durationMillis ?? 0) / 1000;
    const waveform = downsample(this.peaks);
    this.stopTimers();
    try {
      await rec.stop();
    } catch {
      this.release();
      throw new Error("Не удалось сохранить запись");
    }
    const uri = rec.uri;
    this.release();
    if (!uri) throw new Error("Запись получилась пустой");
    // в blob превращаем для общей отправки; сам файл остаётся по uri — по нему играет предпрослушивание
    const blob = await (await fetch(uri)).blob();
    if (!blob.size) throw new Error("Запись получилась пустой");
    return { blob, mime: "audio/mp4", ext: "m4a", duration, waveform, uri };
  }

  /** Бросает запись, ничего не сохраняя. */
  cancel(): void {
    this.cancelled = true;
    const rec = this.rec;
    this.stopTimers();
    try {
      if (rec?.isRecording) void rec.stop().catch(() => {});
    } catch {}
    this.release();
  }

  private stopTimers() {
    if (this.tickTimer) clearInterval(this.tickTimer);
    if (this.levelTimer) clearInterval(this.levelTimer);
    this.tickTimer = this.levelTimer = null;
  }

  private release() {
    this.stopTimers();
    try {
      this.rec?.release();
    } catch {}
    this.rec = null;
    void playbackMode();
  }
}
