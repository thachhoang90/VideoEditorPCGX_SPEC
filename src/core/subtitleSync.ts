// Keep subtitles attached to the speech they belong to when the main video
// track is edited: split, delete, trim, reorder, speed change, duplicate,
// "Chuyển Short" re-cut. Cues stay stored in timeline time (preview, export
// and .srt use them as they are); when the clip layout changes, every cue is
// mapped back to SOURCE time through the old layout and forward through the
// new one.
import type { Clip, ProjectDoc, SubtitleCue } from './types';
import { clipDuration, mainClips, uid } from './timeline';
import { getTrack, withTrack } from './tracks';

const EPS = 1e-6;
/** Pieces shorter than this (s) after an edit are dropped (no flashing slivers). */
export const MIN_CUE_PIECE = 0.1;
/** Two pieces closer than this (s) on the new timeline are joined. */
const JOIN_GAP = 0.02;

interface Placed {
  clip: Clip;
  start: number;
  end: number;
}

/** Where each clip's speech is heard: its audio may be dragged away from the picture. */
function speechStart(c: Clip): number {
  return c.start + (c.kind === 'image' ? 0 : c.audioOffset ?? 0);
}

function place(clips: Clip[]): Placed[] {
  return clips
    .map((clip) => ({ clip, start: speechStart(clip), end: speechStart(clip) + clipDuration(clip) }))
    .sort((a, b) => a.start - b.start);
}

/** What a clip shows: the source video, or one picture of the library. Cues only follow the same media. */
function mediaKey(c: Clip): string {
  return c.kind === 'image' ? `img:${c.assetId}` : 'src';
}

/** Same clips, same order, same source ranges and speeds → cue times are still valid. */
export function sameLayout(a: Clip[], b: Clip[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    if (x === y) continue;
    if (
      x.id !== y.id ||
      Math.abs(speechStart(x) - speechStart(y)) > EPS ||
      Math.abs(x.sourceStart - y.sourceStart) > EPS ||
      Math.abs(x.sourceEnd - y.sourceEnd) > EPS ||
      (x.speed || 1) !== (y.speed || 1)
    )
      return false;
  }
  return true;
}

interface Piece {
  clipId: string;
  media: string;
  /** Source interval inside that clip. */
  a: number;
  b: number;
}

/** Source pieces covered by the timeline interval [t0, t1] in a layout. */
function sourcePieces(layout: Placed[], t0: number, t1: number): Piece[] {
  const out: Piece[] = [];
  for (const p of layout) {
    const s = Math.max(t0, p.start);
    const e = Math.min(t1, p.end);
    if (e - s <= EPS) continue;
    const sp = p.clip.speed || 1;
    out.push({ clipId: p.clip.id, media: mediaKey(p.clip), a: p.clip.sourceStart + (s - p.start) * sp, b: p.clip.sourceStart + (e - p.start) * sp });
  }
  return out;
}

/**
 * Where a source piece appears in the new layout: in the same clip (if it
 * still covers that source) and in clips that did not exist before (the right
 * half of a split, a duplicate, a fresh "Chuyển Short" cut).
 */
function projectPiece(piece: Piece, layout: Placed[], oldIds: Set<string>): Array<{ start: number; end: number }> {
  const out: Array<{ start: number; end: number }> = [];
  for (const p of layout) {
    if (p.clip.id !== piece.clipId && oldIds.has(p.clip.id)) continue;
    if (mediaKey(p.clip) !== piece.media) continue;
    const a = Math.max(piece.a, p.clip.sourceStart);
    const b = Math.min(piece.b, p.clip.sourceEnd);
    if (b - a <= EPS) continue;
    const sp = p.clip.speed || 1;
    out.push({ start: p.start + (a - p.clip.sourceStart) / sp, end: p.start + (b - p.clip.sourceStart) / sp });
  }
  return out;
}

function r3(v: number): number {
  return Math.round(v * 1000) / 1000;
}

