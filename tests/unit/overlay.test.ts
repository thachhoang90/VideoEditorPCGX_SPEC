import { describe, expect, it } from 'vitest';
import {
  addKeyframe,
  applyEnter,
  applyExit,
  cardLayout,
  clearKeyframes,
  easeValue,
  makeOverlayClip,
  makeProjector,
  overlayDuration,
  overlayRect,
  overlaySourceTime,
  overlayTrimBounds,
  poseAt,
  removeKeyframe,
  resolveOverlayRows,
  setPoseAt,
  splitOverlayClip,
  tiltGrid,
  triangleAffine,
  trimOverlay,
} from '../../src/core/overlay';
import { addOverlayClip, items, moveOverlays, removeAsset } from '../../src/core/tracks';
import { newProject, parseProject, serializeProject } from '../../src/core/project';
import { PROJECT_SCHEMA_VERSION, type MediaAsset, type OverlayClip, type ProjectDoc } from '../../src/core/types';

const video: MediaAsset = { id: 'a_v', kind: 'video', name: 'screen.mp4', size: 1000, hash1mb: 'x', mime: 'video/mp4', duration: 10, width: 1280, height: 720, hasAudio: true };
const image: MediaAsset = { id: 'a_i', kind: 'image', name: 'shot.png', size: 100, hash1mb: 'y', mime: 'image/png', width: 400, height: 800 };

const clip = (extra: Partial<OverlayClip> = {}) => makeOverlayClip(video, 2, extra);

describe('overlay clip basics', () => {
  it('video overlays take the file length, pictures a default length; video with sound keeps its volume', () => {
    const v = makeOverlayClip(video, 1);
    expect(overlayDuration(v)).toBe(10);
    expect(v.volume).toBe(1);
    const p = makeOverlayClip(image, 1, {}, 4);
    expect(overlayDuration(p)).toBe(4);
    expect(p.volume).toBe(0);
  });

  it('source time follows speed and is clamped inside the clip', () => {
    const c = clip({ sourceStart: 1, sourceEnd: 5, speed: 2 });
    expect(overlaySourceTime(c, 2)).toBe(1);
    expect(overlaySourceTime(c, 3)).toBe(3);
    expect(overlaySourceTime(c, 9)).toBeCloseTo(5 - 1e-4, 6);
  });
});

