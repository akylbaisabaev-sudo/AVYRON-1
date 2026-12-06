/** Сообщает странице (web), что часть приложения готова, — тогда исчезает заставка. */
export const bootReady = (key: "auth" | "fonts") => {
  try {
    (globalThis as { __novaReady?: (k: string) => void }).__novaReady?.(key);
  } catch {}
};
