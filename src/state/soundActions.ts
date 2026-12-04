// 2.4 D — "Tiếng hiệu ứng": listening in the library, adding to the lane,
// automatic sounds for graphics (switch, "Gắn tiếng cho mọi đồ họa", sound
// sets of the style kits), and the user's own sounds (.wav / .mp3 / .m4a kept
// in the app's storage by SHA-256 like imported fonts; the project stores the
// hash and the name, and warns when one is missing on this machine).
import { create } from 'zustand';
import type { ProjectDoc, SfxClip, SfxKind, SfxSound } from '../core/types';
import { addSfxClips, genSound, makeSfxClip, SFX_INFO, soundLength } from '../core/sfx';
import { getTrack, items } from '../core/tracks';
import { attachSounds, projectSfxSet, sfxSetById, soundsForGraphic, type SfxSetDef } from '../audio/sfxSets';
import { clearUserSoundCache, soundSamples, type PcmSound } from '../audio/sfxRender';
import { kitById } from '../graphics/theme';
import { templateById } from '../graphics/model';
import { idbAll, idbDelete, idbGet, idbSet } from '../storage/idb';
import { select, toast, useEditor } from './store';
import { usePlayback } from './playback';
import { setAudioSettings } from './audioActions';

/** Drag data of a sound dragged from the library onto the timeline (JSON SfxSound). */
export const SFX_DND_TYPE = 'application/x-pcgx-sfx';

// ---------------- sound set ----------------

const kitSet = (id: string | undefined) => kitById(id)?.sfxSet;

/** Sound set the automatic sounds of this project use. */
export function currentSfxSet(doc: ProjectDoc = useEditor.getState().doc): SfxSetDef {
  return projectSfxSet(doc, kitSet);
}

/** The style kit applied suggests a sound set and the automatic sounds are off. */
export function kitSuggestsSounds(doc: ProjectDoc): SfxSetDef | null {
  if (doc.audio?.autoSfx) return null;
  return sfxSetById(kitSet(doc.styleKit)) ?? null;
}

/** Sounds the automatic attach adds for a new graphic (empty when the switch is off). */
export function autoSoundsFor(doc: ProjectDoc, graphicId: string): SfxClip[] {
  if (!doc.audio?.autoSfx) return [];
  const g = items(doc, 'graphic').find((x) => x.id === graphicId);
  return g ? soundsForGraphic(g, templateById(g.templateId), currentSfxSet(doc)) : [];
}

/** Doc with the automatic sounds of these graphics added (switch on), else unchanged. */
export function withAutoSounds(doc: ProjectDoc, graphicIds: string[]): ProjectDoc {
  if (!doc.audio?.autoSfx) return doc;
  return attachSounds(doc, templateById, currentSfxSet(doc), graphicIds).doc;
}

export function setAutoSfx(on: boolean): void {
  setAudioSettings(on ? 'Bật tự gắn tiếng hiệu ứng' : 'Tắt tự gắn tiếng hiệu ứng', { autoSfx: on || undefined });
}

export function setSfxSet(id: string | undefined): void {
  const set = sfxSetById(id);
  setAudioSettings(`Bộ tiếng: ${set?.name ?? 'theo bộ phong cách'}`, { sfxSet: set ? set.id : undefined });
}

/** "Gắn tiếng cho mọi đồ họa": graphics without a sound get theirs (one undo step). */
export function attachAllSounds(): { graphics: number; sounds: number } {
  const st = useEditor.getState();
  const r = attachSounds(st.doc, templateById, currentSfxSet(st.doc));
  if (!r.sounds) {
    toast('info', items(st.doc, 'graphic').length ? 'Mọi đồ họa đã có tiếng (hoặc mẫu không gợi ý tiếng nào).' : 'Chưa có đồ họa nào trên timeline.');
    return { graphics: 0, sounds: 0 };
  }
  st.commit(`Gắn tiếng cho ${r.graphics} đồ họa`, () => r.doc);
  toast('success', `Đã gắn ${r.sounds} tiếng cho ${r.graphics} đồ họa (bộ "${currentSfxSet(st.doc).name}"). Ctrl+Z để bỏ.`);
  return { graphics: r.graphics, sounds: r.sounds };
}

// ---------------- adding / listening ----------------

/** Add a sound to the lane at t (row: the lane row it was dropped on). */
export function addSfxAt(sound: SfxSound, t: number, row = 0): SfxClip {
  const clip = makeSfxClip(sound, Math.max(0, t), { row });
  useEditor.getState().commit('Thêm tiếng hiệu ứng', (d) => addSfxClips(d, [clip]));
  select('sfx', [clip.id]);
  return clip;
}

/** Add a generated sound at the playhead. */
export function addGenAtPlayhead(kind: SfxKind, seed = 1): SfxClip {
  return addSfxAt(genSound(kind, { seed }), usePlayback.getState().time);
}

