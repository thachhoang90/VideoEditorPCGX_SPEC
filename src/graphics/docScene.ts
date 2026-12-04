// 2.4 B — scene of the current project for the graphics runtime (preview and
// export), with the transcript words mapped onto the edited timeline.
import type { ProjectDoc, Transcript } from '../core/types';
import { mainClips } from '../core/timeline';
import { mapWordsToTimeline } from '../core/subtitles';
import { outputSize } from '../core/exportSettings';
import { buildScene } from './model';
import type { Scene } from './types';
import { layoutSegments, type LayoutSeg } from './layout';

/** Output size the scene is laid out for (the export size; the aspect when there is no video yet). */
export function sceneSize(doc: ProjectDoc): { w: number; h: number } {
  const src = doc.source;
  if (src?.width && src.height) {
    const o = outputSize(doc.aspect, doc.exportSettings.resolution, src.width, src.height);
    return { w: o.width, h: o.height };
  }
  return { w: 1080, h: Math.round((1080 * doc.aspect.h) / Math.max(0.01, doc.aspect.w)) };
}

/** Scene of the export: subtitles only when they are burned in. */
export function exportScene(doc: ProjectDoc, transcript: Transcript | undefined | null, outW: number, outH: number, subtitles: boolean): Scene {
  const words = transcript?.words?.length ? mapWordsToTimeline(transcript.words, mainClips(doc)) : null;
  return buildScene(doc, { outW, outH, timelineWords: words, subtitles });
}

let layoutMemo: { doc: ProjectDoc; transcript?: Transcript | null; segs: LayoutSeg[] } | null = null;

/** 2.4 C: layout segments of the project (canvas layouts of the "Đồ họa" lane), memoised. */
export function docLayout(doc: ProjectDoc, transcript: Transcript | undefined | null): LayoutSeg[] {
  if (layoutMemo && layoutMemo.doc === doc && layoutMemo.transcript === transcript) return layoutMemo.segs;
  const words = transcript?.words?.length ? mapWordsToTimeline(transcript.words, mainClips(doc)) : null;
  const segs = layoutSegments(doc, words);
  layoutMemo = { doc, transcript, segs };
  return segs;
}

let memo: { doc: ProjectDoc; transcript?: Transcript; w: number; h: number; scene: Scene } | null = null;

export function docScene(doc: ProjectDoc, transcript: Transcript | undefined, outW: number, outH: number): Scene {
  if (memo && memo.doc === doc && memo.transcript === transcript && memo.w === outW && memo.h === outH) return memo.scene;
  const words = transcript?.words?.length ? mapWordsToTimeline(transcript.words, mainClips(doc)) : null;
  const scene = buildScene(doc, { outW, outH, timelineWords: words });
  memo = { doc, transcript, w: outW, h: outH, scene };
  return scene;
}
