// 2.4 C — state of the canvas layouts at time t (pure, no app imports: also
// used by the export worker). Segments come from src/graphics/layout.ts.
import type { GraphicParamValue } from '../core/types';
import type { LayoutKind } from './types';

export interface LayoutSeg {
  kind: LayoutKind;
  start: number;
  end: number;
  /** Draw order (higher wins for split / fullscreen). */
  z: number;
  /** Resolved parameters (theme colours filled in). */
  p: Record<string, GraphicParamValue>;
  /** Punch-in: emphasised words [start, end] (timeline s). */
  hits?: Array<[number, number]>;
}

export interface SplitState {
  p: number;
  pos: 'bottom' | 'top';
  /** Card width / height as fractions of the frame. */
  cw: number;
  ch: number;
  radius: number;
  /** Vertical centre of the part of the video shown in the card (0..1). */
  focusY: number;
  from: string;
  to: string;
}

export interface FullState {
  p: number;
  kind: 'gradient' | 'grid' | 'particles' | 'solid';
  from: string;
  to: string;
  line: string;
  /** Seconds since the background appeared (particles drift). */
  t: number;
  count: number;
  seed: number;
}

export interface LayoutState {
  /** Blur radius in stage px (1080 wide), 0 = none. */
  blur: number;
  dim: number;
  zoom: number;
  ax: number;
  ay: number;
  split: SplitState | null;
  full: FullState | null;
}

export const NO_LAYOUT: LayoutState = { blur: 0, dim: 0, zoom: 1, ax: 0.5, ay: 0.4, split: null, full: null };

const num = (v: GraphicParamValue | undefined, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const str = (v: GraphicParamValue | undefined, d: string) => (typeof v === 'string' && v ? v : d);

const ease = (u: number) => {
  const x = Math.min(1, Math.max(0, u));
  return x * x * (3 - 2 * x);
};

/** 0 → 1 → 0 over a segment with ramps of `d` seconds at both ends. */
export function ramp(t: number, start: number, end: number, d: number): number {
  if (t < start || t >= end) return 0;
  const r = Math.max(0.001, Math.min(d, (end - start) / 2));
  return Math.min(ease((t - start) / r), ease((end - t) / r));
}

/** Zoom of a punch-in segment at t (1 = none). */
function punchAt(seg: LayoutSeg, t: number): number {
  const z = Math.max(1, num(seg.p.zoom, 1.18));
  if (seg.p.mode === 'emph' && seg.hits?.length) {
    let k = 0;
    for (const [a, b] of seg.hits) {
      if (t < a - 0.01 || t > b + 0.6) continue;
      const up = ease((t - a) / 0.12);
      const down = ease((b + 0.6 - t) / 0.25);
      k = Math.max(k, Math.min(up, down));
    }
    return 1 + (z - 1) * k * ramp(t, seg.start, seg.end, 0.001);
  }
  return 1 + (z - 1) * ramp(t, seg.start, seg.end, 0.25);
}

/** What the layouts do at time t. */
export function layoutAt(segs: LayoutSeg[], t: number): LayoutState {
  if (!segs.length) return NO_LAYOUT;
  let st: LayoutState | null = null;
  const get = () => (st ??= { ...NO_LAYOUT });
  for (const s of segs) {
    if (t < s.start || t >= s.end) continue;
    const r = ramp(t, s.start, s.end, Math.min(0.35, num(s.p.inDur, 0.3) + 0.05));
    switch (s.kind) {
      case 'blur': {
        const o = get();
        o.blur = Math.max(o.blur, num(s.p.bgBlur, 0) * r);
        o.dim = Math.max(o.dim, num(s.p.bgDim, 0) * r);
        break;
      }
      case 'punch': {
        const o = get();
        const z = punchAt(s, t);
        if (z > o.zoom) {
          o.zoom = z;
          o.ax = Math.min(1, Math.max(0, num(s.p.ax, 50) / 100));
          o.ay = Math.min(1, Math.max(0, num(s.p.ay, 40) / 100));
        }
        break;
      }
      case 'split':
        get().split = {
          p: r,
          pos: s.p.pos === 'top' ? 'top' : 'bottom',
          cw: Math.min(1, Math.max(0.2, num(s.p.cardW, 90) / 100)),
          ch: Math.min(1, Math.max(0.15, num(s.p.cardH, 48) / 100)),
          radius: Math.max(0, num(s.p.radius, 40)),
          focusY: Math.min(1, Math.max(0, num(s.p.focusY, 35) / 100)),
          from: str(s.p.bgFrom, '#1C1C1E'),
          to: str(s.p.bgTo, '#2A2A31'),
        };
        break;
      case 'fullscreen':
        get().full = {
          p: r,
          kind: (['gradient', 'grid', 'particles', 'solid'].includes(String(s.p.kind)) ? s.p.kind : 'gradient') as FullState['kind'],
          from: str(s.p.bgFrom, '#F7EFE2'),
          to: str(s.p.bgTo, '#EEDDC4'),
          line: str(s.p.lineColor, '#FFFFFF'),
          t: t - s.start,
          count: Math.min(200, Math.max(0, Math.round(num(s.p.count, 40)))),
          seed: Math.round(num(s.p.seed, 3)),
        };
        break;
    }
  }
  return st ?? NO_LAYOUT;
}

