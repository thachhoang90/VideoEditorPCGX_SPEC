// "AI học phong cách" (2.3.6): measurements that turn an analysed reference
// video into a style formula (pacing, hook, zoom / shake, B-roll, music,
// subtitles). Only numbers and descriptions are kept — never pictures, words
// or sounds of the original video.
import type { AudioAnalysis, ReframeResult, SceneInfo, SubtitleStyle } from './types';
import { base64ToU8 } from './bytes';

// ---------------- frame-to-frame motion (zoom / shake) ----------------

export interface MotionSample {
  /** Time of the later frame (s). */
  t: number;
  /** Scale of the later frame relative to the earlier one (>1 = zoom in). */
  scale: number;
  /** Shift in % of the frame width / height. */
  dx: number;
  dy: number;
  /** Mean absolute difference after compensation (0..255). */
  err: number;
}

/**
 * Best zoom + shift between two small grey frames (w×h): the best pure shift
 * (±6 px) and the best pure zoom (0.8–1.25) are compared; a zoom is kept only
 * if it explains the whole picture clearly better. Every second pixel of the
 * central 80 % is compared.
 */
const ZOOM_STEPS = [1, 0.8, 0.84, 0.87, 0.9, 0.92, 0.94, 0.96, 0.97, 0.98, 0.99, 1.01, 1.02, 1.03, 1.04, 1.06, 1.09, 1.12, 1.15, 1.19, 1.25];

/** Mean |cur − warp(prev)| over the central 80 % (every `step`-th pixel), warp = zoom s about the centre + shift. */
function warpCost(prev: Uint8Array, cur: Uint8Array, w: number, h: number, s: number, dx: number, dy: number, step: number, quarters?: number[]): number {
  const cx = (w - 1) / 2;
  const cy = (h - 1) / 2;
  let sum = 0;
  let n = 0;
  const qs = [0, 0, 0, 0];
  const qn = [0, 0, 0, 0];
  for (let y = Math.floor(h * 0.1); y < Math.ceil(h * 0.9); y += step) {
    const py = Math.round(cy + (y - cy) / s - dy);
    if (py < 0 || py >= h) continue;
    for (let x = Math.floor(w * 0.1); x < Math.ceil(w * 0.9); x += step) {
      const px = Math.round(cx + (x - cx) / s - dx);
      if (px < 0 || px >= w) continue;
      const d = Math.abs(cur[y * w + x] - prev[py * w + px]);
      sum += d;
      n++;
      if (quarters) {
        const q = (y < cy ? 0 : 2) + (x < cx ? 0 : 1);
        qs[q] += d;
        qn[q]++;
      }
    }
  }
  if (quarters) for (let q = 0; q < 4; q++) quarters[q] = qn[q] ? qs[q] / qn[q] : 0;
  return n ? sum / n : 255;
}

function half(src: Uint8Array, w: number, h: number): Uint8Array {
  const hw = w >> 1;
  const hh = h >> 1;
  const out = new Uint8Array(hw * hh);
  for (let y = 0; y < hh; y++)
    for (let x = 0; x < hw; x++) {
      const i = 2 * y * w + 2 * x;
      out[y * hw + x] = (src[i] + src[i + 1] + src[i + w] + src[i + w + 1]) >> 2;
    }
  return out;
}

/**
 * Best zoom + shift between two small grey frames (w×h). A coarse joint
 * search (zoom 0.8–1.25 × shift ±6 px) runs on half-size frames, then the
 * best pure shift and the best zoom are refined at full size. A zoom is kept
 * only if it explains the picture clearly better than any shift, in at least
 * 3 of the 4 quarters (a subject moving over a still background is not a zoom;
 * neither is a flat picture).
 */
