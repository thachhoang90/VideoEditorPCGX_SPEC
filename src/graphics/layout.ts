// 2.4 C — layouts drawn on the video canvas (plan §5.2): blur + darken the
// main video while a card shows, split screen (main video in a rounded card,
// gradient background), full-screen background (gradient / grid / particles)
// and punch-in zoom on emphasised words. Pure: the segments come from the
// "Đồ họa" lane, the state at time t is a plain object; src/media/layoutDraw.ts
// draws it, the same code in the preview and in the export worker.
import type { GraphicParamValue, ProjectDoc, TranscriptWord } from '../core/types';
import { getTrack, items, subtitleStyle } from '../core/tracks';
import { cueWordTimes, docTheme, isHtmlPreset, resolveParams, templateById } from './model';
import { type LayoutSeg } from './layoutState';
import type { Theme } from './types';

export * from './layoutState';

const num = (v: GraphicParamValue | undefined, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

/** Emphasised words of the subtitle cues (timeline time). */
function emphHits(doc: ProjectDoc, timelineWords?: TranscriptWord[] | null): Array<[number, number]> {
  const track = getTrack(doc, 'subtitle');
  if (!track) return [];
  const out: Array<[number, number]> = [];
  for (const cue of track.clips) {
    if (!cue.emph?.length) continue;
    const times = cueWordTimes(cue, timelineWords);
    for (const i of cue.emph) {
      const w = times[i];
      if (w) out.push([cue.start + w.start, cue.start + Math.max(w.end, w.start + 0.2)]);
    }
  }
  return out.sort((a, b) => a[0] - b[0]);
}

/** A graphic as the layouts see it (lane clip or test item). */
export interface LayoutSource {
  templateId: string;
  params: Record<string, GraphicParamValue>;
  start: number;
  duration: number;
  row: number;
}

/** Layout segments of some graphics (theme colours resolved; `hits` = emphasised words for punch-in). */
export function graphicLayoutSegs(list: LayoutSource[], theme: Theme, hits: () => Array<[number, number]>): LayoutSeg[] {
  const segs: LayoutSeg[] = [];
  list.forEach((c, i) => {
    const def = templateById(c.templateId);
    if (!def) return;
    const p = resolveParams(def, c.params, theme);
    const base = { start: c.start, end: c.start + c.duration, z: c.row * 1000 + i, p };
    if (def.meta.layout && def.meta.layout !== 'blur') {
      const seg: LayoutSeg = { kind: def.meta.layout, ...base };
      if (def.meta.layout === 'punch' && p.mode === 'emph') seg.hits = hits().filter(([a, b]) => b > base.start && a < base.end);
      segs.push(seg);
    }
    if (num(p.bgBlur, 0) > 0 || num(p.bgDim, 0) > 0) segs.push({ kind: 'blur', ...base });
  });
  return segs.sort((a, b) => a.z - b.z);
}

/**
 * Layout segments of a project: graphics whose template has a layout
 * (split, fullscreen, punch) or whose "bgBlur" / "bgDim" is above 0.
 */
export function layoutSegments(doc: ProjectDoc, timelineWords?: TranscriptWord[] | null): LayoutSeg[] {
  const track = getTrack(doc, 'graphic');
  if (!track || track.hidden) return [];
  let hits: Array<[number, number]> | null = null;
  return graphicLayoutSegs(items(doc, 'graphic'), docTheme(doc), () => (hits ??= emphHits(doc, timelineWords)));
}

/** Does the subtitle style draw on the canvas (so a full-screen background must stay under it)? */
export function subtitlesOnCanvas(doc: ProjectDoc): boolean {
  return !isHtmlPreset(subtitleStyle(doc));
}