describe('keyframes', () => {
  it('easing curves start at 0, end at 1 and are monotonic', () => {
    for (const k of ['linear', 'ease', 'in', 'out'] as const) {
      expect(easeValue(k, 0)).toBe(0);
      expect(easeValue(k, 1)).toBe(1);
      let prev = -1;
      for (let u = 0; u <= 1; u += 0.05) {
        const v = easeValue(k, u);
        expect(v).toBeGreaterThanOrEqual(prev - 1e-12);
        prev = v;
      }
    }
    expect(easeValue('out', 0.5)).toBeGreaterThan(0.5);
    expect(easeValue('in', 0.5)).toBeLessThan(0.5);
  });

  it('interpolates between keyframes and holds outside them', () => {
    const c = clip({ keyframes: [{ t: 1, x: 0.2, y: 0.5, w: 0.5, rotation: 0, opacity: 1, ease: 'linear' }, { t: 3, x: 0.6, y: 0.5, w: 0.9, rotation: 10, opacity: 0.5 }] });
    expect(poseAt(c, 0).x).toBe(0.2);
    expect(poseAt(c, 2).x).toBeCloseTo(0.4, 9);
    expect(poseAt(c, 2).w).toBeCloseTo(0.7, 9);
    expect(poseAt(c, 2).rotation).toBeCloseTo(5, 9);
    expect(poseAt(c, 5).opacity).toBe(0.5);
  });

  it('setPoseAt: static pose without keyframes, auto keyframe with them', () => {
    let c = clip();
    c = setPoseAt(c, 1, { x: 0.3 });
    expect(c.keyframes).toHaveLength(0);
    expect(c.x).toBe(0.3);
    c = addKeyframe(c, 0);
    c = setPoseAt(c, 2, { y: 0.2 });
    expect(c.keyframes.map((k) => k.t)).toEqual([0, 2]);
    expect(poseAt(c, 2).y).toBe(0.2);
    expect(poseAt(c, 0).y).toBe(0.5);
    // editing at an existing keyframe updates it
    c = setPoseAt(c, 2.005, { y: 0.25 });
    expect(c.keyframes).toHaveLength(2);
    expect(c.keyframes[1].y).toBe(0.25);
    // values are clamped
    expect(setPoseAt(c, 2, { opacity: 3 }).keyframes[1].opacity).toBe(1);
  });

  it('removing the last keyframe keeps its pose as the static pose; clear keeps the pose shown', () => {
    let c = addKeyframe(clip({ x: 0.4 }), 1);
    c = setPoseAt(c, 1, { x: 0.7 });
    c = removeKeyframe(c, 1);
    expect(c.keyframes).toHaveLength(0);
    expect(c.x).toBe(0.7);
    const k = applyEnter(clip(), 'slide-up', 0.5);
    const cleared = clearKeyframes(k, 0);
    expect(cleared.keyframes).toHaveLength(0);
    expect(cleared.y).toBeCloseTo(0.5 + 0.75, 9);
  });

  it('entrance slides in from below to the current pose, exit slides out', () => {
    let c = applyEnter(clip({ y: 0.4 }), 'slide-up', 0.6);
    expect(c.keyframes.map((k) => k.t)).toEqual([0, 0.6]);
    expect(poseAt(c, 0).y).toBeCloseTo(1.15, 9);
    expect(poseAt(c, 0.6).y).toBeCloseTo(0.4, 9);
    // ease-out: more than half way at half time
    expect(poseAt(c, 0.3).y).toBeLessThan((1.15 + 0.4) / 2);
    c = applyExit(c, 'slide-left', 0.5);
    expect(c.keyframes.map((k) => k.t)).toEqual([0, 0.6, 9.5, 10]);
    expect(poseAt(c, 10).x).toBeCloseTo(0.5 - 1.05, 9);
    expect(poseAt(c, 5).y).toBeCloseTo(0.4, 9);
    // fade / zoom work on opacity / size
    expect(poseAt(applyEnter(clip(), 'fade'), 0).opacity).toBe(0);
    expect(poseAt(applyEnter(clip({ w: 0.8 }), 'zoom'), 0).w).toBeCloseTo(0.24, 9);
  });
});

describe('split and trim', () => {
  it('split keeps the motion on both sides', () => {
    const c = applyEnter(clip(), 'slide-up', 1);
    const [l, r] = splitOverlayClip(c, 2.5); // 0.5 s into the clip
    expect(l.sourceEnd).toBeCloseTo(0.5, 9);
    expect(r.sourceStart).toBeCloseTo(0.5, 9);
    expect(r.start).toBe(2.5);
    expect(poseAt(l, 0.5).y).toBeCloseTo(poseAt(c, 0.5).y, 9);
    expect(poseAt(r, 0).y).toBeCloseTo(poseAt(c, 0.5).y, 9);
    expect(poseAt(r, 0.5).y).toBeCloseTo(poseAt(c, 1).y, 9);
    expect(r.id).not.toBe(c.id);
  });

  it('video trims move the in / out point inside the file, pictures change length', () => {
    const c = clip({ sourceStart: 2, sourceEnd: 6 }); // timeline 2..6
    const a = trimOverlay(c, 'start', -5, true, 10, { min: 0, max: Infinity });
    expect(a.sourceStart).toBe(0);
    expect(a.start).toBe(0);
    const b = trimOverlay(c, 'end', 10, true, 10, { min: 0, max: Infinity });
    expect(b.sourceEnd).toBe(10);
    const n = trimOverlay(c, 'end', 10, true, 10, { min: 0, max: 7 });
    expect(n.start + overlayDuration(n)).toBe(7);
    const p = makeOverlayClip(image, 1, {}, 3);
    const p2 = trimOverlay(p, 'start', 1, false, 0, { min: 0, max: Infinity });
    expect(p2.start).toBe(2);
    expect(overlayDuration(p2)).toBe(2);
    expect(p2.sourceStart).toBe(0);
  });
});