export function estimateMotion(prev: Uint8Array, cur: Uint8Array, w: number, h: number): Omit<MotionSample, 't'> {
  const e0 = warpCost(prev, cur, w, h, 1, 0, 0, 2);
  // texture check
  let mean = 0;
  let n = 0;
  for (let i = 0; i < cur.length; i += 3) {
    mean += cur[i];
    n++;
  }
  mean /= Math.max(1, n);
  let v = 0;
  for (let i = 0; i < cur.length; i += 3) v += (cur[i] - mean) ** 2;
  if (Math.sqrt(v / Math.max(1, n)) < 6) return { scale: 1, dx: 0, dy: 0, err: e0 };

  const hw = w >> 1;
  const hh = h >> 1;
  const ph = half(prev, w, h);
  const ch = half(cur, w, h);
  let bestShift = { s: 1, dx: 0, dy: 0, e: warpCost(ph, ch, hw, hh, 1, 0, 0, 1) };
  let bestZoom = { s: 1, dx: 0, dy: 0, e: Infinity };
  for (const s of ZOOM_STEPS)
    for (let dy = -3; dy <= 3; dy++)
      for (let dx = -3; dx <= 3; dx++) {
        const e = warpCost(ph, ch, hw, hh, s, dx, dy, 1);
        if (s === 1) {
          if (e < bestShift.e - 0.05) bestShift = { s, dx, dy, e };
        } else if (e < bestZoom.e - 0.05) bestZoom = { s, dx, dy, e };
      }
  // refine both at full size (shift ±1 px around 2× the coarse shift, zoom ±0.01)
  const refine = (c: { s: number; dx: number; dy: number }, scales: number[]) => {
    let b = { s: c.s, dx: c.dx * 2, dy: c.dy * 2, e: warpCost(prev, cur, w, h, c.s, c.dx * 2, c.dy * 2, 2) };
    for (const s of scales)
      for (let dy = c.dy * 2 - 1; dy <= c.dy * 2 + 1; dy++)
        for (let dx = c.dx * 2 - 1; dx <= c.dx * 2 + 1; dx++) {
          const e = warpCost(prev, cur, w, h, s, dx, dy, 2);
          if (e < b.e - 0.05) b = { s, dx, dy, e };
        }
    return b;
  };
  const shift = refine(bestShift, [1]);
  const asShift = { scale: 1, dx: (shift.dx / w) * 100, dy: (shift.dy / h) * 100, err: shift.e };
  if (!Number.isFinite(bestZoom.e)) return asShift;
  const zoom = refine(bestZoom, [bestZoom.s - 0.01, bestZoom.s, bestZoom.s + 0.01].map((x) => Math.round(x * 1000) / 1000).filter((x) => x !== 1));
  if (!(zoom.e < shift.e * 0.8 && zoom.e < e0 * 0.7)) return asShift;
  const qz = [0, 0, 0, 0];
  const qsft = [0, 0, 0, 0];
  warpCost(prev, cur, w, h, zoom.s, zoom.dx, zoom.dy, 2, qz);
  warpCost(prev, cur, w, h, 1, shift.dx, shift.dy, 2, qsft);
  let better = 0;
  for (let q = 0; q < 4; q++) if (qsft[q] > 1 && qz[q] < qsft[q] * 0.85) better++;
  if (better < 3) return asShift;
  return { scale: zoom.s, dx: (zoom.dx / w) * 100, dy: (zoom.dy / h) * 100, err: zoom.e };
}

export interface MotionStats {
  /** Sudden zoom jumps (punch-in / punch-out cuts). */
  punchIns: number;
  /** Slow zooms (several frames in the same direction). */
  smoothZooms: number;
  /** Stretches with small back-and-forth shifts. */
  shakes: number;
  zoomsPerMinute: number;
  shakesPerMinute: number;
  /** Mean seconds between two zoom events (null if < 2). */
  zoomInterval: number | null;
}

