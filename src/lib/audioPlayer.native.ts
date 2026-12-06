import { AudioPlayer, AudioStatus, createAudioPlayer, setAudioModeAsync } from "expo-audio";
import type { VoicePlayer } from "./audioPlayer.types";

export type { VoicePlayer };

let modeSet = false;
/** Один раз на запуск: звук идёт и при выключенном звонке на iPhone, и через основной динамик. */
export const ensureMode = () => {
  if (modeSet) return;
  modeSet = true;
  setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false }).catch(() => {
    modeSet = false;
  });
};

/** Телефон: expo-audio за тем же интерфейсом, что у <audio> в браузере. */
class NativeVoicePlayer implements VoicePlayer {
  onplay: (() => void) | null = null;
  onpause: (() => void) | null = null;
  onended: (() => void) | null = null;
  onerror: (() => void) | null = null;

  private p: AudioPlayer;
  private sub: { remove(): void };
  private done = false;
  private wasPlaying = false;
  private rate = 1;
  /** перемотка, которую попросили до того, как файл загрузился */
  private pending: number | null = null;

  constructor(url: string) {
    ensureMode();
    this.p = createAudioPlayer(url, { updateInterval: 150 });
    this.sub = this.p.addListener("playbackStatusUpdate", (s) => this.onStatus(s));
  }

  private onStatus(s: AudioStatus) {
    if (s.isLoaded && this.pending != null) {
      const t = this.pending;
      this.pending = null;
      void this.p.seekTo(t).catch(() => {});
    }
    if (s.error) {
      this.wasPlaying = false;
      this.onerror?.();
      return;
    }
    if (s.didJustFinish) {
      this.done = true;
      this.wasPlaying = false;
      this.onended?.();
      return;
    }
    if (s.playing !== this.wasPlaying) {
      this.wasPlaying = s.playing;
      if (s.playing) {
        this.done = false;
        this.onplay?.();
      } else {
        this.onpause?.();
      }
    }
  }

  get paused() {
    return !this.p.playing;
  }
  get ended() {
    return this.done;
  }
  get duration() {
    return this.p.duration || 0;
  }
  get currentTime() {
    return this.pending ?? (this.p.currentTime || 0);
  }
  set currentTime(t: number) {
    this.seek(t);
  }
  get playbackRate() {
    return this.rate;
  }
  set playbackRate(r: number) {
    this.rate = r;
    try {
      this.p.setPlaybackRate(r);
    } catch {}
  }

  async play(): Promise<void> {
    // после конца плеер стоит на последней секунде: чтобы послушать заново, вернём его в начало
    if (this.done) {
      this.done = false;
      this.pending = null;
      try {
        await this.p.seekTo(0);
      } catch {}
    }
    this.p.play();
  }

  pause(): void {
    this.p.pause();
  }

  seek(t: number): void {
    const to = Math.max(0, t);
    if (!this.p.isLoaded) {
      this.pending = to;
      return;
    }
    this.pending = null;
    void this.p.seekTo(to).catch(() => {});
  }

  release(): void {
    this.onplay = this.onpause = this.onended = this.onerror = null;
    try {
      this.sub.remove();
      this.p.remove();
    } catch {}
  }
}

export const createVoicePlayer = (url: string): VoicePlayer => new NativeVoicePlayer(url);
