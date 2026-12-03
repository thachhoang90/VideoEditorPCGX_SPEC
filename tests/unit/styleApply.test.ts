import { describe, expect, it } from 'vitest';
import { applyStyle, defaultStyleOptions, styleAvailability, PUNCH_ZOOM } from '../../src/core/styleApply';
import { newProject } from '../../src/core/project';
import { clipDuration, mainClips, makeClip, withMainClips } from '../../src/core/timeline';
import { items, setCues } from '../../src/core/tracks';
import type { StyleFormula } from '../../src/core/styleMath';
import type { MediaAsset, TranscriptWord } from '../../src/core/types';
import { explainYtdlp, logTail, supportsJsRuntimes } from '../../electron/ytdlp';

function formula(over: Partial<StyleFormula> = {}): StyleFormula {
  return {
    app: 'video-editor-pcgx',
    kind: 'style-formula',
    version: 2,
    name: 'Mẫu',
    createdAt: '',
    source: { type: 'file', label: 'a.mp4', duration: 60, analysedSeconds: 60, width: 1280, height: 720, fps: 30 },
    pacing: { shots: 12, avgShot: 5, medianShot: 4.4, minShot: 0.9, maxShot: 16, cutsPerMinute: 11.8, shortShare: 0.12, rhythm: 'thất thường' },
    hook: { seconds: 3, cuts: 0, motion: 'vừa', louderDb: 0, speechAtStart: true, faceAtStart: true, zoomInHook: false },
    subtitles: { found: true, position: 'dưới', posY: 0.8, sizePct: 0.08, color: '#000000', outline: false, box: true, boxColor: '#FFD400', wordsPerLine: 3, linesPerCue: 1 },
    motion: { punchIns: 22, zoomIns: 20, zoomOuts: 2, smoothZooms: 0, shakes: 1, zoomsPerMinute: 2.2, shakesPerMinute: 1, zoomInterval: 25 },
    broll: { applicable: true, count: 5, share: 0.02, avgLength: 2.1, interval: 20 },
    music: { present: true, belowVoiceDb: 14, relative: 0.2, loudness: -20, description: '' },
    transitions: { checked: 10, counts: { cut: 7, dissolve: 0, fade: 0, flash: 0, blur: 3, zoom: 0, whip: 0 }, main: 'blur', share: 0.3, avgDur: 0.3 },
    tips: [],
    aiReader: 'Gemini',
    ...over,
  };
}

// one 60 s clip, a word every 0.5 s with a pause after every sentence of 8 words
const words: TranscriptWord[] = [];
for (let i = 0, t = 0.2; t < 59; i++) {
  const end = i % 8 === 7;
  words.push({ text: end ? `từ${i}.` : `từ${i}`, start: Math.round(t * 1000) / 1000, end: Math.round((t + 0.35) * 1000) / 1000 });
  t += end ? 0.9 : 0.45;
}
const img: MediaAsset = { id: 'img1', kind: 'image', name: 'minh-hoa.png', size: 1, hash1mb: 'x', mime: 'image/png', width: 1600, height: 900 };
const song: MediaAsset = { id: 'aud1', kind: 'audio', name: 'nhac.mp3', size: 1, hash1mb: 'y', mime: 'audio/mpeg', duration: 120 };

function project() {
  let d = withMainClips(newProject(), [makeClip(0, 60)]);
  d = { ...d, assets: [img, song] };
  d = setCues(d, [{ start: 0.2, end: 3.5, text: words.slice(0, 7).map((w) => w.text).join(' ') }]);
  return d;
}

