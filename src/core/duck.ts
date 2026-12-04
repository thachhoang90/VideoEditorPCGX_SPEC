// 2.4 D — "Hạ nhạc khi có giọng" (ducking). Pure: the voice level along the
// timeline (the original audio of the video clips, and the added audio clips
// marked as voice-over) → a gain curve for the music clips that have ducking
// on. The preview (GainNode ramps, media/player.ts) and the export mix
// (media/audioMix.ts) read the SAME curve, so they sound the same.
//
// Offline ducking can look ahead: the music is already down when the voice
// starts (it goes down during `attack` seconds BEFORE the voice), stays down
// through pauses shorter than `hold`, and comes back up over `release`
// seconds after the voice (+ hold). Ramps are linear in dB, so "xuống trong
// 0,15 s" is exactly 0,15 s.
import { byteToDb, DB_FLOOR } from './audioAnalysis';
import type { AudioClip, DuckSettings, ProjectDoc } from './types';
import { isImageClip, mainClips, timelineDuration } from './timeline';
import { audioClipDuration, getTrack, items } from './tracks';

export const DEFAULT_DUCK: DuckSettings = {
  depthDb: -12,
  thresholdDb: -40,
  attack: 0.15,
  release: 0.5,
  hold: 0.35,
};

/** Values per second of the voice level and of the gain curve. */
export const DUCK_RATE = 100;
/** Voice shorter than this (s) does not move the music (clicks, plosives). */
const MIN_VOICE = 0.06;

export const DUCK_LIMITS = {
  depthDb: { min: -40, max: -1 },
  thresholdDb: { min: -70, max: -10 },
  attack: { min: 0.02, max: 2 },
  release: { min: 0.05, max: 4 },
  hold: { min: 0, max: 3 },
} as const;

const clampN = (v: unknown, lo: number, hi: number, d: number) => {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : d;
  return Math.min(hi, Math.max(lo, n));
};

/** Settings of a project, missing / out-of-range values replaced by the defaults. */
export function normalizeDuck(v: Partial<DuckSettings> | undefined | null): DuckSettings {
  const o = (v ?? {}) as Partial<DuckSettings>;
  const out = {} as DuckSettings;
  for (const k of Object.keys(DEFAULT_DUCK) as Array<keyof DuckSettings>) out[k] = clampN(o[k], DUCK_LIMITS[k].min, DUCK_LIMITS[k].max, DEFAULT_DUCK[k]);
  return out;
}

export function duckSettings(doc: ProjectDoc): DuckSettings {
  return normalizeDuck(doc.audio?.duck);
}

/** Level of a recording over its own time: RMS dB coded as bytes (see audioAnalysis.ts), `rate` values per second. */
export interface LevelTrack {
  rate: number;
  energy: Uint8Array;
}

/** A stretch of the timeline whose sound counts as voice. */
export interface VoiceKey {
  /** Timeline range (s). */
  start: number;
  end: number;
  /** Time inside the recording at `start` (s) and its speed. */
  sourceStart: number;
  speed: number;
  /** Clip volume in dB (added to the measured level). */
  gainDb: number;
  levels: LevelTrack;
}

/** Where the level of a key comes from: the main source, or an added audio asset. */
export type LevelKey = 'source' | { assetId: string };

/**
 * Voice stretches of a project: the original audio of the video clips (where
 * it sounds, with its volume and its drag offset) and the added audio clips
 * marked `voice`. `levels` gives the measured level of a recording (null =
 * not measured yet: that stretch is ignored).
 */
export function voiceKeys(doc: ProjectDoc, levels: (k: LevelKey) => LevelTrack | null): VoiceKey[] {
  const out: VoiceKey[] = [];
  const audio = getTrack(doc, 'audio');
  const src = levels('source');
  if (src && doc.source?.hasAudio !== false && !audio?.muted) {
    for (const c of mainClips(doc)) {
      if (isImageClip(c) || c.volume <= 0) continue;
      const sp = c.speed || 1;
      let start = c.start + (c.audioOffset ?? 0);
      let sourceStart = c.sourceStart;
      if (start < 0) {
        sourceStart += -start * sp;
        start = 0;
      }
      const end = start + (c.sourceEnd - sourceStart) / sp;
      if (end > start) out.push({ start, end, sourceStart, speed: sp, gainDb: 20 * Math.log10(c.volume), levels: src });
    }
  }
  if (!getTrack(doc, 'music')?.muted) {
    for (const c of items(doc, 'music')) {
      if (!c.voice || c.volume <= 0) continue;
      const lv = levels({ assetId: c.assetId });
      if (!lv) continue;
      out.push({ start: c.start, end: c.start + audioClipDuration(c), sourceStart: c.sourceStart, speed: c.speed || 1, gainDb: 20 * Math.log10(c.volume), levels: lv });
    }
  }
  return out;
}

