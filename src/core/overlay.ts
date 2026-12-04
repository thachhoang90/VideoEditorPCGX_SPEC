// 2.4 — "Video phủ": overlay clips (a second video or a picture in a card).
// Pure data operations and geometry shared by the preview, the export worker,
// the timeline and the properties panel. Drawing is in core/overlayDraw.ts.
import type { MediaAsset, OverlayClip, OverlayEase, OverlayFrame, OverlayKeyframe, OverlayPose } from './types';
import { clampSpeed, uid } from './timeline';

/** Layers of the overlay lane. */
export const MAX_OVERLAY_ROWS = 6;
/** Two keyframes closer than this (s) are the same keyframe. */
export const KF_EPS = 1 / 60;

export const FRAME_LABEL: Record<OverlayFrame, string> = { none: 'Không khung', mac: 'Cửa sổ macOS', phone: 'Điện thoại' };
export const EASE_LABEL: Record<OverlayEase, string> = { ease: 'Mượt', linear: 'Đều', in: 'Chậm → nhanh', out: 'Nhanh → chậm' };

export function overlayDuration(c: Pick<OverlayClip, 'sourceStart' | 'sourceEnd' | 'speed'>): number {
  return Math.max(0, c.sourceEnd - c.sourceStart) / (c.speed || 1);
}

export function overlayEnd(c: OverlayClip): number {
  return c.start + overlayDuration(c);
}

export function isOverlayActive(c: OverlayClip, t: number): boolean {
  return c.start <= t && t < overlayEnd(c);
}

/** Source time shown at timeline time t (clamped inside the clip). */
export function overlaySourceTime(c: OverlayClip, t: number): number {
  const s = c.sourceStart + (t - c.start) * (c.speed || 1);
  return Math.min(Math.max(s, c.sourceStart), Math.max(c.sourceStart, c.sourceEnd - 1e-4));
}

export const DEFAULT_OVERLAY_STYLE = {
  radius: 0.04,
  border: 0,
  borderColor: '#ffffff',
  shadow: 0.5,
  frame: 'none' as OverlayFrame,
  tiltX: 0,
  tiltY: 0,
};

/** New overlay for a library asset at timeline time `start`. Pictures last `imageSeconds`. */
export function makeOverlayClip(asset: MediaAsset, start: number, extra: Partial<OverlayClip> = {}, imageSeconds = 3): OverlayClip {
  const isVideo = asset.kind === 'video';
  const dur = isVideo ? Math.max(0.1, asset.duration ?? 1) : imageSeconds;
  return {
    id: uid('o'),
    assetId: asset.id,
    sourceStart: 0,
    sourceEnd: dur,
    start: Math.max(0, start),
    speed: 1,
    volume: isVideo && asset.hasAudio ? 1 : 0,
    row: 0,
    x: 0.5,
    y: 0.5,
    w: 0.86,
    rotation: 0,
    opacity: 1,
    keyframes: [],
    ...DEFAULT_OVERLAY_STYLE,
    ...extra,
  };
}

// ---------------- keyframes ----------------

export function easeValue(kind: OverlayEase | undefined, u: number): number {
  const x = Math.min(1, Math.max(0, u));
  switch (kind ?? 'ease') {
    case 'linear':
      return x;
    case 'in':
      return x * x * x;
    case 'out':
      return 1 - (1 - x) ** 3;
    default:
      return x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2;
  }
}

export function poseOf(p: OverlayPose): OverlayPose {
  return { x: p.x, y: p.y, w: p.w, rotation: p.rotation, opacity: p.opacity };
}

function mix(a: number, b: number, u: number): number {
  return a + (b - a) * u;
}

