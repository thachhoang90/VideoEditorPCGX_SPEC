import { describe, expect, it } from 'vitest';
import { newProject } from '../../src/core/project';
import { deleteClips, duplicateClips, mainClips, makeClip, makeImageMainClip, moveClips, replaceWithSegments, setMagnetic, shiftClips, splitAt, trimClip, updateClips, withMainClips, insertClipAt } from '../../src/core/timeline';
import { addCue, items, setCues } from '../../src/core/tracks';
import { syncSubtitles, syncSubtitlesInGesture } from '../../src/core/subtitleSync';
import type { ProjectDoc } from '../../src/core/types';

// Two clips: A = source 10–20 (timeline 0–10), B = source 50–60 (timeline 10–20).
// "Hút dính" on (magnetic track): later clips close gaps.
function base(magnetic = true): ProjectDoc {
  let d = setMagnetic(newProject('t'), magnetic);
  d.source = { name: 'a.mp4', size: 1, duration: 100, hash1mb: 'x', width: 1920, height: 1080, fps: 30, videoCodec: 'avc', audioCodec: 'aac', hasAudio: true };
  d = withMainClips(d, [makeClip(10, 20, { id: 'A' }), makeClip(50, 60, { id: 'B' })]);
  return setCues(d, [
    { id: 'c1', start: 2, end: 4, text: 'một' }, // source 12–14 (A)
    { id: 'c2', start: 12, end: 15, text: 'hai' }, // source 52–55 (B)
  ]);
}

const cues = (d: ProjectDoc) => items(d, 'subtitle').map((c) => [c.text, c.start, c.end]);
const edit = (d: ProjectDoc, fn: (x: ProjectDoc) => ProjectDoc) => syncSubtitles(d, fn(d));

