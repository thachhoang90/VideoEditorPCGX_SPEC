// 2.4 D — sound at the cuts of the original audio. Pure: one plan for the
// preview (media/player.ts, GainNode curves when it switches <video>) and the
// export mix (media/audioMix.ts).
//
// At a cut A | B (B starts where A ends on the timeline):
// - A and B follow each other in the source too (a split): the sound is one
//   stretch — merged, no fade (same speed and volume), or a linear ramp from
//   A's volume to B's (identical signals add up linearly);
// - otherwise (a real cut): equal-power crossfade AFTER the cut — A keeps
//   playing `ms` past its end (the "handle", read from the source) fading out
//   with cos, while B fades in with sin from its first sample. Both stay at
//   their own place on the timeline: lip sync does not move.
// - no handle (A ends at the end of the source) or nothing next: a short
//   linear fade (EDGE_FADE) against clicks, as before 2.4 D.
import type { Clip } from './types';

/** Default crossfade length (ms). */
export const DEFAULT_XFADE_MS = 16;
/** Linear fade at edges without a crossfade (s). */
export const EDGE_FADE = 0.005;
/** Two audio pieces closer than this (s) are back to back. */
const ADJ = 1e-3;

/** Where an entry's gain rises (xIn) or falls (xOut), in timeline seconds. */
export interface XWindow {
  a: number;
  b: number;
  /** 'pow' = equal power (sin / cos), 'lin' = linear (same signal on both sides). */
  shape: 'pow' | 'lin';
}

/** One piece of original audio on the timeline, as the mixers play it. */
export interface MainPiece {
  /** Main clips this piece plays (several when merged). */
  ids: string[];
  start: number;
  sourceStart: number;
  sourceEnd: number;
  speed: number;
  volume: number;
  xIn?: XWindow;
  xOut?: XWindow;
}

export function xfadeSeconds(ms: number | undefined): number {
  const v = typeof ms === 'number' && Number.isFinite(ms) ? ms : DEFAULT_XFADE_MS;
  return Math.min(40, Math.max(0, v)) / 1000;
}

const pieceEnd = (p: MainPiece) => p.start + (p.sourceEnd - p.sourceStart) / p.speed;

/**
 * The original audio of the main clips as pieces with their crossfades.
 * `sourceDuration` bounds the handles; `ms` = crossfade length (0 = no
 * crossfade: linear edge fades only, splits still merged).
 */
export function mainAudioPieces(clips: Clip[], sourceDuration: number, ms: number | undefined): MainPiece[] {
  const d = xfadeSeconds(ms);
  const raw: MainPiece[] = [];
  for (const c of clips) {
    if (c.kind === 'image' || c.volume <= 0) continue;
    const sp = c.speed || 1;
    let start = c.start + (c.audioOffset ?? 0);
    let sourceStart = c.sourceStart;
    if (start < 0) {
      sourceStart += -start * sp;
      start = 0;
    }
    if (c.sourceEnd - sourceStart <= 0) continue;
    raw.push({ ids: [c.id], start, sourceStart, sourceEnd: c.sourceEnd, speed: sp, volume: c.volume });
  }
  raw.sort((x, y) => x.start - y.start);
  const out: MainPiece[] = [];
  for (const p of raw) {
    const prev = out[out.length - 1];
    if (!prev || Math.abs(pieceEnd(prev) - p.start) > ADJ) {
      out.push({ ...p });
      continue;
    }
    const T = p.start;
    const split = Math.abs(p.sourceStart - prev.sourceEnd) < ADJ * prev.speed && Math.abs(p.speed - prev.speed) < 1e-9;
    if (split && Math.abs(p.volume - prev.volume) < 1e-9 && !prev.xOut) {
      // one stretch of sound: merge
      prev.sourceEnd = p.sourceEnd;
      prev.ids.push(...p.ids);
      continue;
    }
    const next: MainPiece = { ...p };
    if (d > 0) {
      // handle after A: the source after its end (for a split, that is B's own sound)
      const room = split ? (p.sourceEnd - p.sourceStart) / p.speed : (sourceDuration - prev.sourceEnd) / prev.speed;
      const h = Math.min(d, room, (p.sourceEnd - p.sourceStart) / p.speed);
      if (h >= 0.002) {
        const shape = split ? 'lin' : 'pow';
        prev.sourceEnd += h * prev.speed;
        prev.xOut = { a: T, b: T + h, shape };
        next.xIn = { a: T, b: T + h, shape };
      }
    }
    out.push(next);
  }
  return out;
}

/** Gain of a piece at timeline time t from its crossfades / edge fades (1 in the middle). */
export function pieceGain(p: Pick<MainPiece, 'xIn' | 'xOut'>, start: number, end: number, t: number): number {
  let g = 1;
  if (p.xIn) {
    if (t < p.xIn.b) g *= rise(p.xIn, t);
  } else if (t - start < EDGE_FADE) g *= Math.max(0, t - start) / EDGE_FADE;
  if (p.xOut) {
    if (t >= p.xOut.a) g *= 1 - fall(p.xOut, t);
  } else if (end - t < EDGE_FADE) g *= Math.max(0, end - t) / EDGE_FADE;
  return g;
}

function rise(w: XWindow, t: number): number {
  const u = Math.min(1, Math.max(0, (t - w.a) / (w.b - w.a)));
  return w.shape === 'pow' ? Math.sin((Math.PI / 2) * u) : u;
}

/** 1 − gain of the falling side. */
function fall(w: XWindow, t: number): number {
  const u = Math.min(1, Math.max(0, (t - w.a) / (w.b - w.a)));
  return w.shape === 'pow' ? 1 - Math.cos((Math.PI / 2) * u) : u;
}

/** Gain curve of a window for a Web Audio setValueCurveAtTime (n points, rising or falling). */
export function windowCurve(w: XWindow, dir: 'in' | 'out', vol: number, n = 32): Float32Array {
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = w.a + ((w.b - w.a) * i) / (n - 1);
    out[i] = vol * (dir === 'in' ? rise(w, t) : 1 - fall(w, t));
  }
  return out;
}
