// 2.4 D — ducking curve ("Hạ nhạc khi có giọng"), schema v8, sounds that follow their graphic.
import { describe, expect, it } from 'vitest';
import { curveToGain, DEFAULT_DUCK, docDuck, duckCurve, gainAt, normalizeDuck, voiceKeys, voiceLevel, type LevelTrack } from '../../src/core/duck';
import { dbToByte } from '../../src/core/audioAnalysis';
import { newProject, parseProject, serializeProject, docFromFile } from '../../src/core/project';
import { makeClip, withMainClips } from '../../src/core/timeline';
import { addAsset, addAudioClip, addGraphicClip, items, makeAudioClip, moveItems, removeItems, updateItems, defaultTracks } from '../../src/core/tracks';
import { addSfxClips, followGraphics, genSound, makeSfxClip, trimSfx, withSound } from '../../src/core/sfx';
import { PROJECT_SCHEMA_VERSION, type GraphicClip, type MediaAsset, type ProjectDoc } from '../../src/core/types';

const R = 100;

/** Level curve: -80 dB except `db` inside [a, b) (s). */
function level(n: number, parts: Array<[number, number, number]>): Float32Array {
  const out = new Float32Array(n).fill(-80);
  for (const [a, b, db] of parts) for (let i = Math.round(a * R); i < Math.round(b * R); i++) out[i] = db;
  return out;
}

const at = (c: Float32Array, t: number) => c[Math.round(t * R)];

describe('duckCurve', () => {
  it('no voice → the music is not touched', () => {
    const c = duckCurve(level(1000, []), R, DEFAULT_DUCK);
    expect(Math.min(...c)).toBe(0);
    expect(Math.max(...c)).toBe(0);
  });

  it('depth, look-ahead attack, hold and release have the set values', () => {
    const s = { depthDb: -12, thresholdDb: -40, attack: 0.15, release: 0.5, hold: 0.35 };
    const c = duckCurve(level(1000, [[2, 4, -20]]), R, s);
    // fully down from the first word to the end of the hold
    for (let t = 2; t < 4.34; t += 0.01) expect(at(c, t)).toBeCloseTo(-12, 5);
    // goes down during the 0,15 s BEFORE the voice (linear in dB)
    expect(at(c, 1.84)).toBeCloseTo(0, 5);
    expect(at(c, 1.925)).toBeCloseTo(-6, 0);
    expect(at(c, 1.99)).toBeLessThan(-11);
    // back up over 0,5 s after voice + hold
    expect(at(c, 4.34)).toBeCloseTo(-12, 5);
    expect(at(c, 4.59)).toBeCloseTo(-6, 0);
    expect(at(c, 4.84)).toBeCloseTo(0, 5);
    expect(at(c, 6)).toBe(0);
  });

  it('short pauses keep the music down, long pauses let it up', () => {
    const s = { ...DEFAULT_DUCK, hold: 0.35 };
    const c = duckCurve(level(1200, [[1, 2, -20], [2.2, 3, -20], [5, 6, -20]]), R, s);
    for (let t = 1; t < 3; t += 0.01) expect(at(c, t)).toBeCloseTo(s.depthDb, 5);
    expect(at(c, 4.2)).toBe(0); // 3 + 0,35 + 0,5 = 3,85 → up before the next words (look-ahead from 4,85)
  });

  it('voice under the threshold, or a blip, does not lower the music', () => {
    expect(Math.min(...duckCurve(level(600, [[1, 3, -50]]), R, DEFAULT_DUCK))).toBe(0);
    expect(Math.min(...duckCurve(level(600, [[1, 1.03, -10]]), R, DEFAULT_DUCK))).toBe(0);
  });

  it('gain curve: -12 dB = ×0,251; interpolation between points', () => {
    const g = curveToGain(new Float32Array([0, -12, -6]));
    expect(g[0]).toBe(1);
    expect(g[1]).toBeCloseTo(0.2512, 4);
    expect(gainAt({ rate: 100, gain: g }, 0.005)).toBeCloseTo((1 + 0.2512) / 2, 3);
    expect(gainAt({ rate: 100, gain: g }, 10)).toBeCloseTo(g[2], 6);
    expect(gainAt(null, 3)).toBe(1);
  });

  it('settings out of range are clamped', () => {
    expect(normalizeDuck({ depthDb: -99, attack: -1, hold: Number.NaN })).toEqual({ ...DEFAULT_DUCK, depthDb: -40, attack: 0.02 });
  });
});

const music: MediaAsset = { id: 'a1', kind: 'audio', name: 'nhac.mp3', size: 10, hash1mb: 'h', mime: 'audio/mpeg', duration: 60 };
const vo: MediaAsset = { id: 'a2', kind: 'audio', name: 'giong.wav', size: 10, hash1mb: 'h2', mime: 'audio/wav', duration: 20 };

