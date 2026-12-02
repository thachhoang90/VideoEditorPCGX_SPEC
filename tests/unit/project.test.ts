import { describe, expect, it } from 'vitest';
import { docFromFile, newProject, parseProject, ProjectParseError, serializeProject } from '../../src/core/project';
import { makeClip, mainClips, withMainClips } from '../../src/core/timeline';
import { PROJECT_SCHEMA_VERSION } from '../../src/core/types';

function sample() {
  const d = newProject('Thử');
  d.source = { name: 'a.mp4', size: 123, duration: 60, hash1mb: 'abc', width: 1920, height: 1080, fps: 30, videoCodec: 'avc', audioCodec: 'aac', hasAudio: true };
  return withMainClips(d, [makeClip(1, 4, { origin: 'ai', reason: 'hook mạnh' }), makeClip(10, 12)]);
}

describe('.timeline.json', () => {
  it('round-trips a project', () => {
    const d = sample();
    const json = serializeProject(d, { version: 1, done: { audio: true, video: false } });
    const f = parseProject(json);
    expect(f.version).toBe(PROJECT_SCHEMA_VERSION);
    expect(f.app).toBe('video-editor-pcgx');
    expect(f.analysis?.done.audio).toBe(true);
    const back = docFromFile(f);
    expect(mainClips(back).map((c) => [c.sourceStart, c.sourceEnd, c.origin, c.reason])).toEqual([
      [1, 4, 'ai', 'hook mạnh'],
      [10, 12, 'user', undefined],
    ]);
    expect(back.source?.hash1mb).toBe('abc');
  });

  it('never contains API keys', () => {
    const json = serializeProject(sample());
    expect(json).not.toMatch(/api[_-]?key|xi-api-key|x-goog-api-key/i);
  });

  it('accepts a minimal hand-written file and fills defaults', () => {
    const f = parseProject(
      JSON.stringify({
        version: 1,
        name: 'Viết tay',
        tracks: [{ id: 'v1', kind: 'video', clips: [{ sourceStart: 0, sourceEnd: 5 }, { sourceStart: 20, sourceEnd: 22.5, crop: { mode: 'fit-blur' } }] }],
      }),
    );
    const clips = mainClips(docFromFile(f));
    expect(clips.length).toBe(2);
    expect(clips[1].start).toBe(5);
    expect(clips[1].crop.mode).toBe('fit-blur');
    expect(clips[0].volume).toBe(1);
    expect(f.tracks.some((t) => t.kind === 'audio')).toBe(true);
    expect(f.aspect).toEqual({ preset: '9:16', w: 9, h: 16 });
  });

  it('clamps clips to the source duration', () => {
    const f = parseProject(
      JSON.stringify({
        version: 1,
        source: { name: 'a', size: 1, duration: 10, hash1mb: 'h' },
        tracks: [{ kind: 'video', clips: [{ sourceStart: 8, sourceEnd: 50 }] }],
      }),
    );
    expect((f.tracks[0].clips[0] as { sourceEnd: number }).sourceEnd).toBe(10);
  });

  it('rejects broken files with Vietnamese messages', () => {
    expect(() => parseProject('{oops')).toThrow(ProjectParseError);
    expect(() => parseProject('{oops')).toThrow(/JSON/);
    expect(() => parseProject(JSON.stringify({ version: 99 }))).toThrow(/phiên bản 99/);
    expect(() => parseProject(JSON.stringify({ version: 1, tracks: [{ kind: 'video', clips: [{ sourceStart: 5, sourceEnd: 2 }] }] }))).toThrow(/sourceEnd/);
    expect(() => parseProject(JSON.stringify({ version: 1, tracks: [{ kind: 'audio', clips: [] }] }))).toThrow(/track video/);
  });
});