/** Pose at `local` seconds from the overlay start (keyframes interpolated, clamped at both ends). */
export function poseAt(c: Pick<OverlayClip, keyof OverlayPose | 'keyframes'>, local: number): OverlayPose {
  const k = c.keyframes;
  if (!k || !k.length) return poseOf(c);
  if (local <= k[0].t) return poseOf(k[0]);
  const last = k[k.length - 1];
  if (local >= last.t) return poseOf(last);
  let i = 0;
  while (i < k.length - 2 && k[i + 1].t <= local) i++;
  const a = k[i];
  const b = k[i + 1];
  const u = easeValue(a.ease, (local - a.t) / Math.max(1e-6, b.t - a.t));
  return { x: mix(a.x, b.x, u), y: mix(a.y, b.y, u), w: mix(a.w, b.w, u), rotation: mix(a.rotation, b.rotation, u), opacity: mix(a.opacity, b.opacity, u) };
}

export function keyframeIndexAt(c: Pick<OverlayClip, 'keyframes'>, local: number, eps = KF_EPS): number {
  return c.keyframes.findIndex((k) => Math.abs(k.t - local) <= eps);
}

function sortKfs(k: OverlayKeyframe[]): OverlayKeyframe[] {
  return k.slice().sort((a, b) => a.t - b.t);
}

export function clampPose(p: OverlayPose): OverlayPose {
  const r = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Number.isFinite(v) ? v : lo));
  return { x: r(p.x, -1, 2), y: r(p.y, -1, 2), w: r(p.w, 0.03, 3), rotation: r(p.rotation, -360, 360), opacity: r(p.opacity, 0, 1) };
}

/**
 * Change pose properties as seen at `local`. Without keyframes the static
 * pose changes; with keyframes ("auto keyframe" like video editors) the
 * keyframe at that time is updated, or a new one is added there.
 */
export function setPoseAt(c: OverlayClip, local: number, patch: Partial<OverlayPose>): OverlayClip {
  if (!c.keyframes.length) return { ...c, ...clampPose({ ...poseOf(c), ...patch }) };
  const t = Math.min(Math.max(0, local), overlayDuration(c));
  const i = keyframeIndexAt(c, t);
  if (i >= 0) {
    const kfs = c.keyframes.slice();
    kfs[i] = { ...kfs[i], ...clampPose({ ...poseOf(kfs[i]), ...patch }) };
    return { ...c, keyframes: kfs };
  }
  const kf: OverlayKeyframe = { t: round3(t), ...clampPose({ ...poseAt(c, t), ...patch }) };
  return { ...c, keyframes: sortKfs([...c.keyframes, kf]) };
}

function round3(v: number): number {
  return Math.round(v * 1000) / 1000;
}

/** Add a keyframe at `local` holding the current pose (no visual change). The first one also keeps the static pose. */
export function addKeyframe(c: OverlayClip, local: number): OverlayClip {
  const t = round3(Math.min(Math.max(0, local), overlayDuration(c)));
  if (keyframeIndexAt(c, t) >= 0) return c;
  return { ...c, keyframes: sortKfs([...c.keyframes, { t, ...poseAt(c, t) }]) };
}

/** Remove the keyframe at `local`. The last one removed leaves its pose as the static pose. */
export function removeKeyframe(c: OverlayClip, local: number): OverlayClip {
  const i = keyframeIndexAt(c, local);
  if (i < 0) return c;
  const kfs = c.keyframes.filter((_, j) => j !== i);
  if (!kfs.length) return { ...c, ...poseOf(c.keyframes[i]), keyframes: [] };
  return { ...c, keyframes: kfs };
}

export function setKeyframeEase(c: OverlayClip, local: number, ease: OverlayEase): OverlayClip {
  const i = keyframeIndexAt(c, local);
  if (i < 0) return c;
  const kfs = c.keyframes.slice();
  kfs[i] = { ...kfs[i], ease };
  return { ...c, keyframes: kfs };
}

/** Drop every keyframe; the pose shown at `local` becomes the static pose. */
export function clearKeyframes(c: OverlayClip, local: number): OverlayClip {
  if (!c.keyframes.length) return c;
  return { ...c, ...poseAt(c, local), keyframes: [] };
}

