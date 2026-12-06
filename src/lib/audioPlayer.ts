import { seekAudio } from "./audioSeek";
import type { VoicePlayer } from "./audioPlayer.types";

export type { VoicePlayer };

/** Браузер: обычный <audio>, всё остальное он делает сам. На телефоне вместо этого файла работает audioPlayer.native.ts. */
export const createVoicePlayer = (url: string): VoicePlayer => {
  const a: any = new (globalThis as any).Audio(url);
  a.preload = "auto";
  a.seek = (t: number) => seekAudio(a, t);
  a.release = () => {
    // сначала снимаем обработчики: пустой источник не должен выглядеть как ошибка воспроизведения
    a.onplay = a.onpause = a.onended = a.onerror = null;
    try {
      a.pause();
      a.removeAttribute("src");
      a.load?.();
    } catch {}
  };
  return a as VoicePlayer;
};
