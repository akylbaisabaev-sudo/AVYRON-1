/** В браузере первый кадр показывает сам <video>, поэтому отдельная картинка не нужна (на телефоне это делает videoPoster.native.ts). */
export interface VideoPoster {
  uri: string;
  width: number;
  height: number;
}

export const getCachedPoster = (_url?: string | null): VideoPoster | null => null;
export const requestPoster = (_url: string): Promise<VideoPoster | null> => Promise.resolve(null);
export const useVideoPoster = (_url?: string | null, _enabled = true): VideoPoster | null => null;
