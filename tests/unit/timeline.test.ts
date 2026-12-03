import { describe, expect, it } from 'vitest';
import { newProject } from '../../src/core/project';
import {
  clipDuration,
  clipEdges,
  deleteClips,
  duplicateClip,
  locate,
  mainClips,
  makeClip,
  moveClip,
  snapTime,
  splitAt,
  timelineDuration,
  trimClip,
  withMainClips,
  setMagnetic,
  isMagnetic,
  mainGaps,
} from '../../src/core/timeline';
import { createHistory, pushEntry, redo, undo } from '../../src/core/history';
import { setManualKeyframe } from '../../src/core/cropOps';

function docWith(segs: Array<[number, number]>) {
  const d = newProject('t');
  d.source = { name: 'a.mp4', size: 1, duration: 100, hash1mb: 'x', width: 1920, height: 1080, fps: 30, videoCodec: 'avc', audioCodec: 'aac', hasAudio: true };
  return withMainClips(d, segs.map(([a, b]) => makeClip(a, b)));
}

describe('timeline', () => {
  it('packs the magnetic track', () => {
    const d = docWith([[10, 20], [50, 55], [0, 3]]);
    expect(mainClips(d).map((c) => c.start)).toEqual([0, 10, 15]);
    expect(timelineDuration(d)).toBe(18);
  });

  it('locates timeline times', () => {
    const d = docWith([[10, 20], [50, 55]]);
    expect(locate(d, 0)?.sourceTime).toBe(10);
    expect(locate(d, 12)?.index).toBe(1);
    expect(locate(d, 12)?.sourceTime).toBe(52);
    // past the end → last frame of last clip
    expect(locate(d, 99)?.sourceTime).toBe(55);
  });

  it('splits at the playhead and keeps total duration', () => {
    const d = docWith([[0, 10]]);
    const { doc, newId } = splitAt(d, 4);
    const clips = mainClips(doc);
    expect(clips.length).toBe(2);
    expect(clips[0].sourceEnd).toBe(4);
    expect(clips[1].sourceStart).toBe(4);
    expect(clips[1].id).toBe(newId);
    expect(timelineDuration(doc)).toBe(10);
  });

  it('does not split on an edge', () => {
    const d = docWith([[0, 10]]);
    expect(splitAt(d, 0).doc).toBe(d);
    expect(splitAt(d, 10).doc).toBe(d);
  });

  it('deletes with ripple (no gap) when "Hút dính" is on', () => {
    const d = setMagnetic(docWith([[0, 5], [10, 15], [20, 30]]), true);
    const id = mainClips(d)[1].id;
    const r = deleteClips(d, [id]);
    expect(mainClips(r).map((c) => [c.start, clipDuration(c)])).toEqual([
      [0, 5],
      [5, 10],
    ]);
  });

  it('leaves a gap when "Hút dính" is off (default); turning it on closes the gaps', () => {
    const d = docWith([[0, 5], [10, 15], [20, 30]]);
    expect(isMagnetic(d)).toBe(false);
    const r = deleteClips(d, [mainClips(d)[1].id]);
    expect(mainClips(r).map((c) => [c.start, clipDuration(c)])).toEqual([
      [0, 5],
      [10, 10],
    ]);
    expect(timelineDuration(r)).toBe(20);
    expect(mainGaps(r)).toEqual([{ start: 5, end: 10 }]);
    expect(locate(r, 7)).toBeNull();
    expect(splitAt(r, 7).doc).toBe(r);
    const packed = setMagnetic(r, true);
    expect(mainClips(packed).map((c) => c.start)).toEqual([0, 5]);
  });

  it('trims with clamping and minimum length', () => {
    const d = docWith([[10, 20]]);
    const id = mainClips(d)[0].id;
    expect(mainClips(trimClip(d, id, 'start', 12))[0].sourceStart).toBe(12);
    expect(mainClips(trimClip(d, id, 'start', -5))[0].sourceStart).toBe(0);
    expect(mainClips(trimClip(d, id, 'start', 25))[0].sourceStart).toBeCloseTo(19.9);
    expect(mainClips(trimClip(d, id, 'end', 500))[0].sourceEnd).toBe(100);
  });

  it('moves and duplicates clips', () => {
    const d = docWith([[0, 1], [1, 2], [2, 3]]);
    const ids = mainClips(d).map((c) => c.id);
    const m = moveClip(d, ids[0], 2);
    expect(mainClips(m).map((c) => c.id)).toEqual([ids[1], ids[2], ids[0]]);
    const dup = duplicateClip(d, ids[1]);
    expect(mainClips(dup.doc).length).toBe(4);
    expect(mainClips(dup.doc)[2].sourceStart).toBe(1);
    expect(mainClips(dup.doc)[2].id).toBe(dup.newId);
  });

  it('snaps to nearby candidates only', () => {
    expect(snapTime(4.95, [5, 10], 0.1)).toEqual({ t: 5, snapped: true });
    expect(snapTime(4.5, [5, 10], 0.1)).toEqual({ t: 4.5, snapped: false });
    const d = docWith([[0, 5], [10, 15]]);
    expect(clipEdges(d)).toEqual([0, 5, 5, 10]);
  });

  it('keeps manual keyframes in sorted order and replaces near-duplicates', () => {
    const d = docWith([[0, 10]]);
    const id = mainClips(d)[0].id;
    let r = setManualKeyframe(d, id, 5, 0.3, 0.5);
    r = setManualKeyframe(r, id, 2, 0.7, 0.5);
    r = setManualKeyframe(r, id, 5.001, 0.2, 0.5);
    const c = mainClips(r)[0];
    expect(c.crop.mode).toBe('manual');
    expect(c.crop.keyframes.map((k) => [k.t, k.x])).toEqual([
      [2, 0.7],
      [5.001, 0.2],
    ]);
  });
});

describe('history', () => {
  it('undoes and redoes commands', () => {
    let h = createHistory<number>();
    h = pushEntry(h, { label: 'a', before: 0, after: 1 });
    h = pushEntry(h, { label: 'b', before: 1, after: 2 });
    const u = undo(h);
    expect(u.doc).toBe(1);
    const u2 = undo(u.history);
    expect(u2.doc).toBe(0);
    const r = redo(u2.history);
    expect(r.doc).toBe(1);
    // a new command clears the redo stack
    const h2 = pushEntry(r.history, { label: 'c', before: 1, after: 5 });
    expect(h2.future.length).toBe(0);
    expect(redo(h2).doc).toBeUndefined();
  });
});
