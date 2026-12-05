// 2.3.8 "Áp dụng phong cách vào video": turn a learnt style formula into
// edits of the current project — not only the subtitle look (2.3.6) but the
// pacing, zooms, transitions, shake, B-roll pictures and music bed:
// - Nhịp cắt: long clips are split at pauses between words near the reference
//   shot length and every other piece is framed tighter (a "visual cut", the
//   way talking-head channels keep the rhythm without losing words);
// - Zoom: punch-ins (static 112 %) or slow zooms in / out at the measured rate;
// - Chuyển cảnh: the reference's main transition on the same share of cuts;
// - Rung: a light shake on as many clips as the reference uses;
// - Phụ đề: the look (size relative to the short side, colours with a contrast
//   check, box colour, capitals) and the cues split again to its words/line;
// - B-roll: pictures of the library as full-frame overlays at its rhythm;
// - Nhạc nền: an audio file of the library under the voice at its level.
// Everything it adds is marked (auto: 'style', ids sb_ / sm_) and replaced
// when a style is applied again. Pure function.
import type { LearnedStyle, MediaAsset, ProjectDoc, StyleAutoOptions, SubtitleStyle, TranscriptWord, TransitionKind } from './types';
import type { StyleFormula } from './styleMath';
import { subtitleStyleFrom } from './styleMath';
import { clipDuration, isImageClip, mainClips, splitClipAt, timelineDuration, uid, withMainClips } from './timeline';
import { addAudioClip, addImageClip, items, makeAudioClip, makeImageClip, setCues, setSubtitleStyle, subtitleStyle, withTrack } from './tracks';
import { mapWordsToTimeline, resplitCues, segmentOptionsFor, wordsToCues } from './subtitles';

export interface StyleApplyOptions {
  pacing: boolean;
  zoom: boolean;
  transitions: boolean;
  shake: boolean;
  subtitles: boolean;
  broll: boolean;
  music: boolean;
}

export interface StyleApplyContext {
  /** Transcript words in SOURCE time (null = none). */
  words: TranscriptWord[] | null;
  /** Output frame size (only the aspect matters). */
  out: { w: number; h: number };
  images: MediaAsset[];
  audios: MediaAsset[];
}

/** What can be applied, with the reason when not (for the checkboxes). */
export function styleAvailability(f: StyleFormula, ctx: Pick<StyleApplyContext, 'images' | 'audios'>): Record<keyof StyleApplyOptions, { ok: boolean; note: string }> {
  const n = (v: number, d = 1) => v.toFixed(d).replace('.', ',');
  const tr = f.transitions;
  return {
    pacing: f.pacing.shots > 1 && f.pacing.cutsPerMinute >= 3 ? { ok: true, note: `đổi khung mỗi ~${n(Math.min(12, Math.max(1.2, f.pacing.medianShot || f.pacing.avgShot)))} giây, ở chỗ ngắt lời` } : { ok: false, note: 'video mẫu gần như không cắt' },
    zoom: f.motion.zoomsPerMinute >= 0.5 ? { ok: true, note: `${n(f.motion.zoomsPerMinute)} lần/phút, ${f.motion.punchIns >= f.motion.smoothZooms ? 'zoom giật' : 'zoom chậm'}` } : { ok: false, note: 'video mẫu ít zoom' },
    transitions: tr ? (tr.main && tr.share >= 0.05 ? { ok: true, note: `${TR_NAME[tr.main]} ở ~${Math.round(tr.share * 100)}% điểm cắt` } : { ok: false, note: 'video mẫu cắt thẳng' }) : { ok: false, note: 'công thức cũ (2.3.6) chưa đo chuyển cảnh: phân tích lại video mẫu' },
    shake: f.motion.shakesPerMinute >= 0.3 ? { ok: true, note: `${n(f.motion.shakesPerMinute)} lần/phút` } : { ok: false, note: 'video mẫu không rung' },
    subtitles: f.subtitles.found ? { ok: true, note: 'cỡ, vị trí, màu, nền, số chữ mỗi dòng' } : { ok: false, note: f.aiReader ? 'video mẫu không có phụ đề' : 'cần key Gemini khi phân tích để đọc kiểu phụ đề' },
    broll: f.broll.applicable && f.broll.count ? (ctx.images.length ? { ok: true, note: `${ctx.images.length} ảnh trong thư viện, mỗi ~${Math.round(f.broll.interval ?? 15)} giây` } : { ok: false, note: 'thêm ảnh vào thư viện (tab Ảnh) trước' }) : { ok: false, note: 'video mẫu không xen B-roll' },
    music: f.music.present ? (ctx.audios.length ? { ok: true, note: `"${ctx.audios[0].name}" ở ~${Math.round((f.music.relative ?? 0.2) * 100)}% âm lượng` } : { ok: false, note: 'thêm file nhạc vào thư viện (tab Âm thanh) trước' }) : { ok: false, note: 'video mẫu không có nhạc nền' },
  };
}

