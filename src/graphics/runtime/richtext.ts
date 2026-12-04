// 2.4 B — rich text markup of the graphics ("Chữ" template), shared by the
// app (labels, word chips, validation) and the HTML runtime (layout). Pure:
// no DOM here.
//
// Markup, BBCode-like, can nest:
//   [b]đậm[/b]  [i]nghiêng[/i]  [w=900]độ đậm[/w]  [c=#ffcc00]màu[/c]
//   [f=Playfair Display]font[/f]  [s=1.6]cỡ × 1,6[/s]
//   [hl]hộp đánh dấu[/hl]  [hl=#F2E36B]màu hộp[/hl]  [del]gạch ngang[/del]
// A new line ("\n") is a line break. Anything else in brackets is plain text.

export interface RunStyle {
  b?: boolean;
  i?: boolean;
  /** Weight 100..1000 (overrides b). */
  w?: number;
  /** Colour (#rgb, #rrggbb, #rrggbbaa or a CSS colour name). */
  c?: string;
  /** Font family. */
  f?: string;
  /** Size factor (0.2..5). */
  s?: number;
  /** Highlight box: true = the item's highlight colour, or a colour. */
  hl?: true | string;
  /** Strike-through (drawn progressively by the "strike" animation). */
  del?: boolean;
}

export interface Run {
  text: string;
  style: RunStyle;
}