export type EnterPreset = 'slide-up' | 'slide-down' | 'slide-left' | 'slide-right' | 'zoom' | 'fade';
export const ENTER_LABEL: Record<EnterPreset, string> = {
  'slide-up': 'Trượt từ dưới lên',
  'slide-down': 'Trượt từ trên xuống',
  'slide-left': 'Trượt từ phải sang',
  'slide-right': 'Trượt từ trái sang',
  zoom: 'Phóng to dần',
  fade: 'Hiện dần',
};

/** Off-screen / hidden version of a pose for an entrance (or an exit). */
function hiddenPose(p: OverlayPose, preset: EnterPreset, exit: boolean): OverlayPose {
  const sgn = exit ? -1 : 1;
  switch (preset) {
    case 'slide-up':
      return { ...p, y: p.y + sgn * 0.75 };
    case 'slide-down':
      return { ...p, y: p.y - sgn * 0.75 };
    case 'slide-left':
      return { ...p, x: p.x + sgn * 1.05 };
    case 'slide-right':
      return { ...p, x: p.x - sgn * 1.05 };
    case 'zoom':
      return { ...p, w: p.w * 0.3, opacity: 0 };
    default:
      return { ...p, opacity: 0 };
  }
}

/**
 * Entrance animation: keyframes at 0 (hidden / off-screen) and `dur` (the
 * pose currently shown at `dur`). Keyframes inside [0, dur] are replaced.
 */
export function applyEnter(c: OverlayClip, preset: EnterPreset, dur = 0.5): OverlayClip {
  const total = overlayDuration(c);
  const d = Math.min(Math.max(0.1, dur), total / 2);
  const target = poseAt(c, d);
  const rest = c.keyframes.filter((k) => k.t > d + KF_EPS);
  const kfs: OverlayKeyframe[] = [
    { t: 0, ...hiddenPose(target, preset, false), ease: preset === 'fade' ? 'linear' : 'out' },
    { t: round3(d), ...target, ease: c.keyframes.find((k) => Math.abs(k.t - d) <= KF_EPS)?.ease },
    ...rest,
  ];
  if (!kfs[1].ease) delete kfs[1].ease;
  return { ...c, keyframes: sortKfs(dedupe(kfs)) };
}

/** Exit animation: keyframes at end − dur (the pose shown there) and at the end (hidden / off-screen). */
export function applyExit(c: OverlayClip, preset: EnterPreset, dur = 0.5): OverlayClip {
  const total = overlayDuration(c);
  const d = Math.min(Math.max(0.1, dur), total / 2);
  const t0 = round3(total - d);
  const from = poseAt(c, t0);
  const keep = c.keyframes.filter((k) => k.t < t0 - KF_EPS);
  if (!keep.length) keep.push({ t: 0, ...from });
  const kfs: OverlayKeyframe[] = [...keep, { t: t0, ...from, ease: preset === 'fade' ? 'linear' : 'in' }, { t: round3(total), ...hiddenPose(from, preset, true) }];
  return { ...c, keyframes: sortKfs(dedupe(kfs)) };
}

function dedupe(k: OverlayKeyframe[]): OverlayKeyframe[] {
  const out: OverlayKeyframe[] = [];
  for (const kf of sortKfs(k)) {
    if (out.length && Math.abs(out[out.length - 1].t - kf.t) <= KF_EPS) out[out.length - 1] = kf;
    else out.push(kf);
  }
  return out;
}

// ---------------- split / trim ----------------