function talkDoc(): ProjectDoc {
  const d = newProject('t');
  d.source = { name: 'a.mp4', size: 1, duration: 100, hash1mb: 'x', width: 1920, height: 1080, fps: 30, videoCodec: 'avc', audioCodec: 'aac', hasAudio: true };
  // clip 1: source 10..20 at timeline 0; clip 2: source 50..54 at 2× (timeline 10..12)
  return withMainClips(d, [makeClip(10, 20, { start: 0 }), makeClip(50, 54, { start: 10, speed: 2 })]);
}

/** Source level: speech (-20 dB) in source [12, 14) and [51, 52). */
const srcLevels: LevelTrack = (() => {
  const e = new Uint8Array(100 * R).fill(dbToByte(-80));
  for (const [a, b] of [[12, 14], [51, 52]]) for (let i = a * R; i < b * R; i++) e[i] = dbToByte(-20);
  return { rate: R, energy: e };
})();

describe('voice along the timeline', () => {
  it('maps the original audio through clip start, speed and volume', () => {
    const d = talkDoc();
    const keys = voiceKeys(d, (k) => (k === 'source' ? srcLevels : null));
    expect(keys.length).toBe(2);
    const lv = voiceLevel(keys, 12);
    expect(lv[Math.round(1 * R)]).toBeLessThan(-70);
    expect(lv[Math.round(2.5 * R)]).toBeCloseTo(-20, 0);
    // 2× clip: source 51..52 → timeline 10,5..11
    expect(lv[Math.round(10.7 * R)]).toBeCloseTo(-20, 0);
    expect(lv[Math.round(11.2 * R)]).toBeLessThan(-70);
  });

  it('muted original audio and quiet clips are not voice; voice-over clips are', () => {
    let d = talkDoc();
    d = { ...d, tracks: d.tracks.map((t) => (t.kind === 'audio' ? { ...t, muted: true } : t)) };
    expect(voiceKeys(d, () => srcLevels).length).toBe(0);
    d = addAsset(addAsset(d, music), vo);
    d = addAudioClip(d, makeAudioClip(vo, 3, { voice: true, sourceEnd: 5 }));
    const voLevels: LevelTrack = { rate: R, energy: new Uint8Array(20 * R).fill(dbToByte(-18)) };
    const keys = voiceKeys(d, (k) => (k === 'source' ? srcLevels : voLevels));
    expect(keys.length).toBe(1);
    expect(keys[0].start).toBe(3);
    expect(keys[0].end).toBe(8);
  });

  it('docDuck: null without ducked music; lists the source while its level is unknown', () => {
    let d = addAsset(talkDoc(), music);
    expect(docDuck(d, () => srcLevels)).toBeNull();
    d = addAudioClip(d, makeAudioClip(music, 0, { duck: true, sourceEnd: 12 }));
    expect(docDuck(d, () => null)?.pending).toEqual(['source']);
    const dd = docDuck(d, (k) => (k === 'source' ? srcLevels : null))!;
    expect(dd.pending).toEqual([]);
    expect(dd.db[Math.round(3 * R)]).toBeCloseTo(-12, 3);
    expect(dd.db[Math.round(7 * R)]).toBe(0);
    expect(gainAt(dd, 3)).toBeCloseTo(0.2512, 3);
  });
});

describe('schema v8', () => {
  it('writes version 8 with the sfx lane, duck / voice and audio settings; reads them back', () => {
    let d = addAsset(talkDoc(), music);
    d = addAudioClip(d, makeAudioClip(music, 0, { duck: true }));
    d = addAudioClip(d, makeAudioClip(music, 20, { voice: true }));
    d = addSfxClips(d, [makeSfxClip(genSound('pop', { seed: 3 }), 1.5), makeSfxClip({ user: 'a'.repeat(64), name: 'ting.wav', duration: 0.7 }, 2)]);
    d = { ...d, audio: { duck: { depthDb: -18 }, xfadeMs: 20, autoSfx: true, sfxSet: 'den-vang' } };
    const f = parseProject(serializeProject(d));
    expect(PROJECT_SCHEMA_VERSION).toBe(8);
    expect(f.version).toBe(8);
    expect(items(f, 'music').map((c) => [c.duck ?? false, c.voice ?? false])).toEqual([
      [true, false],
      [false, true],
    ]);
    const sfx = items(f, 'sfx');
    expect(sfx.length).toBe(2);
    expect(sfx[0].sound).toEqual({ gen: 'pop', seed: 3, len: 0.14, bright: 0.5 });
    expect(sfx[1].sound).toEqual({ user: 'a'.repeat(64), name: 'ting.wav', duration: 0.7 });
    expect(f.audio).toEqual({ duck: { ...DEFAULT_DUCK, depthDb: -18 }, xfadeMs: 20, autoSfx: true, sfxSet: 'den-vang' });
  });

  it('v7 files open with an empty sfx lane, no ducking, default sound settings', () => {
    const d = talkDoc();
    const raw = JSON.parse(serializeProject(addAudioClip(addAsset(d, music), makeAudioClip(music, 0))));
    raw.version = 7;
    raw.tracks = raw.tracks.filter((t: { kind: string }) => t.kind !== 'sfx');
    delete raw.audio;
    const f = docFromFile(parseProject(JSON.stringify(raw)));
    expect(f.tracks.map((t) => t.kind)).toEqual(defaultTracks().map((t) => t.kind));
    expect(items(f, 'sfx')).toEqual([]);
    expect(items(f, 'music')[0].duck).toBeUndefined();
    expect(f.audio).toBeUndefined();
  });

  it('bad sound entries are dropped; out-of-range values clamped', () => {
    const raw = JSON.parse(serializeProject(talkDoc()));
    raw.tracks.find((t: { kind: string }) => t.kind === 'sfx').clips = [
      { id: 'x1', start: 1, duration: 9, offset: 0, row: 99, volume: 7, sound: { gen: 'whoosh', seed: 0, len: 50, bright: 3 } },
      { id: 'x2', start: 1, duration: 1, sound: { gen: 'laser' } },
      { id: 'x3', start: 1, duration: 1, sound: { user: '../x', name: 'a' } },
    ];
    const s = items(parseProject(JSON.stringify(raw)), 'sfx');
    expect(s.length).toBe(1);
    expect(s[0].sound).toEqual({ gen: 'whoosh', seed: 1, len: 1.5, bright: 1 });
    expect(s[0].duration).toBe(1.5);
    expect(s[0].volume).toBe(2);
    expect(s[0].row).toBe(5);
  });
});

