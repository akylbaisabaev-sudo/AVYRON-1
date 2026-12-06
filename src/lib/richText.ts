import { splitLinks } from "./linkify";

/** Форматирование сообщений AVYRON Premium (markdown-подобный синтаксис). */

export interface Inline {
  text: string;
  bold?: boolean;
  italic?: boolean;
  strike?: boolean;
  code?: boolean;
  url?: string;
}

export type Block =
  | { kind: "p"; inline: Inline[] }
  | { kind: "h"; level: 1 | 2 | 3; inline: Inline[] }
  | { kind: "quote"; inline: Inline[] }
  | { kind: "list"; ordered: boolean; items: Inline[][] }
  | { kind: "code"; text: string }
  | { kind: "table"; header: Inline[][]; rows: Inline[][][] }
  | { kind: "image"; url: string; alt: string };

// **жирный**, __жирный__, ~~зачёркнутый~~, `код`, *курсив*, _курсив_
const INLINE_RE = /(\*\*[^*\n]+?\*\*|__[^_\n]+?__|~~[^~\n]+?~~|`[^`\n]+?`|\*[^*\s][^*\n]*?\*|_[^_\s][^_\n]*?_)/g;
const isWord = (ch: string | undefined) => !!ch && /[\p{L}\p{N}_]/u.test(ch);

const pushPlain = (out: Inline[], text: string) => {
  if (!text) return;
  splitLinks(text).forEach((seg) => out.push(seg.url ? { text: seg.text, url: seg.url } : { text: seg.text }));
};

export const parseInline = (src: string): Inline[] => {
  const out: Inline[] = [];
  let last = 0;
  INLINE_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = INLINE_RE.exec(src))) {
    const raw = m[0];
    const start = m.index;
    const end = start + raw.length;
    // _курсив_ внутри слова (snake_case) не трогаем
    if (raw[0] === "_" && raw[1] !== "_" && (isWord(src[start - 1]) || isWord(src[end]))) {
      INLINE_RE.lastIndex = start + 1;
      continue;
    }
    pushPlain(out, src.slice(last, start));
    if (raw.startsWith("**") || raw.startsWith("__")) out.push({ text: raw.slice(2, -2), bold: true });
    else if (raw.startsWith("~~")) out.push({ text: raw.slice(2, -2), strike: true });
    else if (raw[0] === "`") out.push({ text: raw.slice(1, -1), code: true });
    else out.push({ text: raw.slice(1, -1), italic: true });
    last = end;
  }
  pushPlain(out, src.slice(last));
  return out;
};

const LIST_RE = /^\s*([-*•]|\d+[.)])\s+/;
const TABLE_SEP_RE = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;
const splitRow = (line: string) =>
  line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((s) => parseInline(s.trim()));

export const parseBlocks = (src: string): Block[] => {
  const lines = src.replace(/\r\n/g, "\n").split("\n");
  const blocks: Block[] = [];
  let para: string[] = [];
  const flush = () => {
    if (para.length) {
      blocks.push({ kind: "p", inline: parseInline(para.join("\n")) });
      para = [];
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    if (/^```/.test(line.trim())) {
      flush();
      const buf: string[] = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i].trim())) buf.push(lines[i++]);
      blocks.push({ kind: "code", text: buf.join("\n") });
      continue;
    }

    const h = /^(#{1,3})\s+(.+)$/.exec(line);
    if (h) {
      flush();
      blocks.push({ kind: "h", level: h[1].length as 1 | 2 | 3, inline: parseInline(h[2]) });
      continue;
    }

    const img = /^!\[([^\]]*)\]\((https:\/\/[^\s)]+)\)$/.exec(line.trim());
    if (img) {
      flush();
      blocks.push({ kind: "image", alt: img[1], url: img[2] });
      continue;
    }

    if (/^>\s?/.test(line)) {
      flush();
      const buf: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) buf.push(lines[i++].replace(/^>\s?/, ""));
      i--;
      blocks.push({ kind: "quote", inline: parseInline(buf.join("\n")) });
      continue;
    }

    if (LIST_RE.test(line)) {
      flush();
      const ordered = /^\s*\d+[.)]/.test(line);
      const items: Inline[][] = [];
      while (i < lines.length && LIST_RE.test(lines[i]) && /^\s*\d+[.)]/.test(lines[i]) === ordered) items.push(parseInline(lines[i++].replace(LIST_RE, "")));
      i--;
      blocks.push({ kind: "list", ordered, items });
      continue;
    }

    if (line.includes("|") && i + 1 < lines.length && TABLE_SEP_RE.test(lines[i + 1]) && lines[i + 1].includes("-")) {
      flush();
      const header = splitRow(line);
      i += 2;
      const rows: Inline[][][] = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes("|")) rows.push(splitRow(lines[i++]));
      i--;
      blocks.push({ kind: "table", header, rows });
      continue;
    }

    if (line.trim() === "") {
      flush();
      continue;
    }
    para.push(line);
  }
  flush();
  return blocks;
};

/** Есть ли в тексте хоть что-то, что нужно оформлять. Обычные сообщения рисуем как раньше. */
const RICH_HINT_RE =
  /(^|\n)(#{1,3}\s|>\s?|\s*[-*•]\s|\s*\d+[.)]\s|```|!\[[^\]]*\]\(https:)|\*\*[^*\n]+\*\*|__[^_\n]+__|~~[^~\n]+~~|`[^`\n]+`|(^|\s)\*[^*\s][^*\n]*\*(\s|$|[.,!?])|(^|\s)_[^_\s][^_\n]*_(\s|$|[.,!?])|\|.*\n\s*\|?\s*:?-{2,}/;
export const looksRich = (text: string) => RICH_HINT_RE.test(text);
