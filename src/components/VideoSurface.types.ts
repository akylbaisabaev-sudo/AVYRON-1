import type { StyleProp, ViewStyle } from "react-native";

/** Управление видео снаружи (play/pause) — одинаково в браузере и на телефоне. */
export interface VideoSurfaceHandle {
  play(): Promise<void>;
  pause(): void;
  /** на паузе или ещё не начинали */
  readonly paused: boolean;
  /** перемотка в секундах */
  seek(t: number): void;
  /** включить или выключить звук сразу, в момент нажатия (браузер разрешает звук только внутри нажатия) */
  setMuted(muted: boolean): void;
}

export interface VideoSurfaceProps {
  /** адрес видео */
  uri?: string | null;
  /** как вписывать кадр в рамку */
  fit?: "cover" | "contain";
  muted?: boolean;
  loop?: boolean;
  /** начать играть, как только загрузилось */
  autoPlay?: boolean;
  /** родные кнопки управления (пауза, перемотка) */
  controls?: boolean;
  /** картинка до начала воспроизведения (если есть) */
  poster?: string;
  /**
   * Показать первый кадр и длину, не скачивая всё видео. В браузере это делает сам <video>.
   * На телефоне плеер заводится только по команде play(): в ленте может быть много видео, а плееры — тяжёлые.
   */
  lazy?: boolean;
  /** зеркало, как в зеркале (своя камера) */
  mirror?: boolean;
  style?: StyleProp<ViewStyle>;
  onPlay?: () => void;
  onPause?: () => void;
  onEnded?: () => void;
  /** текущее положение, секунды */
  onTime?: (t: number) => void;
  /** длина стала известна, секунды */
  onDuration?: (d: number) => void;
  onError?: () => void;
}