export function defaultStyleOptions(f: StyleFormula, ctx: Pick<StyleApplyContext, 'images' | 'audios'>): StyleApplyOptions {
  const a = styleAvailability(f, ctx);
  return { pacing: a.pacing.ok, zoom: a.zoom.ok, transitions: a.transitions.ok, shake: a.shake.ok, subtitles: a.subtitles.ok, broll: a.broll.ok, music: a.music.ok };
}

const TR_NAME: Record<string, string> = { dissolve: 'hòa trộn', fade: 'mờ qua đen', flash: 'lóe sáng', blur: 'làm mờ', zoom: 'zoom', whip: 'lướt nhanh' };
export const PUNCH_ZOOM = 1.12;

/** Indexes of n items spread evenly over 0..len-1 (deterministic). */
function spread(len: number, n: number, offset = 0.5): number[] {
  if (len <= 0 || n <= 0) return [];
  const k = Math.min(len, n);
  return Array.from(new Set(Array.from({ length: k }, (_, i) => Math.min(len - 1, Math.floor(((i + offset) * len) / k)))));
}

export function applyStyle(doc: ProjectDoc, f: StyleFormula, o: StyleApplyOptions, ctx: StyleApplyContext): { doc: ProjectDoc; report: string[] } {
  const report: string[] = [];
  // 0. what an earlier "Áp dụng phong cách" added goes away
  let clips = mainClips(doc).map((c) => {
    let nc = c;
    if (c.transitionIn?.auto === 'style') {
      nc = { ...nc };
      delete nc.transitionIn;
    }
    if (c.fx?.auto === 'style') {
      nc = { ...nc };
      delete nc.fx;
    }
    return nc;
  });
  let d: ProjectDoc = withTrack(doc, 'image', (t) => ({ ...t, clips: t.clips.filter((c) => !c.id.startsWith('sb_')) }));
  d = withTrack(d, 'music', (t) => ({ ...t, clips: t.clips.filter((c) => !c.id.startsWith('sm_')) }));
  const words = (ctx.words ?? []).filter((w) => w.end > w.start).sort((a, b) => a.start - b.start);

  // 1. pacing: split long clips at pauses and frame every other piece tighter
  if (o.pacing) {
    const target = Math.min(12, Math.max(1.2, f.pacing.medianShot || f.pacing.avgShot));
    let splits = 0;
    const next: typeof clips = [];
    for (const c of clips) {
      const dur = clipDuration(c);
      if (isImageClip(c) || dur < target * 1.6) {
        next.push(c);
        continue;
      }
      const sp = c.speed || 1;
      // candidate cut points: the middle of gaps between words (≥ 0,08 s), sentence ends first
      const inside = words.filter((w) => w.start >= c.sourceStart && w.end <= c.sourceEnd);
      const gaps: Array<{ t: number; strong: boolean }> = [];
      for (let i = 0; i + 1 < inside.length; i++) {
        const g = inside[i + 1].start - inside[i].end;
        if (g >= 0.08 || /[.!?…,;:]$/.test(inside[i].text)) gaps.push({ t: (inside[i].end + inside[i + 1].start) / 2, strong: /[.!?…]$/.test(inside[i].text) || g >= 0.3 });
      }
      const cuts: number[] = [];
      let last = c.sourceStart;
      while (c.sourceEnd - last > target * 1.5 * sp) {
        const ideal = last + target * sp;
        const win = target * 0.4 * sp;
        let pick: number | null = null;
        if (words.length) {
          const near = gaps.filter((g) => Math.abs(g.t - ideal) <= win && g.t - last >= 0.8 * sp && c.sourceEnd - g.t >= 0.8 * sp);
          near.sort((a, b) => Number(b.strong) - Number(a.strong) || Math.abs(a.t - ideal) - Math.abs(b.t - ideal));
          pick = near[0]?.t ?? null;
          if (pick === null) {
            // no pause near: move on to the next pause after the ideal point
            const later = gaps.find((g) => g.t > ideal && c.sourceEnd - g.t >= 0.8 * sp);
            if (!later) break;
            pick = later.t;
          }
        } else pick = ideal;
        cuts.push(pick);
        last = pick;
      }
      let rest = c;
      const pieces: typeof clips = [];
      for (const t of cuts) {
        const [l, r] = splitClipAt(rest, t);
        pieces.push(l);
        rest = r;
      }
      pieces.push(rest);
      splits += pieces.length - 1;
      pieces.forEach((p, i) => next.push(i % 2 === 1 && !p.fx ? { ...p, fx: { zoomFrom: PUNCH_ZOOM, zoomTo: PUNCH_ZOOM, auto: 'style' } } : p));
    }
    clips = next;
    report.push(splits ? `Nhịp cắt: thêm ${splits} điểm đổi khung (100 % ↔ ${Math.round(PUNCH_ZOOM * 100)} %) ở chỗ ngắt lời.` : 'Nhịp cắt: các đoạn đã ngắn sẵn, không cần chia thêm.');
  }

  const total = clips.reduce((n, c) => n + clipDuration(c), 0);
  const minutes = Math.max(total / 60, 1 / 60);
  const vidIdx = clips.map((c, i) => (isImageClip(c) ? -1 : i)).filter((i) => i >= 0);

  // 2. zooms at the measured rate (the framing changes of step 1 already count as zooms)
  if (o.zoom) {
    const want = Math.round(f.motion.zoomsPerMinute * minutes);
    const have = clips.filter((c) => c.fx?.auto === 'style').length;
    const free = vidIdx.filter((i) => !clips[i].fx);
    const n = Math.max(0, Math.min(free.length, want - have));
    const punchFirst = f.motion.punchIns >= f.motion.smoothZooms;
    const zoomIn = (f.motion.zoomIns ?? 1) >= (f.motion.zoomOuts ?? 0);
    let added = 0;
    for (const k of spread(free.length, n)) {
      const i = free[k];
      const slow = punchFirst ? added % 3 === 2 && f.motion.smoothZooms > 0 : added % 3 !== 2 || !f.motion.punchIns;
      clips[i] = { ...clips[i], fx: slow ? (zoomIn ? { zoomFrom: 1, zoomTo: 1.1, auto: 'style' } : { zoomFrom: 1.1, zoomTo: 1, auto: 'style' }) : { zoomFrom: PUNCH_ZOOM, zoomTo: PUNCH_ZOOM, auto: 'style' } };
      added++;
    }
    report.push(added ? `Zoom: thêm ${added} lần (${punchFirst ? 'chủ yếu zoom giật' : 'chủ yếu zoom chậm'}${zoomIn ? '' : ', thu ra'}), tổng ~${Math.round(f.motion.zoomsPerMinute * 10) / 10} lần/phút như video mẫu.` : 'Zoom: nhịp đổi khung đã đủ số lần zoom của video mẫu.');
  }

  // 3. the reference's main transition on the same share of the cuts
  if (o.transitions && f.transitions?.main) {
    const kind = f.transitions.main as TransitionKind;
    const dur = Math.min(0.8, Math.max(0.15, f.transitions.avgDur || 0.3));
    const bounds = clips.map((_c, i) => i).filter((i) => i > 0 && Math.abs(clips[i].start - (clips[i - 1].start + clipDuration(clips[i - 1]))) < 0.05 && !clips[i].transitionIn);
    const n = Math.round(bounds.length * Math.min(1, f.transitions.share));
    let added = 0;
    for (const k of spread(bounds.length, n)) {
      const i = bounds[k];
      const dd = Math.min(dur, clipDuration(clips[i]) * 0.45);
      if (dd < 0.08) continue;
      clips[i] = { ...clips[i], transitionIn: { kind, dur: Math.round(dd * 100) / 100, auto: 'style' } };
      added++;
    }
    report.push(`Chuyển cảnh: ${TR_NAME[kind]} ở ${added}/${bounds.length} điểm cắt.`);
  }

  // 4. light shake
  if (o.shake) {
    const n = Math.max(1, Math.round(f.motion.shakesPerMinute * minutes));
    let added = 0;
    for (const k of spread(vidIdx.length, n, 0.3)) {
      const i = vidIdx[k];
      const c = clips[i];
      if (c.fx && c.fx.auto !== 'style') continue;
      clips[i] = { ...c, fx: { ...(c.fx ?? { zoomFrom: 1, zoomTo: 1 }), shake: 0.6, auto: 'style' } };
      added++;
    }
    report.push(`Rung nhẹ: ${added} đoạn.`);
  }

  // positions after the splits (back to back inside each run)
  let t = clips.length ? clips[0].start : 0;
  clips = clips.map((c, i) => {
    if (i > 0) {
      const prev = clips[i - 1];
      const gapBefore = c.start - (prev.start + clipDuration(prev));
      if (gapBefore > 0.05) t += gapBefore;
    }
    const nc = Math.abs(c.start - t) > 1e-6 ? { ...c, start: t } : c;
    t += clipDuration(c);
    return nc;
  });
  d = withMainClips(d, clips);

  // 5. subtitle look + cues split to its words per line
  if (o.subtitles && f.subtitles.found) {
    const before = subtitleStyle(d);
    const next: SubtitleStyle = subtitleStyleFrom(f.subtitles, before, { w: f.source.width, h: f.source.height }, ctx.out);
    d = setSubtitleStyle(d, next);
    const tw = words.length ? mapWordsToTimeline(words, mainClips(d)) : null;
    const cues = items(d, 'subtitle');
    if (cues.length) {
      const split = resplitCues(cues, next, tw);
      d = setCues(d, split);
      report.push(`Phụ đề: cỡ ${Math.round(next.size * 1000) / 10}% chiều cao, ${next.box ? `nền ${next.boxColor}` : next.outline ? 'có viền' : 'không viền'}, chữ ${next.color}${next.wordsPerLine ? `, ~${next.wordsPerLine} chữ/dòng` : ''}; chia lại ${cues.length} → ${split.length} dòng.`);
    } else if (tw && tw.length) {
      const made = wordsToCues(tw, segmentOptionsFor(next));
      d = setCues(d, made);
      report.push(`Phụ đề: tạo ${made.length} dòng theo kiểu của video mẫu.`);
    } else report.push('Phụ đề: đã đổi kiểu (dự án chưa có phụ đề).');
  }

  // 6. B-roll pictures from the library
  if (o.broll && f.broll.applicable && f.broll.count && ctx.images.length) {
    const dur = timelineDuration(d);
    const interval = Math.max(4, f.broll.interval ?? dur / Math.max(1, f.broll.count));
    const len = Math.min(4, Math.max(1.2, f.broll.avgLength || 2));
    let k = 0;
    for (let s = Math.max(3, interval / 2); s + len <= dur - 0.5; s += interval) {
      const a = ctx.images[k % ctx.images.length];
      // cover the whole frame (height follows the picture's aspect)
      const aspect = a.width && a.height ? a.height / a.width : 9 / 16;
      const w = Math.min(3, Math.max(1, ctx.out.h / ctx.out.w / aspect));
      d = addImageClip(d, makeImageClip(a, s, len, { id: uid('sb'), w, x: 0.5, y: 0.5, row: 0 }));
      k++;
    }
    report.push(k ? `B-roll: chèn ${k} ảnh toàn khung (${len.toFixed(1).replace('.', ',')} giây, mỗi ~${Math.round(interval)} giây).` : 'B-roll: video ngắn quá, chưa chèn ảnh.');
  }

  // 7. music bed
  if (o.music && f.music.present && ctx.audios.length) {
    const a = ctx.audios.find((x) => (x.duration ?? 0) > 1) ?? ctx.audios[0];
    const dur = timelineDuration(d);
    const vol = Math.min(0.6, Math.max(0.05, f.music.relative ?? 0.2));
    const end = Math.min(a.duration ?? dur, dur);
    if (end > 1) {
      d = addAudioClip(d, makeAudioClip(a, 0, { id: uid('sm'), sourceEnd: end, volume: Math.round(vol * 100) / 100, fadeIn: 1, fadeOut: Math.min(2, end / 4), duck: true }));
      report.push(`Nhạc nền: "${a.name}" ở ${Math.round(vol * 100)}% âm lượng, mờ dần ở đầu và cuối.`);
    }
  }
  return { doc: d, report };
}