let ctx: AudioContext | null = null;
let playing: { src: AudioBufferSourceNode; key: string } | null = null;

export const useSfxListen = create<{ key: string | null }>(() => ({ key: null }));

export function soundKey(s: SfxSound): string {
  return 'gen' in s ? `${s.gen}|${s.seed}|${s.len}|${s.bright}` : `u|${s.user}`;
}

/** Play a sound once (library, editor); calling again with the same sound stops it. */
export async function listen(sound: SfxSound, volume = 1): Promise<void> {
  const key = soundKey(sound);
  const was = playing?.key;
  stopListening();
  if (was === key) return;
  try {
    ctx ??= new AudioContext();
    await ctx.resume();
    if (!('gen' in sound)) await ensureDecoded([sound.user]);
    const data = soundSamples(sound, ctx.sampleRate, userPcm);
    if (!data) {
      toast('warning', `Không có file tiếng "${'name' in sound ? sound.name : ''}" trên máy này.`);
      return;
    }
    const buf = ctx.createBuffer(1, data.length, ctx.sampleRate);
    buf.copyToChannel(data as Float32Array<ArrayBuffer>, 0);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const g = ctx.createGain();
    g.gain.value = volume;
    src.connect(g).connect(ctx.destination);
    src.onended = () => {
      if (playing?.src === src) {
        playing = null;
        useSfxListen.setState({ key: null });
      }
    };
    src.start();
    playing = { src, key };
    useSfxListen.setState({ key });
  } catch (e) {
    toast('error', `Không phát được tiếng: ${(e as Error).message}`);
  }
}

export function stopListening(): void {
  if (playing) {
    try {
      playing.src.stop();
    } catch {
      /* already stopped */
    }
    playing = null;
  }
  useSfxListen.setState({ key: null });
}

// ---------------- the user's sounds ----------------

export interface UserSound {
  hash: string;
  name: string;
  /** Seconds. */
  duration: number;
  size: number;
  added: string;
}

interface StoredSound extends UserSound {
  data: ArrayBuffer;
}

interface SoundsState {
  user: UserSound[];
  loaded: boolean;
  /** Bumped when user sounds were decoded (outlines, preview buffers can be made). */
  ver: number;
}

export const useSounds = create<SoundsState>(() => ({ user: [], loaded: false, ver: 0 }));

const MAX_SOUND_BYTES = 20 * 1024 * 1024;
const MAX_SOUND_SECONDS = 30;
const EXT = /\.(wav|mp3|m4a)$/i;

/** Decoded user sounds (mono), by hash. */
const decoded = new Map<string, PcmSound>();

/** The decoded samples of a user sound, if decoded already (see ensureDecoded). */
export function userPcm(hash: string): PcmSound | null {
  return decoded.get(hash) ?? null;
}

async function sha256(buf: ArrayBuffer): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', buf);
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** File bytes → mono samples at the file's rate. */
async function decodeMono(data: ArrayBuffer): Promise<PcmSound> {
  const ac = new OfflineAudioContext(1, 1, 48000);
  const buf = await ac.decodeAudioData(data.slice(0));
  const n = buf.length;
  const out = new Float32Array(n);
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const ch = buf.getChannelData(c);
    for (let i = 0; i < n; i++) out[i] += ch[i] / buf.numberOfChannels;
  }
  return { rate: buf.sampleRate, data: out };
}

/** Read the list of the user's sounds (once). */
export async function loadUserSounds(): Promise<UserSound[]> {
  if (useSounds.getState().loaded) return useSounds.getState().user;
  const list = await idbAll<StoredSound>('sounds').catch(() => [] as StoredSound[]);
  const user = list.map(({ data: _d, ...u }) => u).sort((a, b) => a.name.localeCompare(b.name, 'vi'));
  useSounds.setState({ user, loaded: true });
  return user;
}

/** Decode the user sounds `hashes` (from storage) when not done yet. Returns the hashes not found. */
export async function ensureDecoded(hashes: string[]): Promise<string[]> {
  const missing: string[] = [];
  let added = 0;
  for (const h of new Set(hashes)) {
    if (decoded.has(h)) continue;
    const s = await idbGet<StoredSound>('sounds', h).catch(() => undefined);
    if (!s) {
      missing.push(h);
      continue;
    }
    try {
      decoded.set(h, await decodeMono(s.data));
      added++;
    } catch {
      missing.push(h);
    }
  }
  if (added) useSounds.setState((st) => ({ ver: st.ver + 1 }));
  return missing;
}

export class SoundImportError extends Error {}

