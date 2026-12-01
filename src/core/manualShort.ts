// "Chuyển Short thủ công": controlled random selection of segments (offline).
// Same seed + same parameters + same analysis → identical result.
import type { Interval, ManualShortParams, SceneInfo } from './types';
import { mulberry32, weightedIndex } from './rng';
import { nearest, quietPoints } from './snap';

export interface ManualInputs {
  duration: number;
  scenes: SceneInfo[] | Interval[];
  silences: Interval[];
  energy?: { data: Uint8Array; rate: number };
  /** Motion samples (t, amount 0..1). */
  motion?: Array<{ t: number; m: number }>;
}

export interface ManualSegment {
  start: number;
  end: number;
  score: number;
  reason: string;
}

const SCENE_MARGIN = 0.08; // stay clear of the cut frames
const SNAP_SHIFT = 0.5;
const MIN_SEG = 1;

interface Candidate {
  start: number;
  end: number;
  scene: number;
  motion: number;
  energy: number;
  score: number;
  snapped: boolean;
}

export function manualShort(p: ManualShortParams, inp: ManualInputs): ManualSegment[] {
  const rng = mulberry32(Math.floor(p.seed));
  const segMin = Math.max(MIN_SEG, Math.min(p.segMin, p.segMax));
  const segMax = Math.max(segMin, p.segMax);
  const lo = Math.max(0, p.skipHead);
  const hi = Math.min(inp.duration, inp.duration - Math.max(0, p.skipTail));
  if (hi - lo < MIN_SEG || p.targetDuration <= 0) return [];

  const scenes: Interval[] = (inp.scenes.length ? inp.scenes : [{ start: 0, end: inp.duration }]).map((s) => ({ start: s.start, end: s.end }));
  const quiet = quietPoints(inp.silences, inp.energy);

  // ---- 1. candidates inside scenes (never across a cut) ----
  const cands: Candidate[] = [];
  const step = Math.max(0.5, segMin / 2);
  scenes.forEach((sc, si) => {
    const a0 = Math.max(sc.start + (si > 0 ? SCENE_MARGIN : 0), lo);
    const b0 = Math.min(sc.end - (si < scenes.length - 1 ? SCENE_MARGIN : 0), hi);
    const span = b0 - a0;
    if (span < MIN_SEG) return;
    const minLen = Math.min(segMin, span);
    for (let s = a0; s + minLen <= b0 + 1e-9; s += step) {
      const len = Math.min(span, segMin + rng() * (segMax - segMin));
      let a = nearest(quiet, s, SNAP_SHIFT);
      if (a < a0 || a > b0 - minLen) a = s;
      let b = nearest(quiet, a + len, SNAP_SHIFT);
      let snapped = a !== s || b !== a + len;
      if (b > b0 || b - a < minLen * 0.85 || b - a > segMax * 1.2) {
        b = Math.min(b0, a + len);
        snapped = a !== s;
      }
      if (b - a < Math.min(MIN_SEG, minLen)) continue;
      const motion = meanMotion(inp.motion, a, b);
      const energy = meanEnergy(inp.energy, a, b);
      cands.push({ start: r3(a), end: r3(b), scene: si, motion, energy, score: 0, snapped });
    }
  });
  if (!cands.length) return [];
  const maxM = Math.max(1e-6, ...cands.map((c) => c.motion));
  const maxE = Math.max(1e-6, ...cands.map((c) => c.energy));
  for (const c of cands) c.score = 0.6 * (c.motion / maxM) + 0.4 * (c.energy / maxE);

  // ---- 2. selection ----
  const chosen: Array<Candidate & { region?: number }> = [];
  let total = 0;
  const overlaps = (c: Candidate) => chosen.some((x) => c.start < x.end + 0.05 && c.end > x.start - 0.05);
  const take = (c: Candidate, region?: number) => {
    chosen.push({ ...c, region });
    total += c.end - c.start;
  };
  const avgLen = (segMin + segMax) / 2;
  const K = Math.max(1, Math.ceil(p.targetDuration / avgLen));

  if (p.mode === 'even') {
    const width = (hi - lo) / K;
    for (let k = 0; k < K && total < p.targetDuration; k++) {
      const ra = lo + k * width;
      const rb = ra + width;
      const pool = cands.filter((c) => (c.start + c.end) / 2 >= ra && (c.start + c.end) / 2 < rb && !overlaps(c));
      if (!pool.length) continue;
      take(pool[Math.floor(rng() * pool.length)], k);
    }
  }
  // random / lively selection (also fills up 'even' when regions were empty)
  let guard = 0;
  while (total < p.targetDuration && guard++ < 10000) {
    const pool = cands.filter((c) => !overlaps(c));
    if (!pool.length) break;
    const idx = p.mode === 'lively' ? weightedIndex(rng, pool.map((c) => c.score * c.score + 0.02)) : Math.floor(rng() * pool.length);
    take(pool[idx]);
  }
  if (!chosen.length) return [];

  // ---- 3. order + fit the target exactly ----
  const ordered = p.keepOrder ? chosen.slice().sort((a, b) => a.start - b.start) : chosen.slice();
  // Keep only what is needed: drop trailing segments not required to reach the target.
  const segs = ordered.map((c) => ({ ...c }));
  let sum = segs.reduce((s, c) => s + (c.end - c.start), 0);
  while (segs.length > 1 && sum - (segs[segs.length - 1].end - segs[segs.length - 1].start) >= p.targetDuration) {
    sum -= segs[segs.length - 1].end - segs[segs.length - 1].start;
    segs.pop();
  }
  let overflow = sum - p.targetDuration;
  for (let i = segs.length - 1; i >= 0 && overflow > 1e-9; i--) {
    const len = segs[i].end - segs[i].start;
    const cut = Math.min(overflow, Math.max(0, len - MIN_SEG));
    segs[i].end = r3(segs[i].end - cut);
    overflow -= cut;
  }
  // Rounding may leave a few ms; settle it on the last segment.
  const finalSum = segs.reduce((s, c) => s + (c.end - c.start), 0);
  const diff = finalSum - p.targetDuration;
  if (Math.abs(diff) > 1e-9 && segs.length && finalSum > p.targetDuration) {
    const last = segs[segs.length - 1];
    last.end = r3(last.end - diff);
  }

  return segs.map((c) => ({
    start: c.start,
    end: c.end,
    score: Math.round(c.score * 100) / 100,
    reason: reasonFor(p, c, K, scenes.length),
  }));
}

