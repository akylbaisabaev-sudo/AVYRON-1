/** Общее для записи голосовых в браузере (voice.ts) и на телефоне (voice.native.ts). */

/** Дольше 10 минут голосовое не записываем. */
export const MAX_VOICE_SEC = 10 * 60;
/** Сколько столбиков у волны. */
export const WAVE_BARS = 40;

export interface VoiceResult {
  blob: Blob;
  /** без параметров кодека, например audio/webm */
  mime: string;
  ext: string;
  /** секунд */
  duration: number;
  /** WAVE_BARS значений от 0 до 1 */
  waveform: number[];
  /** на телефоне: путь к записанному файлу (в браузере его нет, там играет blob) */
  uri?: string;
}

export interface VoiceRecorderOptions {
  maxSeconds?: number;
  /** раз в ~250 мс: сколько секунд записано */
  onTick?: (sec: number) => void;
  /** раз в ~90 мс: последние уровни громкости (0..1) для живой волны */
  onLevels?: (recent: number[]) => void;
  /** достигнут предел длины */
  onLimit?: () => void;
}

/** Сжимаем длинный ряд уровней до WAVE_BARS столбиков и растягиваем по высоте. */
export const downsample = (peaks: number[]): number[] => {
  if (!peaks.length) return Array(WAVE_BARS).fill(0.2);
  const out: number[] = [];
  for (let i = 0; i < WAVE_BARS; i++) {
    const from = Math.floor((i * peaks.length) / WAVE_BARS);
    const to = Math.max(from + 1, Math.floor(((i + 1) * peaks.length) / WAVE_BARS));
    let m = 0;
    for (let j = from; j < to && j < peaks.length; j++) m = Math.max(m, peaks[j]);
    out.push(m);
  }
  const top = Math.max(...out, 0.001);
  return out.map((v) => Math.round(Math.max(0.1, Math.sqrt(v / top)) * 100) / 100);
};