export function motionStats(samples: MotionSample[], seconds: number): MotionStats {
  let punch = 0;
  let smooth = 0;
  let shakes = 0;
  const zoomTimes: number[] = [];
  const ok = (s: MotionSample) => s.err < 18; // same picture (not a cut to another shot)
  let run = 0;
  let runSign = 0;
  for (const s of samples) {
    const d = s.scale - 1;
    if (ok(s) && Math.abs(d) >= 0.03) {
      punch++;
      zoomTimes.push(s.t);
      run = 0;
      continue;
    }
    const sign = ok(s) && Math.abs(d) >= 0.005 ? Math.sign(d) : 0;
    if (sign && sign === runSign) run++;
    else {
      run = sign ? 1 : 0;
      runSign = sign;
    }
    if (run === 3) {
      smooth++;
      zoomTimes.push(s.t);
    }
  }
  // shake: ≥ 3 changes of direction of a visible shift within 2 s
  let i = 0;
  while (i < samples.length) {
    const t0 = samples[i].t;
    let flips = 0;
    let last = 0;
    let j = i;
    for (; j < samples.length && samples[j].t - t0 <= 2; j++) {
      const s = samples[j];
      if (!ok(s) || Math.abs(s.scale - 1) >= 0.03) continue;
      const v = Math.abs(s.dx) >= Math.abs(s.dy) ? s.dx : s.dy;
      if (Math.abs(v) < 0.5) continue;
      const sg = Math.sign(v);
      if (last && sg !== last) flips++;
      last = sg;
    }
    if (flips >= 3) {
      shakes++;
      // one shaky stretch counts once: skip until the shifting stops
      i = j;
      while (i < samples.length && Math.max(Math.abs(samples[i].dx), Math.abs(samples[i].dy)) >= 0.5) i++;
    } else i++;
  }
  const minutes = Math.max(seconds / 60, 1 / 60);
  zoomTimes.sort((a, b) => a - b);
  const gaps = zoomTimes.slice(1).map((t, k) => t - zoomTimes[k]);
  return {
    punchIns: punch,
    smoothZooms: smooth,
    shakes,
    zoomsPerMinute: r1((punch + smooth) / minutes),
    shakesPerMinute: r1(shakes / minutes),
    zoomInterval: gaps.length ? r1(gaps.reduce((a, b) => a + b, 0) / gaps.length) : null,
  };
}

// ---------------- pacing ----------------

export interface PacingStats {
  shots: number;
  avgShot: number;
  medianShot: number;
  minShot: number;
  maxShot: number;
  cutsPerMinute: number;
  /** Share of shots shorter than 2 s. */
  shortShare: number;
  /** "đều" (regular), "nhanh dần" (getting faster), "chậm dần", "thất thường" (varied). */
  rhythm: string;
}

export function pacingStats(scenes: SceneInfo[], seconds: number): PacingStats {
  const lens = scenes.map((s) => Math.max(0, Math.min(s.end, seconds) - s.start)).filter((l) => l > 0.05);
  if (!lens.length) return { shots: 0, avgShot: seconds, medianShot: seconds, minShot: seconds, maxShot: seconds, cutsPerMinute: 0, shortShare: 0, rhythm: 'một cảnh dài' };
  const sorted = lens.slice().sort((a, b) => a - b);
  const avg = lens.reduce((a, b) => a + b, 0) / lens.length;
  const sd = Math.sqrt(lens.reduce((a, b) => a + (b - avg) ** 2, 0) / lens.length);
  const half = Math.floor(lens.length / 2);
  const firstAvg = half ? lens.slice(0, half).reduce((a, b) => a + b, 0) / half : avg;
  const secondAvg = lens.length - half ? lens.slice(half).reduce((a, b) => a + b, 0) / (lens.length - half) : avg;
  let rhythm = sd / avg < 0.45 ? 'đều' : 'thất thường';
  if (lens.length >= 6 && secondAvg < firstAvg * 0.7) rhythm = 'nhanh dần';
  else if (lens.length >= 6 && secondAvg > firstAvg * 1.4) rhythm = 'chậm dần';
  return {
    shots: lens.length,
    avgShot: r1(avg),
    medianShot: r1(sorted[Math.floor(sorted.length / 2)]),
    minShot: r1(sorted[0]),
    maxShot: r1(sorted[sorted.length - 1]),
    cutsPerMinute: r1(Math.max(0, lens.length - 1) / Math.max(seconds / 60, 1 / 60)),
    shortShare: r2(lens.filter((l) => l < 2).length / lens.length),
    rhythm,
  };
}

