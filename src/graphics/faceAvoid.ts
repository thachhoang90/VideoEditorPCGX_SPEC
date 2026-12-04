// 2.4 C — "tránh mặt": move a graphic up or down so it does not cover a face.
// Pure geometry (unit-tested); the face boxes come from MediaPipe on the
// preview frame and the item box from the graphics runtime.
import type { NormBox } from './types';

/** Fraction of the item that must be covered by a face before it is moved. */
export const FACE_OVERLAP_LIMIT = 0.08;
/** Faces are grown by this fraction of their size on every side (hair, chin). */
export const FACE_GROW = 0.12;
/** Keep the item this far (fraction of the frame) from the top and bottom edges. */
export const EDGE_MARGIN = 0.04;

export function grow(b: NormBox, f: number): NormBox {
  return { x: b.x - b.w * f, y: b.y - b.h * f, w: b.w * (1 + 2 * f), h: b.h * (1 + 2 * f) };
}

export function overlapArea(a: NormBox, b: NormBox): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

/** Fraction of the item covered by faces (faces already grown). */
export function faceCover(item: NormBox, faces: NormBox[]): number {
  const area = Math.max(1e-9, item.w * item.h);
  let s = 0;
  for (const f of faces) s += overlapArea(item, f);
  return Math.min(1, s / area);
}

/**
 * New vertical offset (fraction of the frame, + = down) that moves `item`
 * off the faces, or null when it does not cover one (or no place is better).
 * `subBand` = top/bottom of the subtitle band, avoided too when possible.
 */
export function avoidFaceShift(item: NormBox, facesRaw: NormBox[], subBand?: [number, number] | null): number | null {
  const faces = facesRaw.filter((f) => f.w > 0.01 && f.h > 0.01).map((f) => grow(f, FACE_GROW));
  if (!faces.length) return null;
  const now = faceCover(item, faces);
  if (now <= FACE_OVERLAP_LIMIT) return null;
  const lo = EDGE_MARGIN;
  const hi = 1 - EDGE_MARGIN - item.h;
  if (hi < lo) return null;
  const band: NormBox | null = subBand ? { x: 0, y: subBand[0], w: 1, h: Math.max(0, subBand[1] - subBand[0]) } : null;
  let best: { top: number; cost: number; cover: number } | null = null;
  for (let top = lo; top <= hi + 1e-9; top += 0.005) {
    const cand = { ...item, y: top };
    const cover = faceCover(cand, faces);
    const sub = band ? overlapArea(cand, band) / Math.max(1e-9, cand.w * cand.h) : 0;
    // covering a face is worst, then the subtitles, then moving far
    const cost = cover * 100 + sub * 25 + Math.abs(top - item.y) * 2;
    if (!best || cost < best.cost) best = { top, cost, cover };
  }
  if (!best || best.cover >= now - 0.02) return null;
  return Math.round((best.top - item.y) * 1000) / 1000;
}

/** Subtitle band (top, bottom) for a block centred at posY with `lines` lines of `size` (fractions of the height). */
export function subtitleBand(posY: number, size: number, lines = 2): [number, number] {
  const half = (size * 1.25 * lines) / 2 + size * 0.4;
  return [Math.max(0, posY - half), Math.min(1, posY + half)];
}