const TAG = /\[(\/?)(b|i|w|c|f|s|hl|del)(?:=([^\][\n]{1,60}))?\]/g;
const COLOR = /^(#[0-9a-f]{3,8}|[a-z]{3,20})$/i;
const FAMILY = /^[\p{L}\p{N} _.'-]{1,60}$/u;

type Tag = 'b' | 'i' | 'w' | 'c' | 'f' | 's' | 'hl' | 'del';

/** Value of a tag, or null when the tag is not valid (then it stays as text). */
function tagValue(tag: Tag, v: string | undefined): RunStyle | null {
  switch (tag) {
    case 'b':
      return v === undefined ? { b: true } : null;
    case 'i':
      return v === undefined ? { i: true } : null;
    case 'del':
      return v === undefined ? { del: true } : null;
    case 'hl':
      if (v === undefined) return { hl: true };
      return COLOR.test(v.trim()) ? { hl: v.trim() } : null;
    case 'c':
      return v !== undefined && COLOR.test(v.trim()) ? { c: v.trim() } : null;
    case 'f':
      return v !== undefined && FAMILY.test(v.trim()) ? { f: v.trim() } : null;
    case 's': {
      const n = Number(v?.replace(',', '.'));
      return v !== undefined && Number.isFinite(n) && n >= 0.2 && n <= 5 ? { s: n } : null;
    }
    case 'w': {
      const n = Number(v);
      return v !== undefined && Number.isInteger(n) && n >= 100 && n <= 1000 ? { w: n } : null;
    }
  }
}

/** Parse markup into styled runs (adjacent runs of the same style are merged). */
export function parseRich(src: string): Run[] {
  const text = String(src ?? '').normalize('NFC').replace(/\r\n?/g, '\n');
  const stack: Array<{ tag: Tag; style: RunStyle }> = [];
  const runs: Run[] = [];
  const cur = (): RunStyle => Object.assign({}, ...stack.map((x) => x.style));
  const push = (t: string) => {
    if (!t) return;
    const style = cur();
    const last = runs[runs.length - 1];
    if (last && sameStyle(last.style, style)) last.text += t;
    else runs.push({ text: t, style });
  };
  let pos = 0;
  TAG.lastIndex = 0;
  for (let m = TAG.exec(text); m; m = TAG.exec(text)) {
    const [all, close, tagName, value] = m;
    const tag = tagName as Tag;
    if (close) {
      if (value !== undefined) continue; // "[/b=…]": text
      let i = stack.length - 1;
      while (i >= 0 && stack[i].tag !== tag) i--;
      if (i < 0) continue; // stray closing tag: text
      push(text.slice(pos, m.index));
      stack.splice(i, 1);
      pos = m.index + all.length;
      continue;
    }
    const style = tagValue(tag, value);
    if (!style) continue;
    push(text.slice(pos, m.index));
    stack.push({ tag, style });
    pos = m.index + all.length;
  }
  push(text.slice(pos));
  return runs;
}

function sameStyle(a: RunStyle, b: RunStyle): boolean {
  const ka = Object.keys(a) as Array<keyof RunStyle>;
  const kb = Object.keys(b) as Array<keyof RunStyle>;
  return ka.length === kb.length && ka.every((k) => a[k] === b[k]);
}

/** Text without the markup. */
export function plainText(src: string): string {
  return parseRich(src)
    .map((r) => r.text)
    .join('');
}

/** A word: pieces of runs between spaces; `br` = a line break before it. */
export interface Word {
  pieces: Run[];
  br: boolean;
  /** Index among the words (0-based). */
  index: number;
}

/** Split runs into words at spaces; "\n" marks a line break before the next word. */
export function toWords(runs: Run[]): Word[] {
  const words: Word[] = [];
  let cur: Run[] = [];
  let br = false;
  let pendingBr = false;
  const flush = () => {
    if (cur.length) {
      words.push({ pieces: cur, br, index: words.length });
      br = false;
    }
    cur = [];
  };
  for (const r of runs) {
    const parts = r.text.split(/(\s)/);
    for (const p of parts) {
      if (!p) continue;
      if (/\s/.test(p)) {
        flush();
        if (p === '\n') pendingBr = true;
        continue;
      }
      if (!cur.length && pendingBr) {
        br = words.length > 0;
        pendingBr = false;
      }
      const last = cur[cur.length - 1];
      if (last && sameStyle(last.style, r.style)) last.text += p;
      else cur.push({ text: p, style: r.style });
    }
  }
  flush();
  return words;
}

/** Graphemes of a string (a base letter and its combining marks stay together). */
export function graphemes(s: string): string[] {
  const Seg = (Intl as unknown as { Segmenter?: new (l?: string, o?: { granularity: string }) => { segment(t: string): Iterable<{ segment: string }> } }).Segmenter;
  if (Seg) return Array.from(new Seg('vi', { granularity: 'grapheme' }).segment(s), (x) => x.segment);
  return Array.from(s.normalize('NFC'));
}

/** Font families named in the markup ([f=…]). */
export function markupFamilies(src: string): string[] {
  const out = new Set<string>();
  for (const r of parseRich(src)) if (r.style.f) out.add(r.style.f);
  return [...out];
}

/** Numbers in a text for the count-up animation: "1.250 đô" → value 1250 (Vietnamese thousands "."). */
export interface NumberToken {
  /** Index in the text. */
  at: number;
  raw: string;
  value: number;
  decimals: number;
  /** Separator of thousands in the original ("." / "," / ""), and of decimals. */
  thousands: string;
  decimal: string;
}

export function findNumbers(text: string): NumberToken[] {
  const out: NumberToken[] = [];
  // "1.250.000" / "1,250" (thousands, then maybe decimals) or "20" / "2,5" / "99.9"
  const re = /\d{1,3}(?:([.,])\d{3})+(?:(?!\1)([.,])\d+)?|\d+(?:([.,])\d+)?/g;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const raw = m[0];
    const thousands = m[1] ?? '';
    const decimal = m[2] ?? m[3] ?? '';
    let norm = thousands ? raw.split(thousands).join('') : raw;
    if (decimal) norm = norm.replace(decimal, '.');
    const value = Number(norm);
    if (!Number.isFinite(value)) continue;
    const decimals = decimal ? raw.length - raw.lastIndexOf(decimal) - 1 : 0;
    out.push({ at: m.index, raw, value, decimals, thousands, decimal });
  }
  return out;
}

/** Format a number like the original token (same separators and decimals). */
export function formatLike(tok: NumberToken, v: number): string {
  const fixed = Math.abs(v).toFixed(tok.decimals);
  let [int, dec] = fixed.split('.');
  if (tok.thousands) int = int.replace(/\B(?=(\d{3})+(?!\d))/g, tok.thousands);
  return (v < 0 ? '-' : '') + int + (dec ? (tok.decimal || ',') + dec : '');
}
