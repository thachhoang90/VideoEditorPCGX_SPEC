// Timeline audio renderer (runs in workers): the original audio of the video
// clips (at their timeline places, speed-changed with pitch preserved; gaps
// and image clips are silent) mixed with the added audio clips (volume,
// speed, fades), resampled to one output rate.
// Produces fixed-size planar Float32 blocks.
import { AudioSampleSink, type Input } from 'mediabunny';
import type { AudioClip, Clip, SfxClip } from '../core/types';
import { Resampler, TimeStretcher } from '../core/timeStretch';
import { gainAt, isDucked } from '../core/duck';
import { openInput, type SourceRef } from './source';
import { sfxClipSamples, type PcmSound } from '../audio/sfxRender';
import { EDGE_FADE, mainAudioPieces, pieceGain, type XWindow } from '../core/xfade';

export interface MixJob {
  main: SourceRef | null;
  clips: Clip[];
  mainMuted: boolean;
  music: Array<{ clip: AudioClip; source: SourceRef }>;
  musicMuted: boolean;
  outRate: number;
  channels: number;
  /** Total length of the mix (s) — the timeline duration. */
  duration: number;
  /** 2.4 D: ducking curve (linear gain, `rate` values per second of timeline) for the music clips with duck on. */
  duck?: { rate: number; gain: Float32Array } | null;
  /** 2.4 D: sound effects lane (generated sounds are made here; user sounds come decoded, by hash). */
  sfx?: SfxClip[];
  sfxMuted?: boolean;
  userSounds?: Record<string, PcmSound>;
  /** 2.4 D: crossfade at the cuts of the original audio (core/xfade.ts). */
  xfade?: { ms?: number; sourceDuration: number };
}

type Planar = Float32Array[];

/** Pulls exact sample counts from an async generator of planar chunks. */
class Reader {
  private buf: Planar;
  private len = 0;
  private done = false;
  constructor(
    private readonly gen: AsyncGenerator<Planar>,
    channels: number,
  ) {
    this.buf = Array.from({ length: channels }, () => new Float32Array(0));
  }
  async read(n: number): Promise<Planar> {
    while (this.len < n && !this.done) {
      const r = await this.gen.next();
      if (r.done) {
        this.done = true;
        break;
      }
      const add = r.value[0]?.length ?? 0;
      if (!add) continue;
      this.buf = this.buf.map((b, c) => {
        const nb = new Float32Array(this.len + add);
        nb.set(b.subarray(0, this.len));
        nb.set(r.value[Math.min(c, r.value.length - 1)], this.len);
        return nb;
      });
      this.len += add;
    }
    const take = Math.min(n, this.len);
    const out = this.buf.map((b) => {
      const o = new Float32Array(n);
      o.set(b.subarray(0, take));
      return o;
    });
    this.buf = this.buf.map((b) => b.slice(take));
    this.len -= take;
    return out;
  }
  async close(): Promise<void> {
    await this.gen.return(undefined as never);
  }
}

/**
 * Audio of one source range, speed-changed and resampled, with an exact
 * output length of `outLen` samples. `gain(i)` gives the gain for output
 * sample i (envelopes, fades).
 */
