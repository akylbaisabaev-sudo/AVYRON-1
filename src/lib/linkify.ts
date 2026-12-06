export interface TextSegment {
  text: string;
  /** есть только у ссылок: по какому адресу открывать */
  url?: string;
}

const URL_RE = /(?:https?:\/\/|www\.)[^\s<>"«»]+/gi;
const PREFIX_RE = /^(?:https?:\/\/|www\.)(.+)$/i;
const TRAILING = ".,;:!?'\"»…";
const PAIRS: Record<string, string> = { ")": "(", "]": "[", "}": "{" };

const count = (s: string, ch: string) => s.split(ch).length - 1;

/**
 * Режет текст сообщения на куски: обычный текст и ссылки.
 * Ссылкой считается всё, что начинается с http://, https:// или www.
 * Знаки препинания в конце («см. https://a.com.») к ссылке не относятся.
 */
export const splitLinks = (text: string): TextSegment[] => {
  const out: TextSegment[] = [];
  let last = 0;
  URL_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = URL_RE.exec(text))) {
    let raw = m[0];
    const start = m.index;
    // «www.» внутри слова (например «awww.») ссылкой не считаем
    if (/^www\./i.test(raw) && start > 0 && /[\w@./-]/.test(text[start - 1])) continue;
    // отрезаем хвост, который к ссылке не относится
    while (raw.length) {
      const ch = raw[raw.length - 1];
      if (TRAILING.includes(ch)) raw = raw.slice(0, -1);
      else if (PAIRS[ch] && count(raw, ch) > count(raw, PAIRS[ch])) raw = raw.slice(0, -1);
      else break;
    }
    if (!PREFIX_RE.test(raw)) continue;
    if (start > last) out.push({ text: text.slice(last, start) });
    out.push({ text: raw, url: /^www\./i.test(raw) ? `https://${raw}` : raw });
    last = start + raw.length;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
};
