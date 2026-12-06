export { MAX_NOTE_SEC, MIN_NOTE_SEC, NOTE_PX } from "./videoNoteCommon";
export type { NoteResult } from "./videoNoteCommon";

/** На телефоне кружок снимает камера через expo-camera (VideoNoteRecorder.native.tsx). */
export const videoNoteSupported = (): boolean => true;
