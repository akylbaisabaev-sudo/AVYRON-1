import { DEFAULT_VOLUME, Note } from "./soundScores";

const SAMPLE_RATE = 22050;
/** В браузере уровень звука подбирается под динамик компьютера; в телефоне те же ноты звучали бы слишком тихо. */
const PHONE_GAIN = 4;
const ATTACK = 0.012;

/**
 * Строит WAV-файл (16 бит, моно) из нот. Форма звука повторяет браузерную из notify.ts:
 * синус, нарастание за 12 мс, затем плавный спад до тишины к концу ноты.
 */
export const renderWav = (notes: Note[]): Uint8Array => {
  const end = notes.reduce((m, [, at, dur]) => Math.max(m, at + dur), 0) + 0.03;
  const total = Math.ceil(end * SAMPLE_RATE);
  const mix = new Float32Array(total);

  for (const [freq, at, dur, volume = DEFAULT_VOLUME] of notes) {
    const start = Math.floor(at * SAMPLE_RATE);
    const len = Math.floor(dur * SAMPLE_RATE);
    const decay = Math.max(0.001, dur - ATTACK);
    for (let i = 0; i < len && start + i < total; i++) {
      const t = i / SAMPLE_RATE;
      const gain = t < ATTACK ? volume * (t / ATTACK) : volume * Math.pow(0.0001 / volume, (t - ATTACK) / decay);
      mix[start + i] += Math.sin(2 * Math.PI * freq * t) * gain * PHONE_GAIN;
    }
  }

  const bytes = new Uint8Array(44 + total * 2);
  const view = new DataView(bytes.buffer);
  const text = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };
  text(0, "RIFF");
  view.setUint32(4, 36 + total * 2, true);
  text(8, "WAVE");
  text(12, "fmt ");
  view.setUint32(16, 16, true); // размер блока формата
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // один канал
  view.setUint32(24, SAMPLE_RATE, true);
  view.setUint32(28, SAMPLE_RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, "data");
  view.setUint32(40, total * 2, true);
  for (let i = 0; i < total; i++) {
    const v = Math.max(-1, Math.min(1, mix[i]));
    view.setInt16(44 + i * 2, Math.round(v * 32767), true);
  }
  return bytes;
};