// ---------------- audio ----------------

/** dB values per 1/rate s from the analysis energy (0..255 ↔ -80..0 dB). */
export function energyDb(audio: AudioAnalysis): Float32Array {
  const e = base64ToU8(audio.energy);
  const out = new Float32Array(e.length);
  for (let i = 0; i < e.length; i++) out[i] = (e[i] / 255) * 80 - 80;
  return out;
}

function pct(sorted: number[], p: number): number {
  if (!sorted.length) return -80;
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(p * (sorted.length - 1))))];
}

export interface MusicStats {
  present: boolean;
  /** How much quieter the music bed is than the voice (dB). */
  belowVoiceDb: number | null;
  /** Music volume relative to the voice (0..1). */
  relative: number | null;
  /** Average loudness of the whole video (dB). */
  loudness: number;
  description: string;
}

/**
 * Speech comes in bursts with short pauses; a music bed fills those pauses.
 * voice ≈ 90th percentile, bed ≈ 15th percentile of the non-silent frames.
 */
export function musicStats(db: Float32Array, speechLikely: boolean, seconds: number, rate: number): MusicStats {
  const n = Math.min(db.length, Math.round(seconds * rate));
  const all: number[] = [];
  for (let i = 0; i < n; i++) all.push(db[i]);
  const sorted = all.slice().sort((a, b) => a - b);
  const loud = sorted.length ? sorted.reduce((a, b) => a + b, 0) / sorted.length : -80;
  const active = sorted.filter((v) => v > -60);
  const continuous = n ? active.length / n : 0;
  const voice = pct(active, 0.9);
  const bed = pct(active, 0.15);
  if (!speechLikely) {
    return { present: continuous > 0.6, belowVoiceDb: null, relative: null, loudness: r1(loud), description: continuous > 0.6 ? 'Không có lời nói rõ: nhạc/âm thanh là phần chính, phát liên tục.' : 'Ít lời nói và ít nhạc (nhiều khoảng im).' };
  }
  const diff = voice - bed;
  const present = continuous > 0.85 && bed > -50 && diff < 30;
  if (!present) return { present: false, belowVoiceDb: null, relative: null, loudness: r1(loud), description: 'Gần như không có nhạc nền: giữa các câu nói là khoảng lặng.' };
  const rel = Math.pow(10, -diff / 20);
  const level = diff < 8 ? 'to (gần bằng giọng nói)' : diff < 14 ? 'vừa phải' : diff < 22 ? 'nhỏ, làm nền' : 'rất nhỏ';
  return { present: true, belowVoiceDb: r1(diff), relative: r2(rel), loudness: r1(loud), description: `Có nhạc nền ${level}: thấp hơn giọng nói khoảng ${Math.round(diff)} dB (≈ ${Math.round(rel * 100)}% âm lượng giọng).` };
}

// ---------------- B-roll (shots without the speaker's face) ----------------

export interface BrollStats {
  /** Talking-head style: most of the video shows a face. */
  applicable: boolean;
  count: number;
  /** Share of time in B-roll (0..1). */
  share: number;
  avgLength: number;
  /** Mean seconds between the starts of two B-roll shots. */
  interval: number | null;
}

export function brollStats(scenes: SceneInfo[], reframe: ReframeResult | undefined, seconds: number): BrollStats {
  const samples = reframe?.samples ?? [];
  if (!scenes.length || !samples.length) return { applicable: false, count: 0, share: 0, avgLength: 0, interval: null };
  let faceTime = 0;
  const broll: SceneInfo[] = [];
  for (const sc of scenes) {
    if (sc.start >= seconds) break;
    const inS = samples.filter((s) => s.t >= sc.start && s.t < sc.end);
    const faces = inS.filter((s) => s.kind === 'f').length;
    const len = Math.min(sc.end, seconds) - sc.start;
    const faceShare = inS.length ? faces / inS.length : 0;
    if (faceShare >= 0.5) faceTime += len;
    else if (faceShare < 0.3) broll.push(sc);
  }
  const applicable = faceTime / Math.max(1, seconds) >= 0.4;
  if (!applicable) return { applicable: false, count: broll.length, share: 0, avgLength: 0, interval: null };
  const lens = broll.map((s) => Math.min(s.end, seconds) - s.start);
  const total = lens.reduce((a, b) => a + b, 0);
  const starts = broll.map((s) => s.start);
  const gaps = starts.slice(1).map((t, k) => t - starts[k]);
  return {
    applicable: true,
    count: broll.length,
    share: r2(total / Math.max(1, seconds)),
    avgLength: lens.length ? r1(total / lens.length) : 0,
    interval: gaps.length ? r1(gaps.reduce((a, b) => a + b, 0) / gaps.length) : null,
  };
}