/** Split at timeline time t: [left, right]; keyframes are cut so the motion stays the same. */
export function splitOverlayClip(c: OverlayClip, t: number): [OverlayClip, OverlayClip] {
  const local = t - c.start;
  const cut = c.sourceStart + local * (c.speed || 1);
  const left: OverlayClip = { ...c, sourceEnd: cut, keyframes: [] };
  const right: OverlayClip = { ...c, id: uid('o'), start: t, sourceStart: cut, keyframes: [] };
  if (c.keyframes.length) {
    const pose = poseAt(c, local);
    const before = c.keyframes.filter((k) => k.t < local - KF_EPS);
    const segEase = before.length ? before[before.length - 1].ease : undefined;
    left.keyframes = [...before, { t: round3(local), ...pose }];
    const head: OverlayKeyframe = { t: 0, ...pose };
    if (segEase) head.ease = segEase;
    right.keyframes = [head, ...c.keyframes.filter((k) => k.t > local + KF_EPS).map((k) => ({ ...k, t: round3(k.t - local) }))];
  }
  return [left, right];
}

/**
 * Trim an edge by dt seconds of timeline time. Videos move their in / out
 * point (within the file); pictures just get shorter or longer. The edge
 * stops at `bounds` (neighbours of the same row). Keyframes keep their time
 * from the overlay start.
 */
export function trimOverlay(c: OverlayClip, edge: 'start' | 'end', dt: number, isVideo: boolean, fileDuration: number, bounds: { min: number; max: number }): OverlayClip {
  const sp = c.speed || 1;
  const minDur = 0.1;
  if (edge === 'start') {
    const end = overlayEnd(c);
    let start = Math.min(end - minDur, Math.max(bounds.min, c.start + dt));
    if (isVideo) {
      let ss = c.sourceStart + (start - c.start) * sp;
      if (ss < 0) {
        ss = 0;
        start = c.start - c.sourceStart / sp;
      }
      return { ...c, start, sourceStart: ss };
    }
    return { ...c, start, sourceStart: 0, sourceEnd: (end - start) * sp };
  }
  const maxEnd = Math.min(bounds.max, isVideo ? c.start + (fileDuration - c.sourceStart) / sp : Infinity);
  const end = Math.max(c.start + minDur, Math.min(maxEnd, overlayEnd(c) + dt));
  return { ...c, sourceEnd: c.sourceStart + (end - c.start) * sp };
}

export function setOverlaySpeed(c: OverlayClip, speed: number): OverlayClip {
  return { ...c, speed: clampSpeed(speed) };
}

// ---------------- geometry ----------------

export interface CardLayout {
  /** Card size (frame included), output pixels. */
  cardW: number;
  cardH: number;
  /** Where the picture goes inside the card. */
  content: { x: number; y: number; w: number; h: number };
  /** Outer corner radius and the picture's corner radius (px). */
  outerR: number;
  innerR: number;
  /** macOS title bar height / phone bezel (px). */
  bar: number;
  bezel: number;
}

/**
 * Card of an overlay whose picture is srcW × srcH, the card being `cardW`
 * pixels wide. The frame adds a title bar (macOS) or a bezel (phone).
 */
export function cardLayout(frame: OverlayFrame, radius: number, cardW: number, srcW: number, srcH: number): CardLayout {
  const ar = srcH / Math.max(1, srcW);
  const r = Math.min(0.5, Math.max(0, radius));
  if (frame === 'mac') {
    const bar = cardW * 0.062;
    const h = cardW * ar;
    const cardH = bar + h;
    const outerR = Math.max(cardW * 0.018, r * Math.min(cardW, cardH));
    return { cardW, cardH, content: { x: 0, y: bar, w: cardW, h }, outerR, innerR: outerR, bar, bezel: 0 };
  }
  if (frame === 'phone') {
    const bezel = cardW * 0.045;
    const cw = cardW - 2 * bezel;
    const ch = cw * ar;
    const cardH = ch + 2 * bezel;
    const outerR = Math.min(cardW, cardH) * 0.16;
    return { cardW, cardH, content: { x: bezel, y: bezel, w: cw, h: ch }, outerR, innerR: Math.max(0, outerR - bezel), bar: 0, bezel };
  }
  const h = cardW * ar;
  const R = r * Math.min(cardW, h);
  return { cardW, cardH: h, content: { x: 0, y: 0, w: cardW, h }, outerR: R, innerR: R, bar: 0, bezel: 0 };
}