describe('subtitles follow the video', () => {
  it('move with reordered clips', () => {
    const d = base();
    const r = edit(d, (x) => moveClips(x, ['B'], 0));
    expect(cues(r)).toEqual([
      ['hai', 2, 5],
      ['một', 12, 14],
    ]);
  });

  it('shift left when an earlier clip is deleted, disappear with their clip', () => {
    const r = edit(base(), (x) => deleteClips(x, ['A']));
    expect(cues(r)).toEqual([['hai', 2, 5]]);
  });

  it('are clipped by a trim and shift with the trimmed clip', () => {
    // A becomes source 13–20: "một" (12–14) keeps 13–14 → timeline 0–1; B starts at 7
    const r = edit(base(), (x) => trimClip(x, 'A', 'start', 13));
    expect(cues(r)).toEqual([
      ['một', 0, 1],
      ['hai', 9, 12],
    ]);
  });

  it('stretch with the clip speed', () => {
    const r = edit(base(), (x) => updateClips(x, ['A'], { speed: 2 }));
    expect(cues(r)).toEqual([
      ['một', 1, 2],
      ['hai', 7, 10],
    ]);
  });

  it('stay whole across a split and follow both halves when reordered', () => {
    const d = base();
    const s = edit(d, (x) => splitAt(x, 3).doc); // cut inside "một" (source 13)
    expect(cues(s)).toEqual([
      ['một', 2, 4],
      ['hai', 12, 15],
    ]);
    const right = mainClips(s)[1].id;
    const r = edit(s, (x) => moveClips(x, [right], 0)); // right half (13–20) first
    // right half carries 13–14 (timeline 0–1), left half (10–13) now at 7–10 carries 12–13 → 9–10
    expect(cues(r)).toEqual([
      ['một', 0, 1],
      ['một', 9, 10],
      ['hai', 12, 15],
    ]);
    expect(new Set(items(r, 'subtitle').map((c) => c.id)).size).toBe(3);
  });

  it('are copied with duplicated clips', () => {
    const r = edit(base(), (x) => duplicateClips(x, ['A']).doc);
    expect(cues(r)).toEqual([
      ['một', 2, 4],
      ['một', 12, 14],
      ['hai', 22, 25],
    ]);
  });

  it('follow the source when the timeline is re-cut (Chuyển Short)', () => {
    const r = edit(base(), (x) => replaceWithSegments(x, [{ start: 51, end: 56 }, { start: 11, end: 13.5 }], 'ai'));
    expect(cues(r)).toEqual([
      ['hai', 1, 4],
      ['một', 6, 7.5],
    ]);
  });

  it('drop tiny leftovers', () => {
    const r = edit(base(), (x) => trimClip(x, 'A', 'start', 13.95));
    expect(cues(r).map((c) => c[0])).toEqual(['hai']);
  });

  it('leave cues alone when the edit changes the subtitles itself or the video', () => {
    const d = base();
    const own = syncSubtitles(d, addCue(moveClips(d, ['B'], 0), 0, 1, 'mới').doc);
    expect(cues(own).map((c) => c[0])).toEqual(['mới', 'một', 'hai']);
    const otherVideo = edit(d, (x) => ({ ...withMainClips(x, [makeClip(0, 30)]), source: { ...x.source!, hash1mb: 'y' } }));
    expect(cues(otherVideo)).toEqual(cues(d));
    expect(edit(d, (x) => updateClips(x, ['A'], { volume: 0.5 }))).not.toBe(d);
    expect(items(edit(d, (x) => updateClips(x, ['A'], { volume: 0.5 })), 'subtitle')).toBe(items(d, 'subtitle'));
  });

  it('free track ("Hút dính" off): gaps stay, cues follow only their own clip', () => {
    const d = base(false);
    expect(cues(edit(d, (x) => deleteClips(x, ['A'])))).toEqual([['hai', 12, 15]]);
    // trimming the head of A moves its left edge (A now 13–20 at timeline 3–10)
    expect(cues(edit(d, (x) => trimClip(x, 'A', 'start', 13)))).toEqual([
      ['một', 3, 4],
      ['hai', 12, 15],
    ]);
    // dragging B 5 s later
    expect(cues(edit(d, (x) => shiftClips(x, ['B'], 5)))).toEqual([
      ['một', 2, 4],
      ['hai', 17, 20],
    ]);
    // an image inserted before B pushes B (and its cue)
    const img = makeImageMainClip('pic', 3, { id: 'I' });
    const r = edit(d, (x) => insertClipAt(x, img, 10));
    expect(mainClips(r).map((c) => [c.id, c.start])).toEqual([
      ['A', 0],
      ['I', 10],
      ['B', 13],
    ]);
    expect(cues(r)).toEqual([
      ['một', 2, 4],
      ['hai', 15, 18],
    ]);
  });

  it('follow the original audio when it is dragged away from the picture', () => {
    const d = base(false);
    const r = edit(d, (x) => updateClips(x, ['B'], { audioOffset: 1.5 }));
    expect(cues(r)).toEqual([
      ['một', 2, 4],
      ['hai', 13.5, 16.5],
    ]);
  });

  it('keep a cue over a gap (not tied to speech)', () => {
    let d = base(false);
    d = deleteClips(d, ['A']);
    d = setCues(d, [{ id: 'g', start: 2, end: 4, text: 'Chương 2' }, ...items(base(false), 'subtitle').filter((c) => c.id === 'c2')]);
    expect(cues(edit(d, (x) => shiftClips(x, ['B'], 3)))).toEqual([
      ['Chương 2', 2, 4],
      ['hai', 15, 18],
    ]);
  });

  it('keep cues after the end of the video', () => {
    const d = setCues(base(), [{ id: 'z', start: 25, end: 27, text: 'cuối' }]);
    expect(cues(edit(d, (x) => deleteClips(x, ['A'])))).toEqual([['cuối', 25, 27]]);
  });

  it('are derived from the gesture start during a drag', () => {
    const d = base();
    const f1 = syncSubtitlesInGesture(d, d, trimClip(d, 'A', 'start', 12));
    const f2 = syncSubtitlesInGesture(d, f1, trimClip(d, 'A', 'start', 10.5));
    expect(cues(f1)).toEqual([
      ['một', 0, 2],
      ['hai', 10, 13],
    ]);
    expect(cues(f2)).toEqual([
      ['một', 1.5, 3.5],
      ['hai', 11.5, 14.5],
    ]);
    const back = syncSubtitlesInGesture(d, f2, trimClip(d, 'A', 'start', 10));
    expect(items(back, 'subtitle')).toBe(items(d, 'subtitle'));
  });
});