// ---------------- hook (first seconds) ----------------

export interface HookStats {
  seconds: number;
  cuts: number;
  /** Motion in the hook vs the whole video ("cao" / "vừa" / "thấp"). */
  motion: string;
  /** Loudness of the hook minus the average (dB). */
  louderDb: number;
  speechAtStart: boolean;
  faceAtStart: boolean;
  zoomInHook: boolean;
}

export function hookStats(scenes: SceneInfo[], reframe: ReframeResult | undefined, db: Float32Array | null, rate: number, motion: MotionSample[], seconds = 3): HookStats {
  const cuts = scenes.filter((s) => s.start > 0.05 && s.start < seconds).length;
  const samples = reframe?.samples ?? [];
  const mean = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
  const mHook = mean(samples.filter((s) => s.t < seconds).map((s) => s.motion));
  const mAll = mean(samples.map((s) => s.motion));
  const motionLabel = mAll <= 0 ? 'thấp' : mHook > mAll * 1.3 ? 'cao' : mHook < mAll * 0.7 ? 'thấp' : 'vừa';
  let louder = 0;
  let speechAtStart = false;
  if (db && db.length) {
    const nHook = Math.min(db.length, Math.round(seconds * rate));
    const hook = Array.from(db.subarray(0, nHook));
    const all = Array.from(db);
    louder = mean(hook) - mean(all);
    speechAtStart = Array.from(db.subarray(0, Math.round(0.6 * rate))).some((v) => v > -35);
  }
  const faceAtStart = samples.filter((s) => s.t < seconds).some((s) => s.kind === 'f');
  const zoomInHook = motion.some((m) => m.t < seconds && m.err < 18 && Math.abs(m.scale - 1) >= 0.005);
  return { seconds, cuts, motion: motionLabel, louderDb: r1(louder), speechAtStart, faceAtStart, zoomInHook };
}

// ---------------- formula ----------------

export interface SubtitleLook {
  found: boolean;
  position?: 'trên' | 'giữa' | 'dưới';
  posY?: number;
  sizePct?: number;
  color?: string;
  outline?: boolean;
  outlineColor?: string;
  box?: boolean;
  wordsPerLine?: number;
  linesPerCue?: number;
  uppercase?: boolean;
  emphasis?: string;
  emphasisColor?: string;
  fontStyle?: string;
  animation?: string;
}

export interface StyleFormula {
  app: 'video-editor-pcgx';
  kind: 'style-formula';
  version: 1;
  name: string;
  createdAt: string;
  source: { type: 'youtube' | 'file'; label: string; duration: number; analysedSeconds: number; width: number; height: number; fps: number };
  pacing: PacingStats;
  hook: HookStats & { description?: string };
  subtitles: SubtitleLook;
  motion: MotionStats;
  broll: BrollStats & { description?: string };
  music: MusicStats;
  /** Short advice derived from the numbers (+ Gemini). */
  tips: string[];
  /** Who read the pictures (null = numbers only). */
  aiReader: string | null;
}

