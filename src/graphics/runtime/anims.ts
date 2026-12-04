// 2.4 B — animation presets of the graphics runtime (Web Animations API
// keyframes). Pure data: the runtime creates the animations paused and sets
// their currentTime from the timeline time, never from a clock.
//
// Rules learnt in the stage A spike (docs/ke-hoach-2.4-do-hoa.md §7.1):
// - an exit animation fills "forwards" only: with "both" its first keyframe
//   would override the entrance from second 0;
// - entrances fill "both" (hidden before they start).

export const EASE = 'cubic-bezier(.2,.8,.2,1)';
export const EASE_BACK = 'cubic-bezier(.34,1.56,.64,1)';

export type InKind = 'none' | 'fade' | 'blur' | 'slideUp' | 'slideDown' | 'slideLeft' | 'slideRight' | 'pop' | 'zoom' | 'wipe';
export type OutKind = InKind;
export type EmphKind = 'none' | 'pulse' | 'shake' | 'glow' | 'bounce' | 'wiggle';
export type TextAnimKind = 'none' | 'blur' | 'slideUp' | 'pop' | 'typewriter' | 'sweep' | 'strike' | 'count' | 'karaoke';
export type AnimBy = 'word' | 'char' | 'line';

export const IN_LABEL: Record<InKind, string> = {
  none: 'Không',
  fade: 'Hiện dần',
  blur: 'Mờ → nét',
  slideUp: 'Trượt lên',
  slideDown: 'Trượt xuống',
  slideLeft: 'Trượt sang trái',
  slideRight: 'Trượt sang phải',
  pop: 'Bật (pop)',
  zoom: 'Thu nhỏ vào',
  wipe: 'Lau ngang',
};

export const EMPH_LABEL: Record<EmphKind, string> = { none: 'Không', pulse: 'Phập phồng', shake: 'Rung', glow: 'Phát sáng', bounce: 'Nảy', wiggle: 'Lắc' };

export const TEXT_ANIM_LABEL: Record<TextAnimKind, string> = {
  none: 'Không',
  blur: 'Mờ → nét',
  slideUp: 'Trượt lên',
  pop: 'Bật (pop)',
  typewriter: 'Gõ chữ',
  sweep: 'Quét đánh dấu',
  strike: 'Gạch ngang vẽ dần',
  count: 'Đếm số',
  karaoke: 'Karaoke',
};

export interface AnimSpec {
  keyframes: Keyframe[];
  /** Seconds from the start of the item (local time). */
  delay: number;
  duration: number;
  fill: FillMode;
  easing: string;
}

/** Entrance keyframes (from → to the resting state). */
export function inKeyframes(kind: InKind): Keyframe[] | null {
  switch (kind) {
    case 'fade':
      return [{ opacity: 0 }, { opacity: 1 }];
    case 'blur':
      return [
        { opacity: 0, filter: 'blur(24px)' },
        { opacity: 1, filter: 'blur(0px)' },
      ];
    case 'slideUp':
      return [
        { opacity: 0, transform: 'translateY(90px)' },
        { opacity: 1, transform: 'none' },
      ];
    case 'slideDown':
      return [
        { opacity: 0, transform: 'translateY(-90px)' },
        { opacity: 1, transform: 'none' },
      ];
    case 'slideLeft':
      return [
        { opacity: 0, transform: 'translateX(140px)' },
        { opacity: 1, transform: 'none' },
      ];
    case 'slideRight':
      return [
        { opacity: 0, transform: 'translateX(-140px)' },
        { opacity: 1, transform: 'none' },
      ];
    case 'pop':
      return [
        { opacity: 0, transform: 'scale(.3)' },
        { opacity: 1, transform: 'scale(1.08)', offset: 0.7 },
        { opacity: 1, transform: 'scale(1)' },
      ];
    case 'zoom':
      return [
        { opacity: 0, transform: 'scale(1.6)' },
        { opacity: 1, transform: 'scale(1)' },
      ];
    case 'wipe':
      return [{ clipPath: 'inset(-20% 100% -20% -20%)' }, { clipPath: 'inset(-20% -20% -20% -20%)' }];
    default:
      return null;
  }
}

/** Exit keyframes (resting state → gone). */
export function outKeyframes(kind: OutKind): Keyframe[] | null {
  switch (kind) {
    case 'slideUp':
      return [
        { opacity: 1, transform: 'none' },
        { opacity: 0, transform: 'translateY(-90px)' },
      ];
    case 'slideDown':
      return [
        { opacity: 1, transform: 'none' },
        { opacity: 0, transform: 'translateY(90px)' },
      ];
    case 'slideLeft':
      return [
        { opacity: 1, transform: 'none' },
        { opacity: 0, transform: 'translateX(-140px)' },
      ];
    case 'slideRight':
      return [
        { opacity: 1, transform: 'none' },
        { opacity: 0, transform: 'translateX(140px)' },
      ];
    case 'pop':
      return [
        { opacity: 1, transform: 'scale(1)' },
        { opacity: 1, transform: 'scale(1.08)', offset: 0.3 },
        { opacity: 0, transform: 'scale(.3)' },
      ];
    case 'zoom':
      return [
        { opacity: 1, transform: 'scale(1)' },
        { opacity: 0, transform: 'scale(1.4)' },
      ];
    case 'wipe':
      return [{ clipPath: 'inset(-20% -20% -20% -20%)' }, { clipPath: 'inset(-20% -20% -20% 100%)' }];
    case 'none':
      return null;
    default: {
      // fade, blur: the entrance played backwards (no offsets in those)
      const k = inKeyframes(kind);
      return k ? k.slice().reverse() : null;
    }
  }
}

