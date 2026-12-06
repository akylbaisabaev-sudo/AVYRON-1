/**
 * Перемотка аудио в браузере.
 * Голосовые, записанные через MediaRecorder, — это webm без длины в заголовке: браузер считает её «бесконечной»
 * и либо не даёт перематывать, либо возвращает на начало. Обходной путь: один раз «прыгнуть» в далёкую точку,
 * браузер дочитывает файл и узнаёт настоящую длину, после чего перемотка работает как обычно.
 */
export const seekAudio = (a: any, t: number): void => {
  if (!a) return;
  const target = Math.max(0, t);
  const apply = () => {
    try {
      a.currentTime = target;
    } catch {}
  };
  const run = () => {
    if (isFinite(a.duration) && a.duration > 0) {
      apply();
      return;
    }
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      a.removeEventListener("timeupdate", finish);
      apply();
    };
    a.addEventListener("timeupdate", finish);
    try {
      a.currentTime = 1e101;
    } catch {
      finish();
    }
    // если браузер так и не ответил — просто пробуем встать в нужную точку
    setTimeout(finish, 1200);
  };
  if (a.readyState >= 1) run();
  else {
    a.addEventListener("loadedmetadata", run, { once: true });
    try {
      a.load?.();
    } catch {}
  }
};