/** Rules of thumb from the measured numbers. */
export function localTips(f: Pick<StyleFormula, 'pacing' | 'hook' | 'motion' | 'broll' | 'music' | 'subtitles'>): string[] {
  const t: string[] = [];
  if (f.pacing.shots > 1) t.push(`Cắt cảnh khoảng mỗi ${f.pacing.avgShot.toFixed(1).replace('.', ',')} giây (${f.pacing.cutsPerMinute.toString().replace('.', ',')} lần/phút), nhịp ${f.pacing.rhythm}.`);
  if (f.hook.cuts >= 2) t.push(`Hook dồn dập: ${f.hook.cuts} lần chuyển cảnh trong ${f.hook.seconds} giây đầu.`);
  else if (f.hook.speechAtStart) t.push('Vào lời ngay từ giây đầu, không có đoạn dạo.');
  if (f.motion.zoomsPerMinute >= 1) t.push(`Thêm zoom khoảng ${f.motion.zoomsPerMinute.toString().replace('.', ',')} lần/phút${f.motion.punchIns > f.motion.smoothZooms ? ' (chủ yếu zoom giật khi cắt)' : ' (zoom chậm)'}.`);
  if (f.motion.shakesPerMinute >= 0.5) t.push('Có hiệu ứng rung nhẹ ở vài chỗ nhấn.');
  if (f.broll.applicable && f.broll.count) t.push(`Chèn B-roll ${f.broll.interval ? `khoảng mỗi ${Math.round(f.broll.interval)} giây` : ''}, mỗi lần ~${f.broll.avgLength.toFixed(1).replace('.', ',')} giây.`);
  if (f.music.present && f.music.belowVoiceDb !== null) t.push(`Nhạc nền đặt thấp hơn giọng ~${Math.round(f.music.belowVoiceDb)} dB.`);
  if (f.subtitles.found && f.subtitles.wordsPerLine) t.push(`Phụ đề ${f.subtitles.position ?? ''} khung, ~${f.subtitles.wordsPerLine} chữ/dòng${f.subtitles.emphasis ? `, nhấn ${f.subtitles.emphasis}` : ''}.`);
  return t;
}

/** Subtitle style of the project that matches the learnt look. */
export function subtitleStyleFrom(look: SubtitleLook, base: SubtitleStyle): SubtitleStyle {
  if (!look.found) return base;
  return {
    ...base,
    size: look.sizePct ? Math.min(0.1, Math.max(0.025, look.sizePct)) : base.size,
    posY: look.posY !== undefined ? Math.min(0.95, Math.max(0.05, look.posY)) : look.position === 'trên' ? 0.18 : look.position === 'giữa' ? 0.5 : look.position === 'dưới' ? 0.78 : base.posY,
    color: look.color && /^#[0-9a-f]{6}$/i.test(look.color) ? look.color : base.color,
    outline: look.outline ?? base.outline,
    box: look.box ?? base.box,
    maxCharsPerLine: look.wordsPerLine ? Math.min(60, Math.max(12, Math.round(look.wordsPerLine * 4.6))) : base.maxCharsPerLine,
  };
}