/** Map cues from the old clip layout onto the new one (pure). */
export function remapCues(cues: SubtitleCue[], oldClips: Clip[], newClips: Clip[]): SubtitleCue[] {
  const oldLayout = place(oldClips);
  const newLayout = place(newClips);
  const oldEnd = oldLayout.reduce((m, p) => Math.max(m, p.end), 0);
  const oldIds = new Set(oldClips.map((c) => c.id));
  const out: SubtitleCue[] = [];
  const seen = new Set<string>();
  const push = (c: SubtitleCue) => {
    // the same text at the same place twice (overlapping source clips) is shown once
    const key = `${Math.round(c.start * 50)}|${Math.round(c.end * 50)}|${c.text}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push(c);
  };
  for (const cue of cues) {
    // Cues entirely after the end of the video are not tied to any speech: keep them.
    if (cue.start >= oldEnd - EPS) {
      push(cue);
      continue;
    }
    const pieces = sourcePieces(oldLayout, cue.start, Math.min(cue.end, oldEnd));
    // A cue over a gap only (e.g. a title on black) is not tied to any speech: keep it.
    if (!pieces.length) {
      push(cue);
      continue;
    }
    const spans: Array<{ start: number; end: number }> = [];
    for (const piece of pieces) spans.push(...projectPiece(piece, newLayout, oldIds));
    spans.sort((x, y) => x.start - y.start);
    const merged: Array<{ start: number; end: number }> = [];
    for (const s of spans) {
      const last = merged[merged.length - 1];
      if (last && s.start - last.end <= JOIN_GAP) last.end = Math.max(last.end, s.end);
      else merged.push({ ...s });
    }
    const minLen = Math.min(MIN_CUE_PIECE, (cue.end - cue.start) * 0.9);
    merged
      .filter((s) => s.end - s.start >= minLen - EPS)
      .forEach((s, i) => push({ ...cue, id: i === 0 ? cue.id : uid('s'), start: r3(s.start), end: r3(s.end) }));
  }
  return out.sort((x, y) => x.start - y.start);
}

function subtitleClips(doc: ProjectDoc): SubtitleCue[] | undefined {
  return getTrack(doc, 'subtitle')?.clips;
}

/** Can the cues of `prev` be carried over to the clip layout of `next`? */
function remappable(prev: ProjectDoc, next: ProjectDoc): boolean {
  // A different video (new import): cues belong to the old speech, keep their times.
  if ((prev.source?.hash1mb ?? '') !== (next.source?.hash1mb ?? '')) return false;
  // Nothing to anchor to (e.g. .srt imported before the video).
  return mainClips(prev).length > 0;
}

/**
 * After a one-step edit (store.commit): if the main video layout changed and
 * the edit did not touch the subtitles itself, move the cues with the video.
 */
export function syncSubtitles(prev: ProjectDoc, next: ProjectDoc): ProjectDoc {
  if (next === prev) return next;
  const pm = mainClips(prev);
  const nm = mainClips(next);
  if (sameLayout(pm, nm)) return next;
  const cues = subtitleClips(prev);
  if (!cues?.length || subtitleClips(next) !== cues || !remappable(prev, next)) return next;
  const mapped = remapCues(cues, pm, nm);
  return withTrack(next, 'subtitle', (t) => ({ ...t, clips: mapped }));
}

/**
 * During a drag (store.liveUpdate): positions are always derived from the
 * document at the start of the gesture, so repeated updates never accumulate
 * rounding or lose cues that were dropped in an intermediate frame.
 */
export function syncSubtitlesInGesture(base: ProjectDoc, cur: ProjectDoc, next: ProjectDoc): ProjectDoc {
  const ns = subtitleClips(next);
  const bs = subtitleClips(base);
  // The gesture edits the subtitles themselves (drag / trim of a cue).
  if (ns !== subtitleClips(cur) && ns !== bs) return next;
  if (!bs) return next;
  const bm = mainClips(base);
  const nm = mainClips(next);
  let clips: SubtitleCue[];
  if (sameLayout(bm, nm) || !bs.length || !remappable(base, next)) clips = bs;
  else clips = remapCues(bs, bm, nm);
  if (clips === ns) return next;
  return withTrack(next, 'subtitle', (t) => ({ ...t, clips }));
}
