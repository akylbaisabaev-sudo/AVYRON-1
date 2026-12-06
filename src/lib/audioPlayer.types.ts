/**
 * Проигрыватель голосовых: те же свойства и события, что у <audio> в браузере.
 * В вебе это сам <audio> (audioPlayer.ts), на телефоне — expo-audio (audioPlayer.native.ts).
 */
export interface VoicePlayer {
  /** на паузе или ещё не начинали */
  readonly paused: boolean;
  /** дослушали до конца */
  readonly ended: boolean;
  /** длина в секундах; 0 или NaN, пока она неизвестна */
  readonly duration: number;
  /** положение в секундах; присвоение перематывает */
  currentTime: number;
  playbackRate: number;
  onplay: (() => void) | null;
  onpause: (() => void) | null;
  onended: (() => void) | null;
  onerror: (() => void) | null;
  play(): Promise<void>;
  pause(): void;
  /** Перемотка. В браузере для записей без длины в заголовке она требует обходного пути, поэтому отдельный метод. */
  seek(t: number): void;
  /** Отпустить звук и память. */
  release(): void;
}