async function* rangeStream(
  input: Input | null,
  from: number,
  to: number,
  speed: number,
  outRate: number,
  channels: number,
  outLen: number,
  gain: (i: number) => number,
): AsyncGenerator<Planar> {
  let produced = 0;
  const emit = (p: Planar): Planar | null => {
    const n = Math.min(p[0]?.length ?? 0, outLen - produced);
    if (n <= 0) return null;
    const out = Array.from({ length: channels }, (_, c) => {
      const src = p[Math.min(c, p.length - 1)];
      const o = new Float32Array(n);
      for (let i = 0; i < n; i++) o[i] = src[i] * gain(produced + i);
      return o;
    });
    produced += n;
    return out;
  };
  const track = input ? await input.getPrimaryAudioTrack() : null;
  if (track && to > from) {
    const sr = await track.getSampleRate();
    const stretch = new TimeStretcher(channels, sr, speed);
    const resample = new Resampler(channels, sr, outRate);
    const sink = new AudioSampleSink(track);
    let cursor = from; // source time already delivered (fills gaps with silence)
    for await (const s of sink.samples(from, to)) {
      try {
        const s0 = s.timestamp;
        const i0 = Math.max(0, Math.round((from - s0) * sr));
        const i1 = Math.min(s.numberOfFrames, Math.round((to - s0) * sr));
        if (i1 <= i0) continue;
        const startT = s0 + i0 / sr;
        const parts: Planar[] = [];
        if (startT - cursor > 1 / sr) parts.push(Array.from({ length: channels }, () => new Float32Array(Math.round((startT - cursor) * sr))));
        const len = i1 - i0;
        const srcCh = s.numberOfChannels;
        const planes: Planar = [];
        for (let c = 0; c < channels; c++) {
          const plane = new Float32Array(len);
          s.copyTo(plane, { planeIndex: Math.min(c, srcCh - 1), format: 'f32-planar', frameOffset: i0, frameCount: len });
          planes.push(plane);
        }
        if (channels === 1 && srcCh > 1) {
          // mono mix-down
          const tmp = new Float32Array(len);
          for (let c = 0; c < srcCh; c++) {
            const p = new Float32Array(len);
            s.copyTo(p, { planeIndex: c, format: 'f32-planar', frameOffset: i0, frameCount: len });
            for (let i = 0; i < len; i++) tmp[i] += p[i] / srcCh;
          }
          planes[0] = tmp;
        }
        parts.push(planes);
        cursor = startT + len / sr;
        for (const p of parts) {
          const r = emit(resample.push(stretch.push(p)));
          if (r) yield r;
        }
      } finally {
        s.close();
      }
      if (produced >= outLen) return;
    }
    const tail = emit(resample.push(stretch.flush()));
    if (tail) yield tail;
  }
  // pad to the exact length (keeps audio aligned with the video)
  while (produced < outLen) {
    const n = Math.min(outRate, outLen - produced);
    const z = Array.from({ length: channels }, () => new Float32Array(n));
    produced += n;
    yield z;
  }
}

/** One positioned piece of audio on the timeline. */
interface Entry {
  start: number;
  sourceStart: number;
  sourceEnd: number;
  speed: number;
  volume: number;
  fadeIn: number;
  fadeOut: number;
  /** null = the main source (shared input). */
  source: SourceRef | null;
  /** 2.4 D: follows the ducking curve. */
  duck?: boolean;
  /** 2.4 D: original audio — crossfades at its cuts instead of the edge fades. */
  main?: { xIn?: XWindow; xOut?: XWindow };
}

/**
 * Everything that sounds: the original audio of each video clip, placed where
 * the clip is (plus its audioOffset when dragged away on the audio lane), and
 * the added audio clips. Image clips and gaps are silent.
 */
function mixEntries(job: MixJob): Entry[] {
  const out: Entry[] = [];
  if (job.main && !job.mainMuted) {
    // one plan with the preview: splits merged, equal-power crossfade after each cut
    for (const p of mainAudioPieces(job.clips, job.xfade?.sourceDuration ?? 0, job.xfade?.ms)) {
      out.push({ start: p.start, sourceStart: p.sourceStart, sourceEnd: p.sourceEnd, speed: p.speed, volume: p.volume, fadeIn: 0, fadeOut: 0, source: null, main: { xIn: p.xIn, xOut: p.xOut } });
    }
  }
  if (!job.musicMuted) for (const m of job.music) out.push({ ...m.clip, speed: m.clip.speed || 1, source: m.source, duck: isDucked(m.clip) });
  return out;
}

/** One entry, with fades (at least a few ms at each edge against clicks). */
async function* entryStream(job: MixJob, e: Entry, input: Input | null, outLen: number): AsyncGenerator<Planar> {
  const fi = Math.round(e.fadeIn * job.outRate);
  const fo = Math.round(e.fadeOut * job.outRate);
  const fadeN = Math.round(EDGE_FADE * job.outRate);
  const full = Math.round(((e.sourceEnd - e.sourceStart) / e.speed) * job.outRate);
  const duck = e.duck && job.duck ? job.duck : null;
  const t0 = Math.round(e.start * job.outRate) / job.outRate;
  const main = e.main;
  const t1 = t0 + full / job.outRate;
  const gain = (i: number) => {
    let g = e.volume;
    if (main) return g * pieceGain(main, t0, t1, t0 + i / job.outRate);
    if (duck) g *= gainAt(duck, t0 + i / job.outRate);
    const inN = Math.max(fi, fadeN);
    const outN = Math.max(fo, fadeN);
    if (i < inN) g *= i / inN;
    if (full - i < outN) g *= Math.max(0, full - i) / outN;
    return g;
  };
  yield* rangeStream(input, e.sourceStart, e.sourceEnd, e.speed, job.outRate, job.channels, outLen, gain);
}