/** Import sound files into the user's folder. Returns the sounds added (or already there). */
export async function importSoundFiles(files: File[]): Promise<UserSound[]> {
  await loadUserSounds();
  const out: UserSound[] = [];
  const errors: string[] = [];
  for (const f of files) {
    try {
      if (!EXT.test(f.name)) throw new SoundImportError(`"${f.name}": chỉ nhận .wav, .mp3, .m4a.`);
      if (f.size > MAX_SOUND_BYTES) throw new SoundImportError(`"${f.name}" lớn quá ${MAX_SOUND_BYTES / 1024 / 1024} MB.`);
      const data = await f.arrayBuffer();
      const hash = await sha256(data);
      const have = useSounds.getState().user.find((u) => u.hash === hash);
      if (have) {
        out.push(have);
        continue;
      }
      let pcm: PcmSound;
      try {
        pcm = await decodeMono(data);
      } catch {
        throw new SoundImportError(`"${f.name}": không đọc được âm thanh (file hỏng hoặc định dạng lạ).`);
      }
      const duration = pcm.data.length / pcm.rate;
      if (duration > MAX_SOUND_SECONDS) throw new SoundImportError(`"${f.name}" dài ${duration.toFixed(0)} giây: tiếng hiệu ứng tối đa ${MAX_SOUND_SECONDS} giây (nhạc nền hãy thêm ở mục Âm thanh thêm).`);
      if (duration < 0.02) throw new SoundImportError(`"${f.name}" ngắn quá.`);
      const u: UserSound = { hash, name: f.name.replace(EXT, '').slice(0, 80) || 'Tiếng nhập', duration, size: f.size, added: new Date().toISOString() };
      await idbSet('sounds', hash, { ...u, data } satisfies StoredSound);
      decoded.set(hash, pcm);
      useSounds.setState((s) => ({ user: [...s.user, u].sort((a, b) => a.name.localeCompare(b.name, 'vi')), ver: s.ver + 1 }));
      out.push(u);
    } catch (e) {
      errors.push(e instanceof SoundImportError ? e.message : `"${f.name}": ${(e as Error).message}`);
    }
  }
  if (errors.length) toast('error', errors.join(' '), undefined, 9000);
  else if (out.length) toast('success', `Đã thêm ${out.length} tiếng vào thư mục tiếng của bạn.`);
  return out;
}

/** Remove a sound from the user's folder (projects that use it then report it missing). */
export async function removeUserSound(hash: string): Promise<void> {
  await idbDelete('sounds', hash).catch(() => {});
  decoded.delete(hash);
  clearUserSoundCache();
  useSounds.setState((s) => ({ user: s.user.filter((u) => u.hash !== hash) }));
}

/** A user sound as a clip sound. */
export function userSoundRef(u: UserSound): SfxSound {
  return { user: u.hash, name: u.name, duration: u.duration };
}

/** User sounds a project uses that are not on this machine (names). */
export async function missingUserSounds(doc: ProjectDoc): Promise<string[]> {
  const used = new Map<string, string>();
  for (const c of items(doc, 'sfx')) if (!('gen' in c.sound)) used.set(c.sound.user, c.sound.name);
  if (!used.size) return [];
  const gone = await ensureDecoded([...used.keys()]);
  return gone.map((h) => used.get(h)!);
}

/** Decoded user sounds of the clips (export): by hash; missing ones are left out. */
export async function userSoundsFor(clips: SfxClip[]): Promise<Record<string, PcmSound>> {
  const hashes = clips.flatMap((c) => ('gen' in c.sound ? [] : [c.sound.user]));
  if (!hashes.length) return {};
  await ensureDecoded(hashes);
  const out: Record<string, PcmSound> = {};
  for (const h of hashes) {
    const p = decoded.get(h);
    if (p) out[h] = p;
  }
  return out;
}

/**
 * Warn once per project when it uses user sounds that are not on this machine
 * (opened on another computer, or removed from the folder). Returns a stop function.
 */
export function watchMissingSounds(): () => void {
  let lastKey = '';
  const check = (doc: ProjectDoc) => {
    const users = items(doc, 'sfx').filter((c) => !('gen' in c.sound));
    const key = `${doc.source?.hash1mb ?? ''}|${users.map((c) => (c.sound as { user: string }).user).sort().join(',')}`;
    if (!users.length || key === lastKey) return;
    lastKey = key;
    void missingUserSounds(doc).then((names) => {
      if (names.length) toast('warning', `Dự án dùng tiếng không có trên máy này: ${Array.from(new Set(names)).join(', ')}. Các tiếng đó sẽ im khi xem và khi xuất; nhập lại file vào "Tiếng của bạn" để dùng.`, undefined, 12000);
    });
  };
  check(useEditor.getState().doc);
  return useEditor.subscribe((s, p) => {
    if (s.doc !== p.doc && getTrack(s.doc, 'sfx') !== getTrack(p.doc, 'sfx')) check(s.doc);
  });
}

/** Length shown in the library ("0,5 s"). */
export function lenLabel(s: SfxSound): string {
  return `${soundLength(s).toFixed(2).replace(/0$/, '').replace('.', ',')} s`;
}

export { SFX_INFO };