describe('Áp dụng phong cách vào video (2.3.8)', () => {
  it('everything the formula has is available when the library has pictures and music', () => {
    const a = styleAvailability(formula(), { images: [img], audios: [song] });
    expect(Object.values(a).every((x) => x.ok)).toBe(true);
    const old = styleAvailability(formula({ transitions: undefined }), { images: [], audios: [] });
    expect(old.transitions.ok).toBe(false);
    expect(old.broll.note).toContain('thư viện');
  });

  it('applies pacing, zooms, transitions, shake, subtitles, B-roll and music in one go', () => {
    const f = formula();
    const ctx = { words, out: { w: 1080, h: 1920 }, images: [img], audios: [song] };
    const { doc, report } = applyStyle(project(), f, defaultStyleOptions(f, ctx), ctx);
    const clips = mainClips(doc);
    // pacing: ~60 / 4.4 pieces, cut only between words, framing alternates
    expect(clips.length).toBeGreaterThanOrEqual(8);
    for (const c of clips.slice(1)) expect(words.some((w) => c.sourceStart > w.start && c.sourceStart < w.end)).toBe(false);
    expect(clips.filter((c) => c.fx?.zoomFrom === PUNCH_ZOOM).length).toBeGreaterThan(2);
    // the timeline length does not change
    expect(clips.reduce((n, c) => n + clipDuration(c), 0)).toBeCloseTo(60, 6);
    // transitions: blur on ~30 % of the cuts
    const tr = clips.filter((c) => c.transitionIn?.kind === 'blur');
    expect(tr.length).toBeGreaterThan(0);
    expect(tr.length).toBeLessThanOrEqual(Math.ceil((clips.length - 1) * 0.4));
    // shake on some clips
    expect(clips.some((c) => (c.fx?.shake ?? 0) > 0)).toBe(true);
    // subtitles: the size is carried over, the cue split to 3 words, yellow box kept
    const st = doc.tracks.find((t) => t.kind === 'subtitle')!;
    expect(st.kind === 'subtitle' && st.style.boxColor).toBe('#FFD400');
    expect(items(doc, 'subtitle').every((c) => c.text.split(/\s+/).length <= 3)).toBe(true);
    // B-roll pictures cover the frame, music bed under the voice
    const broll = items(doc, 'image').filter((c) => c.id.startsWith('sb_'));
    expect(broll.length).toBeGreaterThanOrEqual(2);
    expect(broll[0].w).toBeGreaterThan(1.5);
    const music = items(doc, 'music');
    expect(music).toHaveLength(1);
    expect(music[0].volume).toBeCloseTo(0.2);
    expect(report.length).toBeGreaterThanOrEqual(6);
  });

  it('applying again replaces what the previous run added', () => {
    const f = formula();
    const ctx = { words, out: { w: 1080, h: 1920 }, images: [img], audios: [song] };
    const once = applyStyle(project(), f, defaultStyleOptions(f, ctx), ctx).doc;
    const twice = applyStyle(once, f, defaultStyleOptions(f, ctx), ctx).doc;
    expect(items(twice, 'music')).toHaveLength(1);
    expect(items(twice, 'image').length).toBe(items(once, 'image').length);
    expect(mainClips(twice).length).toBe(mainClips(once).length);
  });

  it('a hand-set transition or zoom is left alone', () => {
    const f = formula();
    const ctx = { words: null, out: { w: 1080, h: 1920 }, images: [], audios: [] };
    let d = withMainClips(newProject(), [makeClip(0, 3), makeClip(5, 8, { start: 3, transitionIn: { kind: 'flash', dur: 0.2 }, fx: { zoomFrom: 1.3, zoomTo: 1.3 } })]);
    d = applyStyle(d, f, { pacing: false, zoom: true, transitions: true, shake: true, subtitles: false, broll: false, music: false }, ctx).doc;
    const c = mainClips(d)[1];
    expect(c.transitionIn?.kind).toBe('flash');
    expect(c.fx?.zoomFrom).toBe(1.3);
  });
});

describe('yt-dlp helpers (2.3.8)', () => {
  it('knows which yt-dlp takes --js-runtimes', () => {
    expect(supportsJsRuntimes('2025.11.12')).toBe(true);
    expect(supportsJsRuntimes('2026.03.01')).toBe(true);
    expect(supportsJsRuntimes('2025.10.22')).toBe(false);
    expect(supportsJsRuntimes('nightly')).toBe(false);
  });

  it('explains the usual failures in Vietnamese', () => {
    expect(explainYtdlp('ERROR: [youtube] x: Sign in to confirm you’re not a bot.')).toContain('không phải robot');
    expect(explainYtdlp('ERROR: [youtube] x: Requested format is not available.')).toContain('định dạng');
    expect(explainYtdlp('ERROR: unable to download video data: HTTP Error 403: Forbidden')).toContain('403');
    expect(explainYtdlp('ERROR: [youtube] x: Private video. Sign in if you have access')).toContain('riêng tư');
    expect(explainYtdlp('WARNING: [youtube] No supported JavaScript runtime could be found')).toContain('JavaScript');
    expect(explainYtdlp('something odd')).toContain('yt-dlp');
  });

  it('keeps the useful end of the log without progress lines', () => {
    const log = ['a', '[download]  10.0% of 1MiB', 'b', 'ERROR: c'].join('\n');
    expect(logTail(log)).toBe('a\nb\nERROR: c');
  });
});
