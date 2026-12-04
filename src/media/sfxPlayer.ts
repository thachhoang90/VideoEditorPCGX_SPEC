// 2.4 D — sound effects in the preview: each clip of the "Tiếng hiệu ứng"
// lane is an AudioBuffer made by the SAME function as the export mix
// (audio/sfxRender.ts), started on the AudioContext clock a little ahead of
// time so it lands on its sample. The offline render (tests) uses the same
// scheduling as the live one.
import type { ProjectDoc, SfxClip } from '../core/types';
import { getTrack, items } from '../core/tracks';
import { sfxClipSamples } from '../audio/sfxRender';
import { userPcm } from '../state/soundActions';

/** Sounds starting within this many seconds ahead are scheduled now. */
const LOOKAHEAD = 0.3;

function renderKey(c: SfxClip): string {
  return `${JSON.stringify(c.sound)}|${c.offset}|${c.duration}|${c.volume}`;
}

const bufferCache = new Map<string, AudioBuffer>();

/** AudioBuffer of a clip at the context's rate (null: user sound missing). */
export function sfxBuffer(ctx: BaseAudioContext, c: SfxClip): AudioBuffer | null {
  const key = `${renderKey(c)}|${ctx.sampleRate}`;
  const hit = bufferCache.get(key);
  if (hit) return hit;
  const data = sfxClipSamples(c, ctx.sampleRate, userPcm);
  if (!data) return null;
  const buf = ctx.createBuffer(1, data.length, ctx.sampleRate);
  buf.copyToChannel(data as Float32Array<ArrayBuffer>, 0);
  if (bufferCache.size > 200) bufferCache.delete(bufferCache.keys().next().value as string);
  bufferCache.set(key, buf);
  return buf;
}

/** Sound effects that sound at timeline time t (lane not muted). */
export function sfxClips(doc: ProjectDoc): SfxClip[] {
  return getTrack(doc, 'sfx')?.muted ? [] : items(doc, 'sfx').filter((c) => c.volume > 0);
}

/**
 * Start clip c on `ctx` so that its sample at timeline time `t` plays at
 * context time `at` (t may be inside the clip: it starts part-way).
 * Returns the source node, or null when nothing is left to play.
 */
export function startSfx(ctx: BaseAudioContext, dest: AudioNode, c: SfxClip, t: number, at: number): AudioBufferSourceNode | null {
  const buf = sfxBuffer(ctx, c);
  if (!buf) return null;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.connect(dest);
  const delay = c.start - t;
  if (delay >= 0) src.start(at + delay);
  else {
    // sample-exact offset (the export places the clip at round(start × rate))
    const off = Math.round(-delay * ctx.sampleRate) / ctx.sampleRate;
    if (off >= buf.duration - 0.002) return null;
    src.start(at, off);
  }
  return src;
}

interface Voice {
  src: AudioBufferSourceNode;
  key: string;
}

/** Live sound effects of the preview engine. */
export class SfxVoices {
  private voices = new Map<string, Voice>();
  /** Clips already played since the last start / seek (not started again when the clock is a hair behind). */
  private played = new Set<string>();
  /** Test hook: every start (timeline time of the clip start, context time it was scheduled at). */
  trace: Array<{ id: string; t: number; when: number }> | null = null;

  constructor(private readonly ctx: () => AudioContext | null) {}

  /** Keep in step with the playhead: called on every frame while playing. */
  sync(doc: ProjectDoc, t: number, playing: boolean): void {
    const ctx = this.ctx();
    if (!ctx || !playing) {
      this.stopAll();
      return;
    }
    const alive = new Set<string>();
    for (const c of sfxClips(doc)) {
      const end = c.start + c.duration;
      const key = `${renderKey(c)}|${c.start}`;
      const v = this.voices.get(c.id);
      if (v?.key === key) {
        alive.add(c.id);
        continue;
      }
      if (v) this.stop(c.id);
      if (end <= t + 0.002 || c.start > t + LOOKAHEAD || (!v && this.played.has(key + c.id))) continue;
      const src = startSfx(ctx, ctx.destination, c, t, ctx.currentTime);
      if (!src) continue;
      alive.add(c.id);
      const voice = { src, key };
      src.onended = () => {
        if (this.voices.get(c.id) === voice) this.voices.delete(c.id);
      };
      this.voices.set(c.id, voice);
      this.played.add(key + c.id);
      this.trace?.push({ id: c.id, t, when: ctx.currentTime });
    }
    // clips deleted or changed (a sound that is already ending is left alone by onended)
    for (const id of [...this.voices.keys()]) if (!alive.has(id)) this.stop(id);
  }

  private stop(id: string): void {
    const v = this.voices.get(id);
    if (!v) return;
    this.voices.delete(id);
    try {
      v.src.stop();
    } catch {
      /* not started / already stopped */
    }
  }

  /** Pause, seek: everything stops; sync() starts again from the new time. */
  stopAll(): void {
    for (const id of [...this.voices.keys()]) this.stop(id);
    this.played.clear();
  }
}

/**
 * Tests: the sound effects of [from, from + dur) as the preview plays them,
 * rendered offline (mono, `rate` Hz). Compared with the exported file.
 */
export async function renderSfxPreview(doc: ProjectDoc, from: number, dur: number, rate = 48000): Promise<Float32Array> {
  const ctx = new OfflineAudioContext(1, Math.round(dur * rate), rate);
  for (const c of sfxClips(doc)) {
    if (c.start + c.duration <= from || c.start >= from + dur) continue;
    startSfx(ctx, ctx.destination, c, from, 0);
  }
  const out = await ctx.startRendering();
  return out.getChannelData(0).slice();
}
