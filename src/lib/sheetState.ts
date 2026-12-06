import { useSyncExternalStore } from "react";

/**
 * Сколько окон-«шторок» сейчас открыто на телефоне.
 * Нижняя панель вкладок прячется, пока открыта хоть одна, — иначе она закрывает кнопки внизу шторки.
 */
let open = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

/** Отмечает, что шторка открыта; возвращает функцию «закрыта». */
export const holdSheet = (): (() => void) => {
  open += 1;
  emit();
  let done = false;
  return () => {
    if (done) return;
    done = true;
    open -= 1;
    emit();
  };
};

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

export const useSheetOpen = (): boolean =>
  useSyncExternalStore(
    subscribe,
    () => open > 0,
    () => false
  );