/** Render the whole mix as consecutive blocks of `blockSize` samples (last one shorter). */
export async function* renderMix(job: MixJob, blockSize = 24000): AsyncGenerator<{ planes: Planar; start: number }> {
  const total = Math.round(job.duration * job.outRate);
  const mainInput = job.main && !job.mainMuted ? openInput(job.main) : null;
  const list = mixEntries(job)
    .map((e) => {
      const startIdx = Math.round(e.start * job.outRate);
      const len = Math.round(((e.sourceEnd - e.sourceStart) / e.speed) * job.outRate);
      return { e, startIdx, endIdx: Math.min(total, startIdx + len), reader: null as Reader | null, input: null as Input | null };
    })
    .filter((m) => m.endIdx > m.startIdx && m.startIdx < total)
    .sort((a, b) => a.startIdx - b.startIdx);
  const fx = (job.sfxMuted ? [] : job.sfx ?? [])
    .map((clip) => {
      const startIdx = Math.round(clip.start * job.outRate);
      return { clip, startIdx, endIdx: Math.min(total, startIdx + Math.round(clip.duration * job.outRate)), data: null as Float32Array | null };
    })
    .filter((x) => x.endIdx > x.startIdx && x.clip.volume > 0);
  try {
    for (let pos = 0; pos < total; pos += blockSize) {
      const n = Math.min(blockSize, total - pos);
      const planes: Planar = Array.from({ length: job.channels }, () => new Float32Array(n));
      for (const m of list) {
        if (m.endIdx <= pos || m.startIdx >= pos + n) continue;
        if (!m.reader) {
          m.input = m.e.source ? openInput(m.e.source) : null;
          m.reader = new Reader(entryStream(job, m.e, m.e.source ? m.input : mainInput, m.endIdx - m.startIdx), job.channels);
        }
        const a = Math.max(pos, m.startIdx);
        const b = Math.min(pos + n, m.endIdx);
        const part = await m.reader.read(b - a);
        for (let c = 0; c < job.channels; c++) {
          const dst = planes[c];
          const src = part[c];
          for (let i = 0; i < b - a; i++) dst[a - pos + i] += src[i];
        }
        if (b >= m.endIdx) {
          await m.reader.close();
          m.input?.dispose();
          m.reader = null;
          m.input = null;
          m.endIdx = -1; // finished
        }
      }
      // 2.4 D: sound effects (mono, same samples as the preview), centred
      for (const x of fx) {
        if (x.endIdx <= pos || x.startIdx >= pos + n) continue;
        if (!x.data) x.data = sfxClipSamples(x.clip, job.outRate, (h) => job.userSounds?.[h] ?? null) ?? new Float32Array(0);
        const a = Math.max(pos, x.startIdx);
        const b = Math.min(pos + n, x.endIdx, x.startIdx + x.data.length);
        for (let c = 0; c < job.channels; c++) {
          const dst = planes[c];
          for (let i = a; i < b; i++) dst[i - pos] += x.data[i - x.startIdx];
        }
        if (pos + n >= x.endIdx) x.data = new Float32Array(0); // done: free it
      }
      for (const p of planes) for (let i = 0; i < p.length; i++) p[i] = p[i] > 1 ? 1 : p[i] < -1 ? -1 : p[i];
      yield { planes, start: pos / job.outRate };
    }
  } finally {
    for (const m of list) {
      await m.reader?.close();
      m.input?.dispose();
    }
    mainInput?.dispose();
  }
}

/** Planar blocks → interleaved-planar Float32Array for AudioSample(format 'f32-planar'). */
export function packPlanar(planes: Planar): Float32Array {
  const n = planes[0]?.length ?? 0;
  const out = new Float32Array(n * planes.length);
  planes.forEach((p, c) => out.set(p, c * n));
  return out;
}