/** Loudest voice level (dB) at each 1/rate step of [0, duration); DB_FLOOR where nobody speaks. */
export function voiceLevel(keys: VoiceKey[], duration: number, rate = DUCK_RATE): Float32Array {
  const n = Math.max(0, Math.ceil(duration * rate));
  const out = new Float32Array(n).fill(DB_FLOOR);
  for (const k of keys) {
    const i0 = Math.max(0, Math.ceil(k.start * rate - 1e-6));
    const i1 = Math.min(n, Math.ceil(k.end * rate - 1e-6));
    const e = k.levels.energy;
    for (let i = i0; i < i1; i++) {
      const st = k.sourceStart + (i / rate - k.start) * k.speed;
      const j = Math.floor(st * k.levels.rate + 1e-6);
      if (j < 0 || j >= e.length) continue;
      const db = byteToDb(e[j]) + k.gainDb;
      if (db > out[i]) out[i] = db;
    }
  }
  return out;
}

/**
 * Gain curve (dB, 0 = untouched, `depthDb` = fully down) from a voice level
 * curve. Voice = level above the threshold for at least MIN_VOICE; pauses
 * shorter than `hold` stay down; the music goes down `attack` seconds before
 * the voice and comes back over `release` seconds after it (+ hold).
 */
export function duckCurve(level: Float32Array, rate: number, s: DuckSettings): Float32Array {
  const n = level.length;
  const target = new Float32Array(n);
  if (!n) return target;
  // voiced runs (short blips ignored), then extended by `hold` (bridges short pauses)
  const voiced = new Uint8Array(n);
  const minRun = Math.max(1, Math.round(MIN_VOICE * rate));
  for (let i = 0; i < n; ) {
    if (level[i] <= s.thresholdDb) {
      i++;
      continue;
    }
    let j = i;
    while (j < n && level[j] > s.thresholdDb) j++;
    if (j - i >= minRun) voiced.fill(1, i, j);
    i = j;
  }
  const holdN = Math.round(s.hold * rate);
  let last = -Infinity;
  for (let i = 0; i < n; i++) {
    if (voiced[i]) last = i;
    target[i] = i - last <= holdN ? s.depthDb : 0;
  }
  const depth = Math.abs(s.depthDb);
  const down = depth / Math.max(1, s.attack * rate); // dB per step
  const up = depth / Math.max(1, s.release * rate);
  // look ahead: go down before the voice (backward pass), come back slowly (forward pass)
  const g = target;
  for (let i = n - 2; i >= 0; i--) g[i] = Math.min(g[i], g[i + 1] + down);
  for (let i = 1; i < n; i++) g[i] = Math.min(g[i], g[i - 1] + up);
  // float steps leave -0,00001 dB at the end of a ramp: snap to "untouched"
  for (let i = 0; i < n; i++) if (g[i] > -1e-3) g[i] = 0;
  return g;
}

/** dB curve → linear gain curve (what the mixers multiply by). */
export function curveToGain(db: Float32Array): Float32Array {
  const out = new Float32Array(db.length);
  for (let i = 0; i < db.length; i++) out[i] = db[i] >= 0 ? 1 : Math.pow(10, db[i] / 20);
  return out;
}

/** Linear gain at timeline time t (linear interpolation between the curve points; 1 outside). */
export function gainAt(curve: { rate: number; gain: Float32Array } | null | undefined, t: number): number {
  if (!curve || !curve.gain.length) return 1;
  const f = t * curve.rate;
  if (f <= 0) return curve.gain[0];
  const i = Math.floor(f);
  if (i >= curve.gain.length - 1) return curve.gain[curve.gain.length - 1];
  const u = f - i;
  return curve.gain[i] * (1 - u) + curve.gain[i + 1] * u;
}

/** A clip of the "Âm thanh thêm" lane is ducked: ducking on and it is not a voice itself. */
export function isDucked(c: AudioClip): boolean {
  return !!c.duck && !c.voice;
}

export interface DocDuck {
  rate: number;
  /** dB (for drawing) and linear gain (for mixing), index i ↔ timeline time i / rate. */
  db: Float32Array;
  gain: Float32Array;
  /** Recordings whose level is still unknown (the curve ignores them for now). */
  pending: LevelKey[];
}

/**
 * The project's ducking curve, or null when no clip is ducked. `levels` as in
 * voiceKeys; keys not measured yet are listed in `pending`.
 */
export function docDuck(doc: ProjectDoc, levels: (k: LevelKey) => LevelTrack | null): DocDuck | null {
  const music = getTrack(doc, 'music');
  if (music?.muted || !items(doc, 'music').some(isDucked)) return null;
  const pending: LevelKey[] = [];
  const probe = (k: LevelKey) => {
    const v = levels(k);
    if (!v) pending.push(k);
    return v;
  };
  // which recordings are needed (to report the missing ones)
  if (doc.source?.hasAudio !== false && mainClips(doc).some((c) => !isImageClip(c))) probe('source');
  const seen = new Set<string>();
  for (const c of items(doc, 'music')) {
    if (!c.voice || seen.has(c.assetId)) continue;
    seen.add(c.assetId);
    probe({ assetId: c.assetId });
  }
  const keys = voiceKeys(doc, levels);
  const end = Math.max(timelineDuration(doc), ...items(doc, 'music').map((c) => c.start + audioClipDuration(c)));
  const db = duckCurve(voiceLevel(keys, end, DUCK_RATE), DUCK_RATE, duckSettings(doc));
  return { rate: DUCK_RATE, db, gain: curveToGain(db), pending };
}