/** Rows of the Vietnamese summary table: [hạng mục, kết quả, gợi ý]. */
export function summaryRows(f: StyleFormula): Array<[string, string, string]> {
  const n = (v: number, d = 1) => v.toFixed(d).replace('.', ',');
  const rows: Array<[string, string, string]> = [];
  rows.push([
    'Độ dài mỗi cảnh',
    f.pacing.shots > 1 ? `Trung bình ${n(f.pacing.avgShot)} giây (trung vị ${n(f.pacing.medianShot)}, ngắn nhất ${n(f.pacing.minShot)}, dài nhất ${n(f.pacing.maxShot)})` : 'Một cảnh liền, gần như không cắt',
    f.pacing.shots > 1 ? `Giữ mỗi đoạn quanh ${n(f.pacing.medianShot)} giây khi dựng.` : 'Có thể dựng ít điểm cắt.',
  ]);
  rows.push([
    'Nhịp cắt',
    `${n(f.pacing.cutsPerMinute)} lần cắt/phút, ${Math.round(f.pacing.shortShare * 100)}% cảnh dưới 2 giây, nhịp ${f.pacing.rhythm}`,
    f.pacing.cutsPerMinute >= 20 ? 'Nhịp nhanh: cắt bỏ mọi khoảng nghỉ.' : f.pacing.cutsPerMinute >= 8 ? 'Nhịp vừa.' : 'Nhịp chậm, để người xem nghe trọn ý.',
  ]);
  rows.push([
    `Hook ${f.hook.seconds} giây đầu`,
    [
      f.hook.description,
      `${f.hook.cuts} lần chuyển cảnh`,
      `chuyển động ${f.hook.motion}`,
      f.hook.louderDb >= 2 ? `to hơn trung bình ${n(f.hook.louderDb)} dB` : '',
      f.hook.speechAtStart ? 'nói ngay từ đầu' : 'không nói ngay',
      f.hook.faceAtStart ? 'có mặt người' : '',
      f.hook.zoomInHook ? 'có zoom' : '',
    ]
      .filter(Boolean)
      .join('; '),
    f.hook.cuts >= 2 ? 'Mở đầu bằng vài cảnh ngắn, mạnh.' : 'Mở đầu bằng câu hook nói thẳng vào vấn đề.',
  ]);
  const s = f.subtitles;
  rows.push([
    'Kiểu phụ đề',
    s.found
      ? [
          s.position ? `ở ${s.position} khung${s.posY !== undefined ? ` (~${Math.round(s.posY * 100)}% chiều cao)` : ''}` : '',
          s.sizePct ? `cỡ chữ ~${n(s.sizePct * 100)}% chiều cao` : '',
          s.color ? `màu ${s.color}` : '',
          s.outline ? `viền ${s.outlineColor ?? ''}`.trim() : 'không viền',
          s.box ? 'có nền sau chữ' : '',
          s.wordsPerLine ? `~${s.wordsPerLine} chữ/dòng` : '',
          s.linesPerCue ? `${s.linesPerCue} dòng/lần` : '',
          s.uppercase ? 'VIẾT HOA' : '',
          s.emphasis ? `nhấn: ${s.emphasis}${s.emphasisColor ? ` (${s.emphasisColor})` : ''}` : '',
          s.animation ?? '',
        ]
          .filter(Boolean)
          .join(', ')
      : f.aiReader
        ? 'Không thấy phụ đề trong video'
        : 'Chưa xác định (cần key Gemini để đọc kiểu phụ đề từ khung hình)',
    s.found ? 'Bấm "Áp dụng kiểu phụ đề" để dùng cho dự án.' : '',
  ]);
  rows.push([
    'Zoom / rung',
    `${f.motion.punchIns} zoom giật, ${f.motion.smoothZooms} zoom chậm (${n(f.motion.zoomsPerMinute)} lần/phút${f.motion.zoomInterval ? `, cách nhau ~${n(f.motion.zoomInterval)} giây` : ''}); rung nhẹ ${n(f.motion.shakesPerMinute)} lần/phút`,
    f.motion.zoomsPerMinute >= 1 ? 'Dùng Tỷ lệ (thu phóng) 105–115% ở các câu nhấn.' : 'Ít zoom: giữ khung ổn định.',
  ]);
  rows.push([
    'B-roll (cảnh xen)',
    f.broll.applicable
      ? f.broll.count
        ? `${f.broll.count} lần, chiếm ${Math.round(f.broll.share * 100)}% thời lượng, mỗi lần ~${n(f.broll.avgLength)} giây${f.broll.interval ? `, cách nhau ~${n(f.broll.interval)} giây` : ''}${f.broll.description ? `. ${f.broll.description}` : ''}`
        : 'Không xen B-roll: người nói xuất hiện suốt'
      : 'Không áp dụng (video không phải dạng người nói trước máy)',
    f.broll.applicable && f.broll.count ? 'Chèn ảnh minh họa vào làn Video với nhịp tương tự.' : '',
  ]);
  rows.push(['Nhạc nền', f.music.description, f.music.present && f.music.relative !== null ? `Đặt âm lượng nhạc ~${Math.round(f.music.relative * 100)}% so với giọng.` : '']);
  return rows;
}

function r1(v: number): number {
  return Math.round(v * 10) / 10;
}
function r2(v: number): number {
  return Math.round(v * 100) / 100;
}
