import { describe, expect, it } from 'vitest';
import { newProject, parseProject, serializeProject, docFromFile } from '../../src/core/project';
import { clipDuration, duplicateClips, locate, mainClips, makeClip, moveClips, splitAt, timelineDuration, updateClips, withMainClips } from '../../src/core/timeline';
import {
  addAsset,
  addAudioClip,
  addCue,
  addImageClip,
  cueAt,
  duplicateItems,
  items,
  itemEnd,
  makeAudioClip,
  makeImageClip,
  moveItems,
  removeAsset,
  removeItems,
  updateItems,
} from '../../src/core/tracks';
import { PROJECT_SCHEMA_VERSION, type MediaAsset } from '../../src/core/types';

function doc(segs: Array<[number, number, number?]>) {
  const d = newProject('t');
  d.source = { name: 'a.mp4', size: 1, duration: 100, hash1mb: 'x', width: 1920, height: 1080, fps: 30, videoCodec: 'avc', audioCodec: 'aac', hasAudio: true };
  return withMainClips(d, segs.map(([a, b, sp]) => makeClip(a, b, { speed: sp ?? 1 })));
}

const music: MediaAsset = { id: 'a1', kind: 'audio', name: 'nhac.mp3', size: 10, hash1mb: 'h', mime: 'audio/mpeg', duration: 60 };
const logo: MediaAsset = { id: 'i1', kind: 'image', name: 'logo.png', size: 5, hash1mb: 'h2', mime: 'image/png', width: 200, height: 100 };

describe('clip speed', () => {
  it('changes timeline duration, locate and split', () => {
    const d = doc([[10, 20, 2], [50, 54, 0.5]]);
    expect(clipDuration(mainClips(d)[0])).toBe(5);
    expect(timelineDuration(d)).toBe(13);
    expect(locate(d, 2)!.sourceTime).toBe(14);
    expect(locate(d, 7)!.sourceTime).toBe(51);
    const s = splitAt(d, 2).doc;
    expect(mainClips(s).map((c) => [c.sourceStart, c.sourceEnd, c.speed])).toEqual([
      [10, 14, 2],
      [14, 20, 2],
      [50, 54, 0.5],
    ]);
  });
});

describe('multi-clip operations', () => {
  it('moves a group keeping its order', () => {
    const d = doc([[0, 1], [1, 2], [2, 3], [3, 4]]);
    const ids = mainClips(d).map((c) => c.id);
    const m = moveClips(d, [ids[0], ids[2]], 2);
    expect(mainClips(m).map((c) => c.id)).toEqual([ids[1], ids[3], ids[0], ids[2]]);
    expect(moveClips(d, [ids[1]], 1)).toBe(d);
  });

  it('duplicates a selection after its last clip', () => {
    const d = doc([[0, 1], [1, 2], [2, 3]]);
    const ids = mainClips(d).map((c) => c.id);
    const r = duplicateClips(d, [ids[0], ids[1]]);
    expect(mainClips(r.doc).map((c) => c.sourceStart)).toEqual([0, 1, 0, 1, 2]);
    expect(r.newIds.length).toBe(2);
  });

  it('updates several clips at once', () => {
    const d = doc([[0, 2], [2, 4], [4, 6]]);
    const ids = mainClips(d).map((c) => c.id);
    const r = updateClips(d, [ids[0], ids[2]], { speed: 2, volume: 0.5 });
    expect(mainClips(r).map((c) => [c.speed, c.volume])).toEqual([
      [2, 0.5],
      [1, 1],
      [2, 0.5],
    ]);
    expect(timelineDuration(r)).toBe(4);
  });
});

describe('free tracks (music, image, subtitle)', () => {
  it('adds, moves, duplicates and removes items', () => {
    let d = addAsset(doc([[0, 30]]), music);
    d = addAudioClip(d, makeAudioClip(music, 5, { sourceEnd: 20, speed: 2 }));
    const [m] = items(d, 'music');
    expect(itemEnd(m)).toBe(15);
    d = moveItems(d, 'music', [m.id], -10); // clamped at 0
    expect(items(d, 'music')[0].start).toBe(0);
    const dup = duplicateItems(d, 'music', [m.id]);
    expect(items(dup.doc, "music").map((c) => c.start)).toEqual([0, 10]);
    d = updateItems(dup.doc, 'music', dup.newIds, { volume: 0.3 });
    expect(items(d, 'music')[1].volume).toBe(0.3);
    d = removeItems(d, 'music', [m.id]);
    expect(items(d, 'music').length).toBe(1);
  });

  it('removing an asset removes its clips', () => {
    let d = addAsset(addAsset(doc([[0, 30]]), music), logo);
    d = addAudioClip(d, makeAudioClip(music, 0));
    d = addImageClip(d, makeImageClip(logo, 1, 3));
    d = removeAsset(d, 'a1');
    expect(items(d, 'music').length).toBe(0);
    expect(items(d, 'image').length).toBe(1);
    expect(d.assets.map((a) => a.id)).toEqual(['i1']);
  });

  it('finds the visible subtitle cue', () => {
    let d = doc([[0, 30]]);
    d = addCue(d, 1, 3, 'Xin chào').doc;
    d = addCue(d, 3, 5, 'các bạn').doc;
    const cues = items(d, 'subtitle');
    expect(cueAt(cues, 0.5)).toBeNull();
    expect(cueAt(cues, 2)!.text).toBe('Xin chào');
    expect(cueAt(cues, 3)!.text).toBe('các bạn');
    const moved = moveItems(d, 'subtitle', [cues[0].id], 1);
    expect(items(moved, 'subtitle')[0]).toMatchObject({ start: 2, end: 4 });
  });
});

describe('schema v2', () => {
  it('migrates a v1 project (speed 1, new empty tracks)', () => {
    const v1 = { version: 1, name: 'cũ', tracks: [{ id: 'v1', kind: 'video', clips: [{ sourceStart: 0, sourceEnd: 5 }] }, { id: 'a1', kind: 'audio', clips: [] }] };
    const f = parseProject(JSON.stringify(v1));
    expect(f.version).toBe(PROJECT_SCHEMA_VERSION);
    expect(f.tracks.map((t) => t.kind)).toEqual(['video', 'audio', 'music', 'sfx', 'overlay', 'image', 'graphic', 'subtitle']);
    expect(mainClips(docFromFile(f))[0].speed).toBe(1);
    expect(f.assets).toEqual([]);
    expect(f.exportSettings.burnSubtitles).toBe(true);
  });

  it('round-trips music, images, subtitles and assets', () => {
    let d = addAsset(addAsset(doc([[0, 30, 1.5]]), music), { ...logo, embed: 'data:image/png;base64,AAAA' });
    d = addAudioClip(d, makeAudioClip(music, 2, { fadeIn: 1 }));
    d = addImageClip(d, makeImageClip(logo, 0, 4, { x: 0.8, y: 0.1, w: 0.2 }));
    d = addCue(d, 0, 2, 'Dòng 1\nDòng 2').doc;
    const back = docFromFile(parseProject(serializeProject(d)));
    expect(items(back, 'music')[0]).toMatchObject({ assetId: 'a1', start: 2, fadeIn: 1 });
    expect(items(back, 'image')[0]).toMatchObject({ x: 0.8, y: 0.1, w: 0.2 });
    expect(items(back, 'subtitle')[0].text).toBe('Dòng 1\nDòng 2');
    expect(back.assets.find((a) => a.id === 'i1')!.embed).toBe('data:image/png;base64,AAAA');
    expect(mainClips(back)[0].speed).toBe(1.5);
  });
});