function gfx(id: string, start: number, duration: number): GraphicClip {
  return { id, templateId: 'chip', start, duration, row: 0, params: {} };
}

describe('sounds follow their graphic', () => {
  const base = () => {
    let d = addGraphicClip(talkDoc(), gfx('g1', 2, 3));
    d = addSfxClips(d, [makeSfxClip(genSound('pop'), 2.1, { id: 'xin', graphicId: 'g1', at: 'in' }), makeSfxClip(genSound('whoosh'), 4.7, { id: 'xout', graphicId: 'g1', at: 'out' }), makeSfxClip(genSound('ding'), 8, { id: 'free' })]);
    return d;
  };

  it('moving the graphic moves its sounds; free sounds stay', () => {
    const d0 = base();
    const d1 = followGraphics(d0, moveItems(d0, 'graphic', ['g1'], 1.5));
    const s = Object.fromEntries(items(d1, 'sfx').map((x) => [x.id, x.start]));
    expect(s.xin).toBeCloseTo(3.6, 6);
    expect(s.xout).toBeCloseTo(6.2, 6);
    expect(s.free).toBe(8);
  });

  it('trimming the end moves only the exit sound', () => {
    const d0 = base();
    const d1 = followGraphics(d0, updateItems(d0, 'graphic', ['g1'], { duration: 2 }));
    const s = Object.fromEntries(items(d1, 'sfx').map((x) => [x.id, x.start]));
    expect(s.xin).toBeCloseTo(2.1, 6);
    expect(s.xout).toBeCloseTo(3.7, 6);
  });

  it('deleting the graphic deletes its sounds', () => {
    const d0 = base();
    const d1 = followGraphics(d0, removeItems(d0, 'graphic', ['g1']));
    expect(items(d1, 'sfx').map((x) => x.id)).toEqual(['free']);
  });

  it('a sound moved by hand keeps its new place; moved together with the graphic it moves once', () => {
    const d0 = base();
    const d1 = followGraphics(d0, moveItems(d0, 'sfx', ['xin'], 0.4));
    expect(items(d1, 'sfx').find((x) => x.id === 'xin')!.start).toBeCloseTo(2.5, 6);
    const both = moveItems(moveItems(d0, 'graphic', ['g1'], 1), 'sfx', ['xin'], 1);
    const d2 = followGraphics(d0, both);
    expect(items(d2, 'sfx').find((x) => x.id === 'xin')!.start).toBeCloseTo(3.1, 6);
  });

  it('trim and change of sound keep the clip inside the sound', () => {
    const c = makeSfxClip(genSound('whoosh', { len: 0.5 }), 1);
    const l = trimSfx(c, 'l', 0.2, { min: 0, max: Infinity });
    expect(l.start).toBeCloseTo(1.2, 6);
    expect(l.offset).toBeCloseTo(0.2, 6);
    expect(l.duration).toBeCloseTo(0.3, 6);
    expect(trimSfx(l, 'r', 5, { min: 0, max: Infinity }).duration).toBeCloseTo(0.3, 6);
    expect(trimSfx(l, 'l', -5, { min: 0, max: Infinity }).start).toBeCloseTo(1, 6);
    const longer = withSound(c, genSound('whoosh', { len: 1 }));
    expect(longer.duration).toBe(1);
  });
});