describe('rows', () => {
  it('overlapping overlays go to free rows, trims stop at row neighbours', () => {
    const a = clip({ id: 'A', start: 0 });
    const b = clip({ id: 'B', start: 5 });
    const out = resolveOverlayRows([a, b], ['B']);
    expect(out.find((c) => c.id === 'B')!.row).toBe(1);
    const c = clip({ id: 'C', start: 12, row: 0 });
    expect(overlayTrimBounds([a, c], 'C')).toEqual({ min: 10, max: Infinity });
    let d = addOverlayClip(newProject(), a);
    d = addOverlayClip(d, b);
    expect(items(d, 'overlay').map((x) => x.row)).toEqual([0, 1]);
    d = moveOverlays(d, ['B'], 20, -1);
    expect(items(d, 'overlay').find((x) => x.id === 'B')!.row).toBe(0);
    d = removeAsset({ ...d, assets: [video] }, video.id);
    expect(items(d, 'overlay')).toHaveLength(0);
  });
});

describe('geometry', () => {
  it('card layouts: macOS adds a title bar, phone a bezel, plain keeps the picture ratio', () => {
    const plain = cardLayout('none', 0.1, 1000, 1600, 900);
    expect(plain.cardH).toBeCloseTo(562.5, 6);
    expect(plain.outerR).toBeCloseTo(56.25, 6);
    const mac = cardLayout('mac', 0, 1000, 1600, 900);
    expect(mac.content.y).toBeCloseTo(62, 6);
    expect(mac.cardH).toBeCloseTo(62 + 562.5, 6);
    const ph = cardLayout('phone', 0, 400, 1080, 1920);
    expect(ph.content.x).toBeCloseTo(18, 6);
    expect(ph.content.w).toBeCloseTo(364, 6);
    expect(ph.cardH).toBeCloseTo(364 * (1920 / 1080) + 36, 6);
    const r = overlayRect({ frame: 'none', radius: 0 }, { x: 0.5, y: 0.5, w: 0.5, rotation: 0, opacity: 1 }, 1600, 900, 1080, 1920);
    expect(r).toEqual({ x: 270, y: 960 - 151.875, w: 540, h: 303.75 });
  });

  it('perspective: no tilt is the identity, tiltY moves the right edge away (smaller)', () => {
    const id = makeProjector(400, 300, 0, 0);
    expect(id(100, -50)).toEqual({ x: 100, y: -50 });
    const p = makeProjector(400, 300, 0, 30);
    const right = p(200, 150);
    const left = p(-200, 150);
    expect(Math.abs(right.y)).toBeLessThan(Math.abs(left.y));
    expect(Math.abs(right.x)).toBeLessThan(200);
    const q = makeProjector(400, 300, 20, 0);
    expect(Math.abs(q(0, 150).y)).toBeGreaterThan(Math.abs(q(0, -150).y)); // bottom closer
    expect(tiltGrid(0, 0)).toBe(0);
    expect(tiltGrid(30, -10)).toBe(10);
  });

  it('triangle affine maps the three corners exactly', () => {
    const s = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 10 }];
    const d = [{ x: 5, y: 5 }, { x: 25, y: 8 }, { x: 2, y: 30 }];
    const m = triangleAffine(s[0], s[1], s[2], d[0], d[1], d[2])!;
    const apply = (p: { x: number; y: number }) => ({ x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] });
    for (let i = 0; i < 3; i++) {
      expect(apply(s[i]).x).toBeCloseTo(d[i].x, 9);
      expect(apply(s[i]).y).toBeCloseTo(d[i].y, 9);
    }
    expect(triangleAffine(s[0], s[0], s[2], d[0], d[1], d[2])).toBeNull();
  });
});

