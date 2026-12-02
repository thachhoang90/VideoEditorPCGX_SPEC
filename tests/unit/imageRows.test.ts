import { describe, expect, it } from 'vitest';
import { newProject, parseProject, serializeProject, docFromFile } from '../../src/core/project';
import { makeClip, withMainClips } from '../../src/core/timeline';
import {
  addAsset,
  addImageClip,
  duplicateItems,
  imagesInDrawOrder,
  imageTrimBounds,
  items,
  makeImageClip,
  MAX_IMAGE_ROWS,
  moveImages,
  shiftImageRows,
  usedImageRows,
} from '../../src/core/tracks';
import type { MediaAsset, ProjectDoc } from '../../src/core/types';

const logo: MediaAsset = { id: 'i1', kind: 'image', name: 'logo.png', size: 5, hash1mb: 'h', mime: 'image/png', width: 200, height: 100 };

function doc(): ProjectDoc {
  let d = newProject('t');
  d.source = { name: 'a.mp4', size: 1, duration: 100, hash1mb: 'x', width: 1920, height: 1080, fps: 30, videoCodec: 'avc', audioCodec: 'aac', hasAudio: true };
  d = withMainClips(d, [makeClip(0, 60)]);
  return addAsset(d, logo);
}

const add = (d: ProjectDoc, id: string, start: number, duration: number, row = 0) => addImageClip(d, makeImageClip(logo, start, duration, { id, row }));
const rows = (d: ProjectDoc) => Object.fromEntries(items(d, 'image').map((c) => [c.id, c.row]));

describe('image rows (layers)', () => {
  it('stacks an image that overlaps another one on the same row', () => {
    let d = add(doc(), 'a', 0, 10);
    d = add(d, 'b', 5, 10); // overlaps a → row 1
    d = add(d, 'c', 12, 5); // free on row 0 after a ends
    d = add(d, 'd', 6, 2); // rows 0 and 1 busy → row 2
    expect(rows(d)).toEqual({ a: 0, b: 1, c: 0, d: 2 });
    expect(usedImageRows(items(d, 'image'))).toBe(3);
    expect(imagesInDrawOrder(items(d, 'image')).map((c) => c.id)).toEqual(['a', 'c', 'b', 'd']);
  });

  it('keeps the requested row when it is free', () => {
    const d = add(add(doc(), 'a', 0, 10), 'b', 0, 10, 3);
    expect(rows(d)).toEqual({ a: 0, b: 3 });
  });

  it('moves images across rows and pushes collisions to a free row', () => {
    let d = add(add(doc(), 'a', 0, 10), 'b', 20, 5);
    d = moveImages(d, ['b'], 0, 1);
    expect(rows(d)).toEqual({ a: 0, b: 1 });
    // move b back in time over a on row 0: dragging down onto a busy row keeps it above
    d = moveImages(d, ['b'], -18, -1);
    expect(items(d, 'image').find((c) => c.id === 'b')!.start).toBe(2);
    expect(rows(d)).toEqual({ a: 0, b: 1 });
    // a group keeps its relative rows and never goes below row 0
    d = moveImages(d, ['a', 'b'], 0, -3);
    expect(rows(d)).toEqual({ a: 0, b: 1 });
    d = moveImages(d, ['a', 'b'], 0, 50);
    expect(rows(d)).toEqual({ a: MAX_IMAGE_ROWS - 2, b: MAX_IMAGE_ROWS - 1 });
  });

  it('bring forward / send backward', () => {
    let d = add(add(doc(), 'a', 0, 10), 'b', 0, 10);
    expect(rows(d)).toEqual({ a: 0, b: 1 });
    expect(rows(shiftImageRows(d, ['b'], -1))).toEqual({ a: 0, b: 1 }); // row 0 busy
    d = shiftImageRows(d, ['a'], 1); // row 1 busy → next free row above
    expect(rows(d)).toEqual({ a: 2, b: 1 });
  });

  it('limits edge trims to the neighbours on the same row', () => {
    let d = add(add(doc(), 'a', 0, 4), 'b', 10, 5);
    d = add(d, 'c', 5, 3, 1);
    expect(imageTrimBounds(d, 'b')).toEqual({ min: 4, max: Infinity });
    expect(imageTrimBounds(d, 'a')).toEqual({ min: 0, max: 10 });
  });

  it('places duplicates on free rows', () => {
    let d = add(add(doc(), 'a', 0, 4), 'b', 4, 4);
    const r = duplicateItems(d, 'image', ['a']); // copy at 4–8 collides with b
    d = r.doc;
    expect(items(d, 'image').find((c) => c.id === r.newIds[0])).toMatchObject({ start: 4, row: 1 });
  });

  it('stacks overlapping images of an old (1.2.3) project when it is opened', () => {
    let d = doc();
    d = { ...d, tracks: d.tracks.map((t) => (t.kind === 'image' ? { ...t, clips: [makeImageClip(logo, 0, 10, { id: 'a' }), makeImageClip(logo, 2, 3, { id: 'b' }), makeImageClip(logo, 4, 6, { id: 'c' }), makeImageClip(logo, 11, 2, { id: 'e' })] } : t)) };
    const raw = JSON.parse(serializeProject(d));
    for (const t of raw.tracks) if (t.kind === 'image') for (const c of t.clips) delete c.row;
    const back = docFromFile(parseProject(JSON.stringify(raw)));
    expect(rows(back)).toEqual({ a: 0, b: 1, c: 2, e: 0 });
    // rows saved by 2.2.5 are kept as they are
    const again = docFromFile(parseProject(serializeProject(moveImages(back, ['e'], 0, 4))));
    expect(rows(again)).toEqual({ a: 0, b: 1, c: 2, e: 4 });
  });
});