// ---------------- 2.4 E (việc 0): learnt style applied after the AI buttons ----------------
// "AI học phong cách" now lives in the tabs AI short video / AI edit Video.
// The parts ticked there are applied by themselves right after "Tối ưu video
// có thoại bằng AI" and "Chuyển Short bằng AI" (same undo step). The pacing is
// left out on purpose: every talk is different, so cutting at the shot length
// of the reference would stop the speaker in the middle of a sentence.

export const STYLE_AUTO_KEYS: Array<keyof StyleAutoOptions> = ['zoom', 'transitions', 'shake', 'subtitles', 'broll', 'music'];

export const STYLE_AUTO_LABEL: Record<keyof StyleAutoOptions, string> = {
  zoom: 'Zoom vào / ra',
  transitions: 'Chuyển cảnh',
  shake: 'Rung nhẹ',
  subtitles: 'Kiểu phụ đề',
  broll: 'B-roll (ảnh thư viện)',
  music: 'Nhạc nền (thư viện)',
};

/** Ticked by default: every part the reference uses and the project can take. */
export function defaultAutoOptions(f: StyleFormula, ctx: Pick<StyleApplyContext, 'images' | 'audios'>): StyleAutoOptions {
  const a = styleAvailability(f, ctx);
  return { zoom: a.zoom.ok, transitions: a.transitions.ok, shake: a.shake.ok, subtitles: a.subtitles.ok, broll: a.broll.ok, music: a.music.ok };
}