describe('project schema v5', () => {
  it('saves and reads overlays and video assets; v4 files get an empty overlay lane', () => {
    expect(PROJECT_SCHEMA_VERSION).toBeGreaterThanOrEqual(5);
    let d: ProjectDoc = { ...newProject(), assets: [{ ...video, proxyPath: '/p/proxy.mp4', fps: 30, videoCodec: 'hevc' }] };
    d = addOverlayClip(d, applyEnter(clip({ frame: 'mac', frameTitle: 'Màn hình', tiltY: 12, border: 0.004, borderColor: '#ff0000' }), 'slide-up'));
    const back = parseProject(serializeProject(d));
    const o = items(back, 'overlay')[0];
    expect(o.frame).toBe('mac');
    expect(o.frameTitle).toBe('Màn hình');
    expect(o.tiltY).toBe(12);
    expect(o.keyframes).toHaveLength(2);
    expect(o.keyframes[0].ease).toBe('out');
    expect(back.assets[0].kind).toBe('video');
    expect(back.assets[0].proxyPath).toBe('/p/proxy.mp4');
    expect(back.assets[0].hasAudio).toBe(true);
    const v4 = JSON.stringify({ version: 4, tracks: [{ id: 'v1', kind: 'video', clips: [{ sourceStart: 0, sourceEnd: 3 }] }] });
    const f = parseProject(v4);
    expect(f.tracks.map((t) => t.kind)).toEqual(['video', 'audio', 'music', 'sfx', 'overlay', 'image', 'graphic', 'subtitle']);
    expect(items(f, 'overlay')).toEqual([]);
  });

  it('bad overlay values are clamped or dropped', () => {
    const raw = {
      version: 5,
      tracks: [
        { id: 'v1', kind: 'video', clips: [{ sourceStart: 0, sourceEnd: 3 }] },
        {
          id: 'o1',
          kind: 'overlay',
          clips: [
            { assetId: 'a', sourceStart: 0, sourceEnd: 2, start: 0, w: 99, opacity: -1, frame: 'tv', tiltX: 400, keyframes: [{ t: 1, x: 0.2, ease: 'bounce' }] },
            { assetId: 'b', sourceStart: 0, sourceEnd: 2, start: 1 },
            { sourceStart: 0, sourceEnd: 1 },
          ],
        },
      ],
    };
    const f = parseProject(JSON.stringify(raw));
    const list = items(f, 'overlay');
    expect(list).toHaveLength(2);
    expect(list[0].w).toBe(3);
    expect(list[0].opacity).toBe(0);
    expect(list[0].frame).toBe('none');
    expect(list[0].tiltX).toBe(60);
    expect(list[0].keyframes[0].ease).toBeUndefined();
    expect(list[1].row).toBe(1); // overlapped row 0
    expect(() => parseProject(JSON.stringify({ ...raw, version: PROJECT_SCHEMA_VERSION + 1 }))).toThrow(new RegExp(`phiên bản ${PROJECT_SCHEMA_VERSION + 1}`));
  });
});

describe('hit box over the preview', () => {
  it('equals the card without tilt and wraps the projected card with tilt', async () => {
    const { overlayHitRect, overlayRect } = await import('../../src/core/overlay');
    const pose = { x: 0.5, y: 0.5, w: 0.5, rotation: 0, opacity: 1 };
    const flat = { frame: 'none' as const, radius: 0, tiltX: 0, tiltY: 0 };
    expect(overlayHitRect(flat, pose, 1600, 1000, 1000, 1000)).toEqual(overlayRect(flat, pose, 1600, 1000, 1000, 1000));
    const r = overlayRect(flat, pose, 1600, 1000, 1000, 1000);
    const t = overlayHitRect({ ...flat, tiltY: 25 }, pose, 1600, 1000, 1000, 1000);
    // turned around the vertical axis: narrower, one side nearer (taller)
    expect(t.w).toBeLessThan(r.w);
    expect(t.h).toBeGreaterThan(r.h);
    expect(t.x + t.w / 2).not.toBeCloseTo(500, 0);
  });
});