export function emphKeyframes(kind: EmphKind, glowColor = 'rgba(255,255,255,.9)'): Keyframe[] | null {
  switch (kind) {
    case 'pulse':
      return [{ transform: 'scale(1)' }, { transform: 'scale(1.12)' }, { transform: 'scale(1)' }];
    case 'shake':
      return [0, -14, 14, -10, 10, -5, 0].map((x) => ({ transform: `translateX(${x}px)` }));
    case 'glow':
      return [{ filter: 'drop-shadow(0 0 0px transparent)' }, { filter: `drop-shadow(0 0 28px ${glowColor})` }, { filter: 'drop-shadow(0 0 0px transparent)' }];
    case 'bounce':
      return [0, -46, 0, -16, 0].map((y) => ({ transform: `translateY(${y}px)` }));
    case 'wiggle':
      return [0, -7, 7, -4, 0].map((r) => ({ transform: `rotate(${r}deg)` }));
    default:
      return null;
  }
}

export interface ItemTiming {
  /** Length of the item on the timeline (s). */
  duration: number;
  /** Seconds already played before this item (second half of a split graphic). */
  offset: number;
  in: InKind;
  inDur: number;
  out: OutKind;
  outDur: number;
  emph: EmphKind;
  emphAt: number;
  emphDur: number;
}

/**
 * Animations of the item wrappers, local time = t − start + offset.
 * `in` on the entrance wrapper, `emph` on the inner one, `out` on the entrance
 * wrapper too (created after `in`, so it wins once it starts).
 */
export function itemAnimations(p: ItemTiming): { in: AnimSpec | null; out: AnimSpec | null; emph: AnimSpec | null } {
  const total = p.offset + p.duration;
  const inDur = clampDur(p.inDur, total);
  const outDur = clampDur(p.outDur, Math.max(0.05, total - inDur * 0.5));
  const ink = inKeyframes(p.in);
  const outk = outKeyframes(p.out);
  const emk = emphKeyframes(p.emph);
  return {
    in: ink ? { keyframes: ink, delay: 0, duration: inDur, fill: 'both', easing: p.in === 'pop' ? 'ease-out' : EASE } : null,
    out: outk ? { keyframes: outk, delay: Math.max(0, total - outDur), duration: outDur, fill: 'forwards', easing: EASE } : null,
    emph: emk && p.emphAt >= 0 && p.emphAt < total ? { keyframes: emk, delay: p.emphAt, duration: clampDur(p.emphDur, total - p.emphAt), fill: 'none', easing: 'ease-in-out' } : null,
  };
}

function clampDur(d: number, max: number): number {
  return Math.max(0.01, Math.min(Number.isFinite(d) ? d : 0.3, Math.max(0.01, max)));
}

/** Keyframes of one text unit (word / char / line) for the text animations that reveal units. */
export function unitKeyframes(kind: TextAnimKind, blurPx: number): Keyframe[] | null {
  switch (kind) {
    case 'blur':
      return [
        { opacity: 0, filter: `blur(${blurPx}px)` },
        { opacity: 1, filter: 'blur(0px)' },
      ];
    case 'slideUp':
      return [
        { opacity: 0, transform: 'translateY(.6em)' },
        { opacity: 1, transform: 'none' },
      ];
    case 'pop':
      return [
        { opacity: 0, transform: 'scale(.4)' },
        { opacity: 1, transform: 'scale(1.12)', offset: 0.7 },
        { opacity: 1, transform: 'scale(1)' },
      ];
    case 'typewriter':
      return [{ opacity: 0 }, { opacity: 1 }];
    default:
      return null;
  }
}

/** Does this text animation move units (transform), so units must be inline-block? */
export function unitsNeedBox(kind: TextAnimKind): boolean {
  return kind === 'slideUp' || kind === 'pop' || kind === 'karaoke';
}

/** Start (s) of each unit: `delay + i × stagger`, the last one never after `latest`. */
export function unitStarts(n: number, delay: number, stagger: number, latest: number): number[] {
  if (n <= 0) return [];
  const step = n > 1 ? Math.min(Math.max(0, stagger), Math.max(0, latest - delay) / (n - 1)) : 0;
  return Array.from({ length: n }, (_, i) => delay + i * step);
}

/**
 * Times of karaoke words: from the word timings when given, otherwise spread
 * evenly (weighted by length) over [0, span].
 */
export function evenWordTimes(lengths: number[], span: number): Array<{ start: number; end: number }> {
  const total = lengths.reduce((a, b) => a + Math.max(1, b), 0) || 1;
  const out: Array<{ start: number; end: number }> = [];
  let acc = 0;
  for (const l of lengths) {
    const d = (Math.max(1, l) / total) * span;
    out.push({ start: acc, end: acc + d });
    acc += d;
  }
  return out;
}

/** Ease-out cubic for the count-up. */
export function easeOutCubic(u: number): number {
  const x = Math.min(1, Math.max(0, u));
  return 1 - (1 - x) ** 3;
}
