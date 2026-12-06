import { useEffect, useRef } from "react";
import { Platform } from "react-native";

/**
 * Горячие клавиши (веб). Один обработчик на весь документ и стопка подписчиков: последний подписавшийся
 * (например, самое верхнее окно) получает клавишу первым, и если он её обработал, остальным она не достаётся.
 *
 * Комбинация: "mod+k" (mod — Ctrl, а на Mac Cmd), "mod+shift+m", "escape", "arrowup", "mod+enter".
 * Буквы сверяем по физической клавише (KeyK), поэтому комбинации работают и в русской раскладке.
 */

type Handler = (e: KeyboardEvent) => boolean | void;

interface Binding {
  parts: { mod: boolean; shift: boolean; alt: boolean; key: string };
  handler: { current: Handler };
  allowInInput: boolean;
}

const stack: Binding[] = [];
let attached = false;

const parse = (combo: string): Binding["parts"] => {
  const bits = combo.toLowerCase().split("+").map((s) => s.trim());
  return { mod: bits.includes("mod"), shift: bits.includes("shift"), alt: bits.includes("alt"), key: bits[bits.length - 1] };
};

const keyMatches = (e: KeyboardEvent, key: string): boolean => {
  if (key.length === 1 && /[a-z]/.test(key)) return e.code === `Key${key.toUpperCase()}` || e.key.toLowerCase() === key;
  if (key === "/") return e.code === "Slash" || e.key === "/";
  if (key === "escape") return e.key === "Escape";
  if (key === "enter") return e.key === "Enter";
  if (key === "arrowup") return e.key === "ArrowUp";
  if (key === "arrowdown") return e.key === "ArrowDown";
  return e.key.toLowerCase() === key;
};

const isEditable = (t: any): boolean => {
  const tag = String(t?.tagName || "").toLowerCase();
  return tag === "input" || tag === "textarea" || tag === "select" || !!t?.isContentEditable;
};

const onKeyDown = (e: KeyboardEvent) => {
  if (e.isComposing) return;
  const mod = e.ctrlKey || e.metaKey;
  for (let i = stack.length - 1; i >= 0; i--) {
    const b = stack[i];
    const p = b.parts;
    if (p.mod !== mod || p.shift !== e.shiftKey || p.alt !== e.altKey) continue;
    if (!keyMatches(e, p.key)) continue;
    // клавиши без Ctrl не трогаем, пока человек печатает (кроме Esc и Enter и тех, кому это разрешено)
    if (!b.allowInInput && isEditable(e.target)) continue;
    if (b.handler.current(e) !== false) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
  }
};

const attach = () => {
  if (attached || Platform.OS !== "web") return;
  const doc: any = (globalThis as any).document;
  if (!doc) return;
  doc.addEventListener("keydown", onKeyDown, true);
  attached = true;
};

/**
 * Подписка на сочетание, пока компонент на экране и enabled = true.
 * Обработчик возвращает false, если клавишу не взял (тогда её получит следующий подписчик и браузер).
 */
export const useHotkey = (combo: string, handler: Handler, opts?: { enabled?: boolean; allowInInput?: boolean }) => {
  const ref = useRef<Handler>(handler);
  ref.current = handler;
  const enabled = opts?.enabled !== false;
  const parts = parse(combo);
  const allowInInput = opts?.allowInInput ?? (parts.mod || parts.key === "escape");
  useEffect(() => {
    if (Platform.OS !== "web" || !enabled) return;
    attach();
    const b: Binding = { parts: parse(combo), handler: ref, allowInInput };
    stack.push(b);
    return () => {
      const i = stack.indexOf(b);
      if (i >= 0) stack.splice(i, 1);
    };
  }, [combo, enabled, allowInInput]);
};

/** Mac или нет — для подписей в подсказках: «Ctrl+K» или «⌘K». */
export const isMac = (): boolean => {
  try {
    return /Mac|iPhone|iPad/.test((globalThis as any).navigator?.platform || "");
  } catch {
    return false;
  }
};

/** «mod+shift+m» → «Ctrl+Shift+M» (на Mac «⌘⇧M»). */
export const comboLabel = (combo: string): string => {
  const mac = isMac();
  return combo
    .split("+")
    .map((p) => {
      const k = p.trim().toLowerCase();
      if (k === "mod") return mac ? "⌘" : "Ctrl";
      if (k === "shift") return mac ? "⇧" : "Shift";
      if (k === "alt") return mac ? "⌥" : "Alt";
      if (k === "enter") return "Enter";
      if (k === "escape") return "Esc";
      if (k === "arrowup") return "↑";
      if (k === "arrowdown") return "↓";
      return k.toUpperCase();
    })
    .join(mac ? "" : "+");
};

// ── маленькая шина событий интерфейса («сфокусировать поиск» и т. п.) ────────────────

type UiEvent = "focusSearch" | "openChatSearch" | "openPremium";
const listeners = new Map<UiEvent, Set<() => void>>();
const pending = new Map<UiEvent, number>();

/** Сообщает экранам о действии. Если подписчика ещё нет (экран открывается), событие ждёт его до 1,5 секунды. */
export const emitUi = (name: UiEvent) => {
  const set = listeners.get(name);
  if (set && set.size) {
    set.forEach((fn) => fn());
    return;
  }
  pending.set(name, Date.now());
};

export const useUiEvent = (name: UiEvent, fn: () => void) => {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    const cb = () => ref.current();
    let set = listeners.get(name);
    if (!set) listeners.set(name, (set = new Set()));
    set.add(cb);
    const t = pending.get(name);
    if (t && Date.now() - t < 1500) {
      pending.delete(name);
      setTimeout(cb, 30);
    }
    return () => {
      set!.delete(cb);
    };
  }, [name]);
};
