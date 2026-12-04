// 2.4 D — sound effects lane ("Tiếng hiệu ứng"): pure operations on SfxClip.
// - which generated sounds exist and their parameter limits;
// - making a clip from a sound, trimming it;
// - sounds attached to a graphic follow it (moved / trimmed / deleted
//   graphic), like the subtitles follow the video (applied by the store on
//   every edit, so one edit = one undo step).
import type { GenSound, GraphicClip, ProjectDoc, SfxClip, SfxKind, SfxSound } from './types';
import { getTrack, items, resolveRows, withTrack } from './tracks';
import { uid } from './timeline';

export const SFX_KINDS: SfxKind[] = ['whoosh', 'swoosh-up', 'swoosh-down', 'pop', 'click', 'tick', 'type', 'ding', 'cash', 'sparkle'];

export function isSfxKind(v: unknown): v is SfxKind {
  return typeof v === 'string' && (SFX_KINDS as string[]).includes(v);
}

/** Length limits (s) and default length / brightness of each generated sound. */
export const SFX_INFO: Record<SfxKind, { label: string; minLen: number; maxLen: number; len: number; bright: number; hint: string }> = {
  whoosh: { label: 'Whoosh (vút qua)', minLen: 0.2, maxLen: 1.5, len: 0.5, bright: 0.5, hint: 'Nhiễu lọc quét: chữ, thẻ bay vào' },
  'swoosh-up': { label: 'Swoosh lên', minLen: 0.15, maxLen: 1.2, len: 0.4, bright: 0.6, hint: 'Quét lên cao: hiện ra, phóng to' },
  'swoosh-down': { label: 'Swoosh xuống', minLen: 0.15, maxLen: 1.2, len: 0.4, bright: 0.5, hint: 'Quét xuống thấp: biến mất, thu nhỏ' },
  pop: { label: 'Pop (bật)', minLen: 0.06, maxLen: 0.4, len: 0.14, bright: 0.5, hint: 'Chip, biểu tượng bật lên' },
  click: { label: 'Click (bấm)', minLen: 0.02, maxLen: 0.15, len: 0.05, bright: 0.6, hint: 'Con trỏ bấm, nút' },
  tick: { label: 'Tick (tích)', minLen: 0.03, maxLen: 0.25, len: 0.08, bright: 0.6, hint: 'Đồng hồ, tích chọn, số nhảy' },
  type: { label: 'Gõ phím', minLen: 0.3, maxLen: 4, len: 1.2, bright: 0.5, hint: 'Ô chat đang gõ chữ' },
  ding: { label: 'Ding (chuông)', minLen: 0.3, maxLen: 2.5, len: 1, bright: 0.6, hint: 'Thông báo, hoàn thành' },
  cash: { label: 'Cash (tiền)', minLen: 0.4, maxLen: 1.6, len: 0.8, bright: 0.6, hint: 'Giá, số tiền' },
  sparkle: { label: 'Lấp lánh', minLen: 0.3, maxLen: 2.5, len: 0.9, bright: 0.7, hint: 'Hạt lấp lánh, chữ pop' },
};

export const MAX_SFX_SEED = 9999;

export function clampLen(kind: SfxKind, len: number): number {
  const i = SFX_INFO[kind];
  return Math.min(i.maxLen, Math.max(i.minLen, Number.isFinite(len) ? len : i.len));
}

/** A generated sound with its defaults (variant 1). */
export function genSound(kind: SfxKind, extra: Partial<{ seed: number; len: number; bright: number }> = {}): GenSound {
  const i = SFX_INFO[kind];
  return {
    gen: kind,
    seed: Math.max(1, Math.min(MAX_SFX_SEED, Math.round(extra.seed ?? 1))),
    len: clampLen(kind, extra.len ?? i.len),
    bright: Math.min(1, Math.max(0, extra.bright ?? i.bright)),
  };
}

/** Full length of a sound (s). */
export function soundLength(s: SfxSound): number {
  return 'gen' in s ? s.len : Math.max(0.01, s.duration);
}

export function soundLabel(s: SfxSound): string {
  return 'gen' in s ? `${SFX_INFO[s.gen].label.replace(/ \(.*\)$/, '')} ${s.seed}` : s.name;
}