export function makeLearnedStyle(f: StyleFormula, ctx: Pick<StyleApplyContext, 'images' | 'audios'>): LearnedStyle {
  return { formula: f, auto: defaultAutoOptions(f, ctx) };
}

/** Options of applyStyle for the ticked parts that can be applied now (never the pacing). */
export function autoApplyOptions(ls: LearnedStyle, ctx: Pick<StyleApplyContext, 'images' | 'audios'>): StyleApplyOptions {
  const a = styleAvailability(ls.formula, ctx);
  const o: StyleApplyOptions = { pacing: false, zoom: false, transitions: false, shake: false, subtitles: false, broll: false, music: false };
  for (const k of STYLE_AUTO_KEYS) o[k] = !!ls.auto[k] && a[k].ok;
  return o;
}

/** Output frame size of an aspect (only the ratio matters to applyStyle). */
export function styleOutSize(a: { w: number; h: number }): { w: number; h: number } {
  const r = a.w / Math.max(0.01, a.h);
  return r >= 1 ? { w: 1920, h: Math.round(1920 / r) } : { w: Math.round(1920 * r), h: 1920 };
}

/**
 * The project's learnt style, ticked parts only, applied to the doc (pure).
 * `applied` is false when there is no style or nothing ticked / applicable.
 */
