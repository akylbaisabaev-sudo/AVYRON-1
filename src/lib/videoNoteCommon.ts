/** Общее для записи кружков в браузере (videoNote.ts) и на телефоне (VideoNoteRecorder.native.tsx). */

/** Кружок не длиннее минуты. */
export const MAX_NOTE_SEC = 60;
/** Короче этого кружок не отправляем (случайное нажатие). */
export const MIN_NOTE_SEC = 1;
/** Сторона квадрата в пикселях. */
export const NOTE_PX = 480;

export interface NoteResult {
  blob: Blob;
  /** без параметров кодека, например video/webm */
  mime: string;
  ext: string;
  /** секунд */
  duration: number;
  /** сторона кадра */
  size: number;
  /** на телефоне: путь к записанному файлу (в браузере его нет, там играет blob) */
  uri?: string;
}