/** Unrotated, untilted card rectangle in output pixels at a pose (for hit boxes and handles). */
export function overlayRect(c: Pick<OverlayClip, 'frame' | 'radius'>, pose: OverlayPose, srcW: number, srcH: number, outW: number, outH: number): { x: number; y: number; w: number; h: number } {
  const L = cardLayout(c.frame, c.radius, pose.w * outW, srcW, srcH);
  return { x: pose.x * outW - L.cardW / 2, y: pose.y * outH - L.cardH / 2, w: L.cardW, h: L.cardH };
}

/**
 * Box around what is drawn (3D tilt included, rotation not): for hit boxes
 * over the preview. Without tilt it is overlayRect().
 */
export function overlayHitRect(c: Pick<OverlayClip, 'frame' | 'radius' | 'tiltX' | 'tiltY'>, pose: OverlayPose, srcW: number, srcH: number, outW: number, outH: number): { x: number; y: number; w: number; h: number } {
  const r = overlayRect(c, pose, srcW, srcH, outW, outH);
  if (!tiltGrid(c.tiltX, c.tiltY)) return r;
  const proj = makeProjector(r.w, r.h, c.tiltX, c.tiltY);
  const pts = [proj(-r.w / 2, -r.h / 2), proj(r.w / 2, -r.h / 2), proj(r.w / 2, r.h / 2), proj(-r.w / 2, r.h / 2)];
  const x0 = Math.min(...pts.map((p) => p.x));
  const x1 = Math.max(...pts.map((p) => p.x));
  const y0 = Math.min(...pts.map((p) => p.y));
  const y1 = Math.max(...pts.map((p) => p.y));
  const cx = r.x + r.w / 2;
  const cy = r.y + r.h / 2;
  return { x: cx + x0, y: cy + y0, w: x1 - x0, h: y1 - y0 };
}

// ---------------- 3D tilt (perspective) ----------------

export interface Pt {
  x: number;
  y: number;
}

/**
 * Perspective projection of a card point (relative to the card centre, px)
 * tilted by rotateX(tiltX) rotateY(tiltY) like CSS (`perspective(d)`, d =
 * 2.5 × the card's longer side). Positive tiltY moves the right edge away,
 * positive tiltX moves the bottom edge closer.
 */
export function makeProjector(cardW: number, cardH: number, tiltX: number, tiltY: number): (x: number, y: number) => Pt {
  const ax = (tiltX * Math.PI) / 180;
  const ay = (tiltY * Math.PI) / 180;
  const cx = Math.cos(ax);
  const sx = Math.sin(ax);
  const cy = Math.cos(ay);
  const sy = Math.sin(ay);
  const d = 2.5 * Math.max(cardW, cardH);
  return (x, y) => {
    // rotateY then rotateX (CSS applies the right-most transform first)
    const x1 = x * cy;
    const z1 = -x * sy;
    const y2 = y * cx - z1 * sx;
    const z2 = y * sx + z1 * cx;
    const s = d / Math.max(1e-3, d - z2);
    return { x: x1 * s, y: y2 * s };
  };
}