export function applyLearnedStyle(doc: ProjectDoc, words: TranscriptWord[] | null): { doc: ProjectDoc; report: string[]; applied: boolean } {
  const ls = doc.learnedStyle;
  if (!ls) return { doc, report: [], applied: false };
  const ctx = { images: doc.assets.filter((a) => a.kind === 'image'), audios: doc.assets.filter((a) => a.kind === 'audio') };
  const o = autoApplyOptions(ls, ctx);
  if (!Object.values(o).some(Boolean)) return { doc, report: [], applied: false };
  const r = applyStyle(doc, ls.formula, o, { words, out: styleOutSize(doc.aspect), ...ctx });
  return { ...r, applied: true };
}

/** A learnt style read back from a project file (null when not usable). */
export function parseLearnedStyle(raw: unknown): LearnedStyle | null {
  const r = raw as { formula?: Partial<StyleFormula>; auto?: Partial<Record<keyof StyleAutoOptions, unknown>> } | null;
  const f = r?.formula;
  if (!f || f.kind !== 'style-formula' || !f.pacing || !f.motion || !f.subtitles || !f.broll || !f.music || !f.source) return null;
  const auto = {} as StyleAutoOptions;
  for (const k of STYLE_AUTO_KEYS) auto[k] = r?.auto?.[k] === true;
  return { formula: f as StyleFormula, auto };
}
