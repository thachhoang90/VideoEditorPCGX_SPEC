import { describe, expect, it } from 'vitest';
import { newProject, parseProject, serializeProject } from '../../src/core/project';
import { mainClips, makeClip, splitAt, withMainClips } from '../../src/core/timeline';
import { setSubtitleStyle, subtitleStyle } from '../../src/core/tracks';
import { PROJECT_SCHEMA_VERSION } from '../../src/core/types';

describe('project schema v4 (2.3.8)', () => {
  it('keeps transitions, zoom / shake, the new subtitle style fields and the cleanup log', () => {
    let d = withMainClips(newProject(), [
      makeClip(0, 5),
      makeClip(6, 10, { start: 5, transitionIn: { kind: 'morph', dur: 0.24, auto: 'cut' }, fx: { zoomFrom: 1, zoomTo: 1.15, shake: 0.6, auto: 'style' } }),
    ]);
    d = setSubtitleStyle(d, { boxColor: '#FFD400', boxOpacity: 0.9, outlineColor: '#000000', uppercase: true, wordsPerLine: 3, maxLines: 1 });
    d = {
      ...d,
      cleanupLog: {
        at: '2026-12-03T00:00:00Z',
        source: 'x',
        removed: 3,
        cuts: [{ start: 5, end: 6, reason: 'offscript', by: 'gemini' }, { start: 11, end: 12, reason: 'manual', by: 'user' }],
        topic: 'Chủ đề',
        sections: [{ start: 0, title: 'Mở đầu' }],
        smooth: { kind: 'morph', dur: 0.24 },
      },
    };
    const back = parseProject(serializeProject(d));
    expect(back.version).toBe(PROJECT_SCHEMA_VERSION);
    expect(PROJECT_SCHEMA_VERSION).toBeGreaterThanOrEqual(4);
    const c = mainClips(back)[1];
    expect(c.transitionIn).toEqual({ kind: 'morph', dur: 0.24, auto: 'cut' });
    expect(c.fx).toEqual({ zoomFrom: 1, zoomTo: 1.15, shake: 0.6, auto: 'style' });
    expect(subtitleStyle(back)).toMatchObject({ boxColor: '#FFD400', uppercase: true, wordsPerLine: 3, maxLines: 1 });
    expect(back.cleanupLog?.cuts.map((x) => x.reason)).toEqual(['offscript', 'manual']);
    expect(back.cleanupLog?.cuts[1].by).toBe('user');
    expect(back.cleanupLog?.smooth).toEqual({ kind: 'morph', dur: 0.24 });
    expect(back.cleanupLog?.sections).toEqual([{ start: 0, title: 'Mở đầu' }]);
  });

  it('drops a transition of an unknown kind and an effect that does nothing', () => {
    const raw = JSON.parse(serializeProject(withMainClips(newProject(), [makeClip(0, 5)])));
    raw.tracks[0].clips[0].transitionIn = { kind: 'spin', dur: 1 };
    raw.tracks[0].clips[0].fx = { zoomFrom: 1, zoomTo: 1 };
    const c = mainClips(parseProject(JSON.stringify(raw)))[0];
    expect(c.transitionIn).toBeUndefined();
    expect(c.fx).toBeUndefined();
  });

  it('a file from a newer app version is refused', () => {
    const raw = JSON.parse(serializeProject(newProject()));
    raw.version = PROJECT_SCHEMA_VERSION + 1;
    expect(() => parseProject(JSON.stringify(raw))).toThrow(/mới hơn/);
  });

  it('splitting a clip with a zoom animation splits the animation; the transition stays on the left part', () => {
    const d = withMainClips(newProject(), [makeClip(0, 10, { transitionIn: { kind: 'dissolve', dur: 0.3 }, fx: { zoomFrom: 1, zoomTo: 1.2 } })]);
    const r = splitAt(d, 5);
    const [a, b] = mainClips(r.doc);
    expect(a.fx).toMatchObject({ zoomFrom: 1, zoomTo: 1.1 });
    expect(b.fx).toMatchObject({ zoomFrom: 1.1, zoomTo: 1.2 });
    expect(a.transitionIn?.kind).toBe('dissolve');
    expect(b.transitionIn).toBeUndefined();
  });
});