function reasonFor(p: ManualShortParams, c: Candidate & { region?: number }, K: number, sceneCount: number): string {
  const parts: string[] = [];
  if (p.mode === 'even') parts.push(c.region !== undefined ? `Rải đều: vùng ${c.region + 1}/${K}` : 'Rải đều: bổ sung cho đủ thời lượng');
  else if (p.mode === 'lively') parts.push(`Ưu tiên sôi động: điểm ${Math.round(c.score * 100)}/100`);
  else parts.push('Ngẫu nhiên có kiểm soát');
  parts.push(`cảnh ${c.scene + 1}/${sceneCount}`);
  parts.push(`chuyển động ${fmt(c.motion)}, âm thanh ${fmt(c.energy)}`);
  if (c.snapped) parts.push('điểm cắt bám khoảng lặng');
  parts.push(`seed ${p.seed}`);
  return parts.join(' · ');
}

function fmt(v: number): string {
  return v.toFixed(2).replace('.', ',');
}

function meanMotion(m: ManualInputs['motion'], a: number, b: number): number {
  if (!m || !m.length) return 0;
  let s = 0;
  let n = 0;
  // binary search start
  let lo = 0;
  let hi = m.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (m[mid].t < a) lo = mid + 1;
    else hi = mid;
  }
  for (let i = lo; i < m.length && m[i].t <= b; i++) {
    s += m[i].m;
    n++;
  }
  return n ? s / n : 0;
}

function meanEnergy(e: ManualInputs['energy'], a: number, b: number): number {
  if (!e) return 0;
  const i0 = Math.max(0, Math.floor(a * e.rate));
  const i1 = Math.min(e.data.length, Math.ceil(b * e.rate));
  let s = 0;
  for (let i = i0; i < i1; i++) s += e.data[i];
  return i1 > i0 ? s / (i1 - i0) / 255 : 0;
}

function r3(v: number): number {
  return Math.round(v * 1000) / 1000;
}
