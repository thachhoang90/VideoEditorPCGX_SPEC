// 2.4 D — sound of the project: ducking ("Hạ nhạc khi có giọng") and its
// voice levels, sound settings. The ducking curve is computed here once per
// document (pure core/duck.ts) and read by the preview (media/player.ts), the
// timeline (drawn on the music clips) and the export (media/audioMix.ts).
import { create } from 'zustand';
import { docDuck, DUCK_RATE, type DocDuck, type LevelKey, type LevelTrack } from '../core/duck';
import { base64ToU8 } from '../core/bytes';
import { getTrack, items, updateItems } from '../core/tracks';
import type { AudioSettings, DuckSettings, ProjectDoc } from '../core/types';
import { computeEnergy } from '../media/energyClient';
import { assetRuntime, LEVEL_RATE, useAssets } from '../media/assets';
import { useEditor, toast } from './store';

interface VoiceState {
  /** Level of the main source's audio (key = source name + size + hash). */
  source: { key: string; levels: LevelTrack } | null;
  /** The source level is being measured. */
  busy: boolean;
  error?: string;
}

export const useVoice = create<VoiceState>(() => ({ source: null, busy: false }));

function sourceKey(doc: ProjectDoc): string | null {
  const s = doc.source;
  return s && s.hasAudio !== false ? `${s.name}|${s.size}|${s.hash1mb}` : null;
}

/** Level of the main source: the 100/s measure, else the analysis cache (50/s), else null. */
function sourceLevels(doc: ProjectDoc): LevelTrack | null {
  const key = sourceKey(doc);
  if (!key) return null;
  const v = useVoice.getState().source;
  if (v && v.key === key) return v.levels;
  const a = useEditor.getState().analysis?.audio;
  if (a?.energy) {
    try {
      return { rate: a.rate, energy: base64ToU8(a.energy) };
    } catch {
      return null;
    }
  }
  return null;
}

export function levelsOf(doc: ProjectDoc): (k: LevelKey) => LevelTrack | null {
  return (k) => {
    if (k === 'source') return sourceLevels(doc);
    const lv = assetRuntime(k.assetId)?.levels;
    return lv ? { rate: LEVEL_RATE, energy: lv } : null;
  };
}

let running: Promise<LevelTrack | null> | null = null;

/** Measure the level of the main source (once per source; background worker). */
export function ensureSourceLevels(): Promise<LevelTrack | null> {
  const { doc, sourceRef } = useEditor.getState();
  const key = sourceKey(doc);
  if (!key || !sourceRef || !doc.source) return Promise.resolve(null);
  const have = useVoice.getState().source;
  if (have?.key === key) return Promise.resolve(have.levels);
  if (running) return running;
  useVoice.setState({ busy: true, error: undefined });
  const job = computeEnergy(sourceRef, doc.source.duration);
  running = job.promise
    .then((env) => {
      const levels = { rate: env.rate, energy: env.energy };
      useVoice.setState({ source: { key, levels }, busy: false });
      return levels;
    })
    .catch((e) => {
      useVoice.setState({ busy: false, error: (e as Error).message });
      return null;
    })
    .finally(() => {
      running = null;
    });
  return running;
}

// ---------- the curve (memoised per document + levels) ----------

let memo: { doc: ProjectDoc; voice: VoiceState['source']; analysis: unknown; assets: unknown; duck: DocDuck | null } | null = null;

/** Ducking curve of the current document (null = nothing ducked). */
export function currentDuck(): DocDuck | null {
  const st = useEditor.getState();
  const doc = st.doc;
  const voice = useVoice.getState().source;
  const assets = useAssets.getState().map;
  const analysis = st.analysis?.audio;
  if (memo && memo.doc === doc && memo.voice === voice && memo.assets === assets && memo.analysis === analysis) return memo.duck;
  // only what the curve reads may invalidate it (tracks, sound settings, source)
  if (memo && memo.voice === voice && memo.assets === assets && memo.analysis === analysis && memo.doc.tracks === doc.tracks && memo.doc.audio === doc.audio && memo.doc.source === doc.source) {
    memo = { ...memo, doc };
    return memo.duck;
  }
  const duck = docDuck(doc, levelsOf(doc));
  memo = { doc, voice, analysis, assets, duck };
  return duck;
}

/** React: the curve, recomputed when the document or a level changes. */
export function useDuck(): DocDuck | null {
  useEditor((s) => s.doc);
  useEditor((s) => s.analysis);
  useVoice((s) => s.source);
  useAssets((s) => s.map);
  return currentDuck();
}

/** Start measuring the source when a clip gets ducked (called on every document change). */
export function watchDucking(): () => void {
  const check = () => {
    const d = currentDuck();
    if (d?.pending.includes('source') && !useVoice.getState().busy && !useVoice.getState().error) void ensureSourceLevels();
  };
  check();
  return useEditor.subscribe((s, p) => {
    if (s.doc !== p.doc || s.sourceRef !== p.sourceRef) check();
  });
}

/** Before an export: every voice level is measured, then the curve (null = nothing ducked). */
export async function duckForExport(onLabel?: (l: string) => void): Promise<{ rate: number; gain: Float32Array } | null> {
  let d = currentDuck();
  if (!d) return null;
  if (d.pending.includes('source')) {
    onLabel?.('Đang đo mức giọng để hạ nhạc…');
    await ensureSourceLevels();
    d = currentDuck();
    if (!d) return null;
    if (d.pending.includes('source')) toast('warning', 'Không đo được mức giọng của video gốc: nhạc không được hạ khi có giọng trong file xuất.', useVoice.getState().error, 9000);
  }
  return { rate: d.rate, gain: d.gain };
}

// ---------- settings ----------

export function setAudioSettings(label: string, patch: Partial<AudioSettings>): void {
  useEditor.getState().commit(label, (d) => ({ ...d, audio: { ...d.audio, ...patch } }));
}

export function setDuckSettings(patch: Partial<DuckSettings>, live = false): void {
  const fn = (d: ProjectDoc): ProjectDoc => ({ ...d, audio: { ...d.audio, duck: { ...d.audio?.duck, ...patch } } });
  if (live) useEditor.getState().liveUpdate(fn);
  else useEditor.getState().commit('Đổi cách hạ nhạc', fn);
}

/** Ducking on / off for some clips of the "Âm thanh thêm" lane. */
export function setClipDuck(ids: string[], on: boolean): void {
  useEditor.getState().commit(on ? 'Bật hạ nhạc khi có giọng' : 'Tắt hạ nhạc khi có giọng', (d) => updateItems(d, 'music', ids, { duck: on || undefined }));
  if (on) void ensureSourceLevels();
}

/** Mark clips of the "Âm thanh thêm" lane as voice-over (they lower the music too, and are never lowered). */
export function setClipVoice(ids: string[], on: boolean): void {
  useEditor.getState().commit(on ? 'Đánh dấu giọng đọc' : 'Bỏ đánh dấu giọng đọc', (d) => updateItems(d, 'music', ids, { voice: on || undefined }));
}

/** Ducking applies to anything (tests / UI hints). */
export function duckedCount(doc: ProjectDoc): number {
  if (getTrack(doc, 'music')?.muted) return 0;
  return items(doc, 'music').filter((c) => c.duck && !c.voice).length;
}

export { DUCK_RATE };