/** Affine matrix [a, b, c, d, e, f] (canvas setTransform order) mapping triangle s0 s1 s2 onto d0 d1 d2. */
export function triangleAffine(s0: Pt, s1: Pt, s2: Pt, d0: Pt, d1: Pt, d2: Pt): [number, number, number, number, number, number] | null {
  const ux = s1.x - s0.x;
  const uy = s1.y - s0.y;
  const vx = s2.x - s0.x;
  const vy = s2.y - s0.y;
  const det = ux * vy - uy * vx;
  if (Math.abs(det) < 1e-9) return null;
  const px = d1.x - d0.x;
  const py = d1.y - d0.y;
  const qx = d2.x - d0.x;
  const qy = d2.y - d0.y;
  // M · u = p, M · v = q  →  M = [p q] · [u v]^-1
  const a = (px * vy - qx * uy) / det;
  const c = (qx * ux - px * vx) / det;
  const b = (py * vy - qy * uy) / det;
  const d = (qy * ux - py * vx) / det;
  const e = d0.x - a * s0.x - c * s0.y;
  const f = d0.y - b * s0.x - d * s0.y;
  return [a, b, c, d, e, f];
}

/** Grid size used to approximate the perspective with affine triangles. */
export function tiltGrid(tiltX: number, tiltY: number): number {
  const m = Math.max(Math.abs(tiltX), Math.abs(tiltY));
  return m < 0.5 ? 0 : Math.min(16, Math.max(6, Math.ceil(m / 3)));
}

// ---------------- rows (layers) ----------------

const ROW_EPS = 1e-3;

function overlap(a: OverlayClip, b: OverlayClip): boolean {
  return a.start < overlayEnd(b) - ROW_EPS && b.start < overlayEnd(a) - ROW_EPS;
}

function clampRow(r: number): number {
  return Math.min(MAX_OVERLAY_ROWS - 1, Math.max(0, Math.round(Number.isFinite(r) ? r : 0)));
}

/** Bottom layer first (draw order). */
export function overlaysInDrawOrder(clips: OverlayClip[]): OverlayClip[] {
  return clips.slice().sort((a, b) => a.row - b.row || a.start - b.start);
}

export function usedOverlayRows(clips: OverlayClip[]): number {
  return clips.reduce((m, c) => Math.max(m, c.row + 1), 1);
}

/** Give the moving overlays a free row near their own (later rows first in `prefer` direction). */
export function resolveOverlayRows(all: OverlayClip[], ids: string[], prefer: 'up' | 'down' = 'up'): OverlayClip[] {
  const set = new Set(ids);
  const moving = overlaysInDrawOrder(all.filter((c) => set.has(c.id)));
  if (!moving.length) return all;
  const placed = all.filter((c) => !set.has(c.id)).map((c) => ({ ...c, row: clampRow(c.row) }));
  const rows = new Map<string, number>();
  for (const c of moving) {
    const r0 = clampRow(c.row);
    const free = (r: number) => !placed.some((p) => p.row === r && overlap(p, c));
    let r = r0;
    if (!free(r0)) {
      const up: number[] = [];
      const down: number[] = [];
      for (let k = r0 + 1; k < MAX_OVERLAY_ROWS; k++) up.push(k);
      for (let k = r0 - 1; k >= 0; k--) down.push(k);
      r = (prefer === 'up' ? [...up, ...down] : [...down, ...up]).find(free) ?? r0;
    }
    rows.set(c.id, r);
    placed.push({ ...c, row: r });
  }
  if (moving.every((c) => c.row === rows.get(c.id))) return all;
  return all.map((c) => (rows.has(c.id) && rows.get(c.id) !== c.row ? { ...c, row: rows.get(c.id)! } : c));
}

/** Free time range around an overlay on its row (edge trims must not overlap a neighbour). */
export function overlayTrimBounds(all: OverlayClip[], id: string): { min: number; max: number } {
  const c = all.find((x) => x.id === id);
  if (!c) return { min: 0, max: Infinity };
  let min = 0;
  let max = Infinity;
  for (const o of all) {
    if (o.id === id || o.row !== c.row) continue;
    if (overlayEnd(o) <= c.start + ROW_EPS) min = Math.max(min, overlayEnd(o));
    if (o.start >= overlayEnd(c) - ROW_EPS) max = Math.min(max, o.start);
  }
  return { min, max };
}