export function makeSfxClip(sound: SfxSound, start: number, extra: Partial<SfxClip> = {}): SfxClip {
  return { id: uid('x'), start: Math.max(0, start), duration: soundLength(sound), offset: 0, row: 0, volume: 0.8, sound, ...extra };
}

/** Add a sound; if its row is busy at that time it goes to the nearest free row. */
export function addSfxClips(doc: ProjectDoc, clips: SfxClip[]): ProjectDoc {
  if (!clips.length) return doc;
  const d = withTrack(doc, 'sfx', (t) => ({ ...t, clips: [...t.clips, ...clips].sort((a, b) => a.start - b.start) }));
  return resolveRows(d, 'sfx', clips.map((c) => c.id));
}

/** Change the sound of a clip: the played part keeps its start and is cut to the new length. */
export function withSound(c: SfxClip, sound: SfxSound): SfxClip {
  const len = soundLength(sound);
  const offset = Math.min(c.offset, Math.max(0, len - 0.02));
  const wasFull = Math.abs(c.offset + c.duration - soundLength(c.sound)) < 1e-3;
  const duration = wasFull ? len - offset : Math.min(c.duration, len - offset);
  return { ...c, sound, offset, duration: Math.max(0.02, duration) };
}

/** Edge trim of a sound clip by dt (timeline s); never past the sound's ends or the row neighbours. */
export function trimSfx(c: SfxClip, edge: 'l' | 'r', dt: number, bounds: { min: number; max: number }): SfxClip {
  const len = soundLength(c.sound);
  const end = c.start + c.duration;
  if (edge === 'l') {
    const lo = Math.max(bounds.min, c.start - c.offset);
    const s = Math.min(end - 0.02, Math.max(lo, c.start + dt));
    return { ...c, start: s, offset: c.offset + (s - c.start), duration: end - s };
  }
  const hi = Math.min(bounds.max, c.start + (len - c.offset));
  const e = Math.max(c.start + 0.02, Math.min(hi, end + dt));
  return { ...c, duration: e - c.start };
}

// ---------- sounds that follow their graphic ----------

function anchorOf(g: GraphicClip, at: 'in' | 'out' | undefined): number {
  return at === 'out' ? g.start + g.duration : g.start;
}

/**
 * After an edit (prev → next): sounds attached to a graphic that moved or
 * was trimmed move with it (unless the edit moved the sound itself), sounds
 * of a deleted graphic are deleted. Returns `next` unchanged when nothing
 * applies.
 */
export function followGraphics(prev: ProjectDoc, next: ProjectDoc): ProjectDoc {
  const sfx = getTrack(next, 'sfx');
  if (!sfx?.clips.some((c) => c.graphicId)) return next;
  const gNext = new Map(items(next, 'graphic').map((g) => [g.id, g]));
  const gPrev = new Map(items(prev, 'graphic').map((g) => [g.id, g]));
  const sPrev = new Map(items(prev, 'sfx').map((s) => [s.id, s]));
  let changed = false;
  const moved: string[] = [];
  const clips: SfxClip[] = [];
  for (const s of sfx.clips) {
    if (!s.graphicId) {
      clips.push(s);
      continue;
    }
    const g = gNext.get(s.graphicId);
    if (!g) {
      // its graphic is gone (deleted): the sound goes too; a graphic that never existed keeps it
      if (gPrev.has(s.graphicId) || !sPrev.has(s.id)) {
        changed = true;
        continue;
      }
      clips.push(s);
      continue;
    }
    const gp = gPrev.get(s.graphicId);
    const sp = sPrev.get(s.id);
    if (!gp || !sp) {
      clips.push(s);
      continue;
    }
    const d = anchorOf(g, s.at) - anchorOf(gp, s.at);
    if (Math.abs(d) > 1e-9 && Math.abs(s.start - sp.start) < 1e-9) {
      changed = true;
      moved.push(s.id);
      clips.push({ ...s, start: Math.max(0, s.start + d) });
    } else {
      clips.push(s);
    }
  }
  if (!changed) return next;
  const d = withTrack(next, 'sfx', (t) => ({ ...t, clips: clips.sort((a, b) => a.start - b.start) }));
  return moved.length ? resolveRows(d, 'sfx', moved) : d;
}

/** Sounds attached to a graphic. */
export function sfxOfGraphic(doc: ProjectDoc, graphicId: string): SfxClip[] {
  return items(doc, 'sfx').filter((s) => s.graphicId === graphicId);
}
