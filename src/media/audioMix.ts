// Timeline audio renderer (runs in workers): the original audio of the video
// clips (in order, speed-changed with pitch preserved) mixed with the added
// audio clips (volume, speed, fades), resampled to one output rate.
// Produces fixed-size planar Float32 blocks.
import { AudioSampleSink, type Input } from 'mediabunny';
import type { AudioClip, Clip } from '../core/types';
import { clipDuration } from '../core/timeline';
import { Resampler, TimeStretcher } from '../core/timeStretch';
import { openInput, type SourceRef } from './source';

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
}

const EDGE_FADE = 0.005; // s, avoids clicks at cut points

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

/** Original audio of the main clips, back to back. */
async function* mainStream(job: MixJob): AsyncGenerator<Planar> {
  const input = job.main && !job.mainMuted ? openInput(job.main) : null;
  try {
    for (const c of job.clips) {
      const dur = clipDuration(c);
      const outLen = Math.round(dur * job.outRate);
      const fadeN = Math.round(EDGE_FADE * job.outRate);
      const gain = (i: number) => {
        let g = c.volume;
        if (i < fadeN) g *= i / fadeN;
        if (outLen - i < fadeN) g *= (outLen - i) / fadeN;
        return g;
      };
      yield* rangeStream(input, c.sourceStart, c.sourceEnd, c.speed || 1, job.outRate, job.channels, outLen, gain);
    }
  } finally {
    input?.dispose();
  }
}

/** One added-audio clip. */
async function* musicStream(job: MixJob, clip: AudioClip, source: SourceRef, outLen: number): AsyncGenerator<Planar> {
  const input = openInput(source);
  try {
    const fi = Math.round(clip.fadeIn * job.outRate);
    const fo = Math.round(clip.fadeOut * job.outRate);
    const fadeN = Math.round(EDGE_FADE * job.outRate);
    const full = Math.round(((clip.sourceEnd - clip.sourceStart) / clip.speed) * job.outRate);
    const gain = (i: number) => {
      let g = clip.volume;
      const inN = Math.max(fi, fadeN);
      const outN = Math.max(fo, fadeN);
      if (i < inN) g *= i / inN;
      if (full - i < outN) g *= Math.max(0, full - i) / outN;
      return g;
    };
    yield* rangeStream(input, clip.sourceStart, clip.sourceEnd, clip.speed || 1, job.outRate, job.channels, outLen, gain);
  } finally {
    input.dispose();
  }
}

/** Render the whole mix as consecutive blocks of `blockSize` samples (last one shorter). */
export async function* renderMix(job: MixJob, blockSize = 24000): AsyncGenerator<{ planes: Planar; start: number }> {
  const total = Math.round(job.duration * job.outRate);
  const main = new Reader(mainStream(job), job.channels);
  const music = (job.musicMuted ? [] : job.music)
    .map((m) => {
      const startIdx = Math.round(m.clip.start * job.outRate);
      const len = Math.round(((m.clip.sourceEnd - m.clip.sourceStart) / m.clip.speed) * job.outRate);
      return { ...m, startIdx, endIdx: Math.min(total, startIdx + len), reader: null as Reader | null };
    })
    .filter((m) => m.endIdx > m.startIdx && m.startIdx < total);
  try {
    for (let pos = 0; pos < total; pos += blockSize) {
      const n = Math.min(blockSize, total - pos);
      const planes = await main.read(n);
      for (const m of music) {
        if (m.endIdx <= pos || m.startIdx >= pos + n) continue;
        if (!m.reader) m.reader = new Reader(musicStream(job, m.clip, m.source, m.endIdx - m.startIdx), job.channels);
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
          m.reader = null;
          m.endIdx = -1; // finished
        }
      }
      for (const p of planes) for (let i = 0; i < p.length; i++) p[i] = p[i] > 1 ? 1 : p[i] < -1 ? -1 : p[i];
      yield { planes, start: pos / job.outRate };
    }
  } finally {
    await main.close();
    for (const m of music) await m.reader?.close();
  }
}

/** Planar blocks → interleaved-planar Float32Array for AudioSample(format 'f32-planar'). */
export function packPlanar(planes: Planar): Float32Array {
  const n = planes[0]?.length ?? 0;
  const out = new Float32Array(n * planes.length);
  planes.forEach((p, c) => out.set(p, c * n));
  return out;
}
