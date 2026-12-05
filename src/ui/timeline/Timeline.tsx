// Timeline: ruler + lanes (video, crop keyframes, original audio, added audio,
// 2.4: "Video phủ" overlays, images, 2.4 B: "Đồ họa" graphics, 2.4 D: "Tiếng hiệu ứng", subtitles). Multi-selection: click, Ctrl/Cmd+click (toggle),
// Shift+click (range), drag on empty space (marquee), Ctrl+A.
// 2.4 E: laid out like CapCut — the free lanes stack upwards (subtitles on
// top) and Video / Khung / Âm thanh gốc stay pinned at the bottom of the
// panel while the lanes above scroll; every lane has a lock.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Copy, Magnet, Scissors, Trash, ZoomIn, ZoomOut, Maximize2, Volume2, VolumeX, Film, Crop, Music, Image as ImageIcon, Captions, Plus, EyeOff, Crosshair, Group, Ungroup, Layers, Sparkles, AudioLines, Link2, Lock, LockOpen } from 'lucide-react';
import { clickSelect, select, selectionMap, selectItem, useEditor, type SelKind } from '../../state/store';
import { usePlayback } from '../../state/playback';
import { engine } from '../../media/player';
import { useAssets } from '../../media/assets';
import { clipDuration, clipEdges, clipEnd, isImageClip, isMagnetic, mainClips, snapTime, timelineDuration, trimClip, updateClips } from '../../core/timeline';
import { TRANSITION_LABEL } from '../../core/fx';
import { moveSelectionInTime, reorderSelection, type SelMap } from '../../core/groups';
import { addCue, itemEnd, items, MAX_GRAPHIC_ROWS, MAX_IMAGE_ROWS, MAX_SFX_ROWS, moveItems, moveOverlays, moveRowItems, rowTrimBounds, trimAudioClip, updateItems, usedImageRows, withOverlayRows, type FreeItem, type FreeKind } from '../../core/tracks';
import { graphicLabel } from '../../graphics/model';
import { addGraphicAt, GRAPHIC_DND_TYPE } from '../../state/graphicActions';
import { MAX_OVERLAY_ROWS, overlayTrimBounds, trimOverlay, usedOverlayRows } from '../../core/overlay';
import { removeManualKeyframe } from '../../core/cropOps';
import type { AudioClip, Clip, GraphicClip, ImageClip, OverlayClip, ProjectDoc, SfxClip, SfxSound, SubtitleCue } from '../../core/types';
import { soundLabel, trimSfx } from '../../core/sfx';
import { addSfxAt, SFX_DND_TYPE, useSounds } from '../../state/soundActions';
import { hideTip, showTip } from '../tooltip';
import { deleteSelected, duplicateSelected, groupSelected, splitAtPlayhead, toggleLaneLock, toggleMagnet, ungroupSelected } from '../editActions';
import { isLaneLocked, LANE_LOCK_LABEL, lockedKinds } from '../../core/locks';
import { toast } from '../../state/store';
import { ClipThumbs, ClipWave, DuckLine, MusicWave, SfxWave } from './ClipMedia';
import { useDuck } from '../../state/audioActions';
import { duckSettings, isDucked } from '../../core/duck';
import { dropAssetOnTimeline, ASSET_DND_TYPE } from '../../state/assetActions';

const RULER_H = 26;
const SNAP_PX = 8;
const MIN_PPS = 0.02;
const MAX_PPS = 400;
const GAP = 4;

/** Height of one row (layer) of the image lane. */
const IMG_ROW_H = 26;
/** Height of one row of the "Video phủ" lane. */
const OV_ROW_H = 30;
/** Height of one row of the "Tiếng hiệu ứng" lane. */
const SFX_ROW_H = 22;
/** Height of one row of the "Đồ họa" lane. */
const GR_ROW_H = 26;

type LaneKind = 'video' | 'kf' | 'audio' | 'music' | 'sfx' | 'overlay' | 'image' | 'graphic' | 'subtitle';
/** Lanes made of rows (layers): the highest row is drawn on top and shown at the top of the lane. */
type RowLane = 'image' | 'overlay' | 'graphic' | 'sfx';
const isRowLane = (k: LaneKind | FreeKind | null): k is RowLane => k === 'image' || k === 'overlay' || k === 'graphic' || k === 'sfx';
interface LaneDef {
  kind: LaneKind;
  h: number;
  label: string;
  /** Video / Khung / Âm thanh gốc: pinned at the bottom of the panel. */
  pinned: boolean;
}
interface Layout {
  lanes: LaneDef[];
  tops: Record<LaneKind, number>;
  totalH: number;
  /** Top of the pinned block (first pinned lane) and its height (lanes + bottom space). */
  pinTop: number;
  pinH: number;
  /** Rows shown in the image lane (rows in use + one empty row to drag into). */
  imageRows: number;
  /** Same for the "Video phủ" lane. */
  overlayRows: number;
  /** Same for the "Đồ họa" lane. */
  graphicRows: number;
  /** Same for the "Tiếng hiệu ứng" lane. */
  sfxRows: number;
}

/** Lanes above the pinned block, top to bottom (CapCut: text on top, the main track at the bottom). */
const UPPER_LANES: LaneKind[] = ['subtitle', 'graphic', 'image', 'overlay', 'sfx', 'music'];
const PINNED_LANES: LaneKind[] = ['video', 'kf', 'audio'];
const BOTTOM_PAD = 6;
const LANE_LABEL: Record<LaneKind, string> = {
  video: 'Video',
  kf: 'Khung',
  audio: 'Âm thanh gốc',
  music: 'Âm thanh thêm',
  sfx: 'Tiếng hiệu ứng',
  overlay: 'Video phủ',
  image: 'Ảnh',
  graphic: 'Đồ họa',
  subtitle: 'Phụ đề',
};

/**
 * Lane positions in content coordinates. When the lanes are shorter than the
 * panel, the empty space goes on top (lanes sit on the pinned block); when
 * they are taller, the pinned block follows the bottom edge of the view
 * (`scrollTop + viewH`) and covers the lanes scrolling behind it.
 */
function buildLayout(imageRows: number, overlayRows: number, graphicRows: number, sfxRows: number, viewH = 0, scrollTop = 0): Layout {
  const hOf: Record<LaneKind, number> = {
    video: 56,
    kf: 16,
    audio: 36,
    music: 36,
    sfx: sfxRows > 1 ? sfxRows * SFX_ROW_H : 26,
    overlay: overlayRows > 1 ? overlayRows * OV_ROW_H : 34,
    image: imageRows > 1 ? imageRows * IMG_ROW_H : 30,
    graphic: graphicRows > 1 ? graphicRows * GR_ROW_H : 30,
    subtitle: 30,
  };
  const lanes: LaneDef[] = [...UPPER_LANES, ...PINNED_LANES].map((kind) => ({ kind, h: hOf[kind], label: LANE_LABEL[kind], pinned: PINNED_LANES.includes(kind) }));
  const upperH = UPPER_LANES.reduce((a, k) => a + hOf[k] + GAP, 0);
  const pinLanesH = PINNED_LANES.reduce((a, k) => a + hOf[k] + GAP, 0);
  const naturalH = RULER_H + GAP + upperH + pinLanesH + BOTTOM_PAD;
  const extra = Math.max(0, viewH - naturalH);
  const totalH = naturalH + extra;
  const pinH = pinLanesH + BOTTOM_PAD;
  const natural = totalH - pinH;
  const pinTop = viewH > 0 ? Math.min(natural, Math.max(scrollTop + viewH - pinH, scrollTop + RULER_H + GAP)) : natural;
  const tops = {} as Record<LaneKind, number>;
  let y = RULER_H + GAP + extra;
  for (const k of UPPER_LANES) {
    tops[k] = y;
    y += hOf[k] + GAP;
  }
  y = pinTop;
  for (const k of PINNED_LANES) {
    tops[k] = y;
    y += hOf[k] + GAP;
  }
  return { lanes, tops, totalH, pinTop, pinH, imageRows, overlayRows, graphicRows, sfxRows };
}

function laneH(layout: Layout, kind: LaneKind): number {
  return layout.lanes.find((l) => l.kind === kind)!.h;
}

function laneAt(layout: Layout, y: number): LaneKind | null {
  // the pinned block lies over the lanes scrolling behind it: test it first
  if (y >= layout.pinTop - GAP / 2) {
    for (const l of layout.lanes) if (l.pinned && y >= layout.tops[l.kind] - GAP / 2 && y < layout.tops[l.kind] + l.h + GAP / 2) return l.kind;
    return null;
  }
  for (const l of layout.lanes) if (!l.pinned && y >= layout.tops[l.kind] - GAP / 2 && y < layout.tops[l.kind] + l.h + GAP / 2) return l.kind;
  return null;
}

function rowsOf(layout: Layout, kind: RowLane): number {
  return kind === 'image' ? layout.imageRows : kind === 'graphic' ? layout.graphicRows : kind === 'sfx' ? layout.sfxRows : layout.overlayRows;
}

/** Row under a y position inside a row lane (top of the lane = highest row). */
function rowAt(layout: Layout, kind: RowLane, y: number): number {
  const rows = rowsOf(layout, kind);
  const rowH = laneH(layout, kind) / rows;
  const k = Math.floor((y - layout.tops[kind]) / rowH);
  return Math.min(rows - 1, Math.max(0, rows - 1 - k));
}

export function Timeline() {
  const scrollRef = useRef<HTMLDivElement>(null);
  const headersRef = useRef<HTMLDivElement>(null);
  const pps = useEditor((s) => s.pxPerSec);
  const doc = useEditor((s) => s.doc);
  const selection = useEditor((s) => s.selection);
  const hasSource = useEditor((s) => !!s.doc.source);
  const [view, setView] = useState({ left: 0, width: 800, top: 0, height: 0 });
  const [snapOn, setSnapOn] = useState(true);
  const [snapLine, setSnapLine] = useState<number | null>(null);
  const [marquee, setMarquee] = useState<{ x0: number; x1: number; y0: number; y1: number } | null>(null);
  const [dropHint, setDropHint] = useState<{ lane: LaneKind; t: number; row: number; locked?: boolean } | null>(null);
  // Rows are counted on the document at the start of a drag so the lane does
  // not grow under the pointer; one empty row stays on top to drag into.
  const rowDoc = useEditor((s) => s.gestureBase ?? s.doc);
  const rowImages = items(rowDoc, 'image');
  const imageRows = rowImages.length ? Math.min(MAX_IMAGE_ROWS, usedImageRows(rowImages) + 1) : 1;
  const rowOverlays = items(rowDoc, 'overlay');
  const overlayRows = rowOverlays.length ? Math.min(MAX_OVERLAY_ROWS, usedOverlayRows(rowOverlays) + 1) : 1;
  const rowGraphics = items(rowDoc, 'graphic');
  const graphicRows = rowGraphics.length ? Math.min(MAX_GRAPHIC_ROWS, usedImageRows(rowGraphics) + 1) : 1;
  const rowSfx = items(rowDoc, 'sfx');
  const sfxRows = rowSfx.length ? Math.min(MAX_SFX_ROWS, usedImageRows(rowSfx) + 1) : 1;
  const layout = buildLayout(imageRows, overlayRows, graphicRows, sfxRows, view.height, view.top);
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const duration = timelineDuration(doc);
  const freeEnd = Math.max(0, ...(['music', 'sfx', 'overlay', 'image', 'graphic', 'subtitle'] as FreeKind[]).flatMap((k) => (items(doc, k) as FreeItem[]).map(itemEnd)));
  const contentW = Math.max(view.width, Math.max(duration, freeEnd) * pps + 240);

  // 2.4 E: like CapCut the lanes are anchored at the bottom — the lanes next
  // to the pinned Video lane stay in view; scroll up for the subtitles. The
  // anchor holds until the user scrolls away from the bottom.
  const anchoredRef = useRef(true);
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el || !anchoredRef.current) return;
    const bottom = el.scrollHeight - el.clientHeight;
    if (bottom > 0 && Math.abs(el.scrollTop - bottom) > 1) el.scrollTop = bottom;
  }, [layout.totalH, view.height]);

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const update = () => {
      anchoredRef.current = el.scrollTop + el.clientHeight >= el.scrollHeight - 2;
      setView({ left: el.scrollLeft, width: el.clientWidth, top: el.scrollTop, height: el.clientHeight });
      // lane names follow the lanes when the timeline scrolls vertically (many image rows)
      if (headersRef.current) headersRef.current.scrollTop = el.scrollTop;
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    el.addEventListener('scroll', update, { passive: true });
    return () => {
      ro.disconnect();
      el.removeEventListener('scroll', update);
    };
  }, []);

  const fitToView = useCallback(() => {
    const el = scrollRef.current;
    const d = timelineDuration(useEditor.getState().doc);
    if (!el || d <= 0) return;
    useEditor.setState({ pxPerSec: Math.min(MAX_PPS, Math.max(MIN_PPS, (el.clientWidth - 60) / d)) });
    el.scrollLeft = 0;
  }, []);

  // 2.4 B: a graphic just added (library, "+" of the lane) is brought into view:
  // the "Đồ họa" lane sits low in the timeline
  useEffect(() => {
    const onAdd = () =>
      requestAnimationFrame(() => scrollRef.current?.querySelector('.free-item.graphic.selected')?.scrollIntoView({ block: 'center', inline: 'nearest' }));
    window.addEventListener('pcgx:edit-graphic', onAdd);
    return () => window.removeEventListener('pcgx:edit-graphic', onAdd);
  }, []);

  const srcKey = doc.source?.hash1mb;
  useEffect(() => {
    if (srcKey) fitToView();
  }, [srcKey, fitToView]);

  const zoomAt = useCallback((factor: number, anchorX?: number) => {
    const el = scrollRef.current;
    if (!el) return;
    const old = useEditor.getState().pxPerSec;
    const next = Math.min(MAX_PPS, Math.max(MIN_PPS, old * factor));
    const ax = anchorX ?? el.clientWidth / 2;
    const tAtAnchor = (el.scrollLeft + ax) / old;
    useEditor.setState({ pxPerSec: next });
    requestAnimationFrame(() => {
      el.scrollLeft = Math.max(0, tAtAnchor * next - ax);
    });
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const rect = el.getBoundingClientRect();
        zoomAt(e.deltaY < 0 ? 1.2 : 1 / 1.2, e.clientX - rect.left);
      } else if (!e.shiftKey && Math.abs(e.deltaY) > Math.abs(e.deltaX) && el.scrollHeight <= el.clientHeight + 2) {
        e.preventDefault();
        el.scrollLeft += e.deltaY;
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomAt]);

  useEffect(
    () =>
      usePlayback.subscribe((s, prev) => {
        if (!s.playing || s.time === prev.time) return;
        const el = scrollRef.current;
        if (!el) return;
        const x = s.time * useEditor.getState().pxPerSec;
        if (x > el.scrollLeft + el.clientWidth - 40 || x < el.scrollLeft) el.scrollLeft = Math.max(0, x - 80);
      }),
    [],
  );

  const contentXY = (clientX: number, clientY: number) => {
    const el = scrollRef.current!;
    const r = el.getBoundingClientRect();
    return { x: clientX - r.left + el.scrollLeft, y: clientY - r.top + el.scrollTop };
  };
  const timeFromClientX = (clientX: number) => Math.max(0, contentXY(clientX, 0).x / useEditor.getState().pxPerSec);

  /** Snap candidates in timeline time (playhead, clip edges, free item edges). */
  const snapCandidates = (exclude: Set<string>): number[] => {
    const d = useEditor.getState().doc;
    const out = [usePlayback.getState().time, ...clipEdges(d)];
    for (const k of ['music', 'sfx', 'overlay', 'image', 'graphic', 'subtitle'] as FreeKind[]) {
      for (const it of items(d, k) as FreeItem[]) if (!exclude.has(it.id)) out.push(it.start, itemEnd(it));
    }
    return out;
  };

  const scrub = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const target = e.currentTarget as HTMLElement;
    target.setPointerCapture(e.pointerId);
    const wasPlaying = usePlayback.getState().playing;
    engine.pause();
    const go = (clientX: number) => {
      let t = timeFromClientX(clientX);
      const st = useEditor.getState();
      if (snapOn) {
        const s = snapTime(t, clipEdges(st.doc), SNAP_PX / st.pxPerSec);
        t = s.t;
        setSnapLine(s.snapped ? t : null);
      }
      engine.seek(t);
    };
    go(e.clientX);
    const onMove = (ev: PointerEvent) => go(ev.clientX);
    const onUp = () => {
      setSnapLine(null);
      target.removeEventListener('pointermove', onMove);
      target.removeEventListener('pointerup', onUp);
      if (wasPlaying) engine.play();
    };
    target.addEventListener('pointermove', onMove);
    target.addEventListener('pointerup', onUp);
  };

  // Empty-space pointer: click = deselect + seek; drag = marquee selection in the lane under the start point.
  const onBackgroundDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || e.target !== e.currentTarget) return;
    const target = e.currentTarget as HTMLElement;
    target.setPointerCapture(e.pointerId);
    const p0 = contentXY(e.clientX, e.clientY);
    const lane = laneAt(layoutRef.current, p0.y);
    const additive = e.ctrlKey || e.metaKey || e.shiftKey;
    const before = useEditor.getState().selection;
    let dragging = false;
    const onMove = (ev: PointerEvent) => {
      const p = contentXY(ev.clientX, ev.clientY);
      if (!dragging && Math.abs(p.x - p0.x) < 5) return;
      dragging = true;
      setMarquee({ x0: Math.min(p0.x, p.x), x1: Math.max(p0.x, p.x), y0: Math.min(p0.y, p.y), y1: Math.max(p0.y, p.y) });
      const kind = laneToSel(lane);
      if (!kind) return;
      const pps2 = useEditor.getState().pxPerSec;
      const a = Math.min(p0.x, p.x) / pps2;
      const b = Math.max(p0.x, p.x) / pps2;
      let rowOk: ((row: number) => boolean) | undefined;
      if (isRowLane(kind)) {
        const lo = rowAt(layoutRef.current, kind, Math.max(p0.y, p.y));
        const hi = rowAt(layoutRef.current, kind, Math.min(p0.y, p.y));
        rowOk = (r) => r >= lo && r <= hi;
      }
      const hits = idsInRange(useEditor.getState().doc, kind, a, b, rowOk);
      const base = additive && before?.kind === kind ? before.ids : [];
      select(kind, [...base, ...hits]);
    };
    const onUp = (ev: PointerEvent) => {
      target.removeEventListener('pointermove', onMove);
      target.removeEventListener('pointerup', onUp);
      setMarquee(null);
      if (!dragging) {
        if (!additive) useEditor.setState({ selection: null });
        engine.pause();
        engine.seek(timeFromClientX(ev.clientX));
      }
    };
    target.addEventListener('pointermove', onMove);
    target.addEventListener('pointerup', onUp);
  };

  // ---- drag & drop from the media library ----
  const onDragOver = (e: React.DragEvent) => {
    const tpl = e.dataTransfer.types.includes(GRAPHIC_DND_TYPE);
    const fx = e.dataTransfer.types.includes(SFX_DND_TYPE);
    if (!e.dataTransfer.types.includes(ASSET_DND_TYPE) && !tpl && !fx) return;
    e.preventDefault();
    const p = contentXY(e.clientX, e.clientY);
    const lane = laneAt(layoutRef.current, p.y);
    // 2.4 E: nothing can be dropped on a locked lane
    const target: LaneKind | null = fx ? 'sfx' : tpl ? 'graphic' : lane;
    const tk = target ? laneToSel(target) : null;
    if (target && tk && isLaneLocked(useEditor.getState().doc, tk)) {
      e.dataTransfer.dropEffect = 'none';
      setDropHint({ lane: target, t: p.x / useEditor.getState().pxPerSec, row: 0, locked: true });
      return;
    }
    // 2.4 D: sound effects always go to the "Tiếng hiệu ứng" lane
    if (fx) {
      setDropHint({ lane: 'sfx', t: p.x / useEditor.getState().pxPerSec, row: lane === 'sfx' ? rowAt(layoutRef.current, 'sfx', p.y) : 0 });
      return;
    }
    // graphics templates always go to the "Đồ họa" lane
    if (tpl && lane !== 'graphic') {
      setDropHint({ lane: 'graphic', t: p.x / useEditor.getState().pxPerSec, row: 0 });
      return;
    }
    setDropHint(lane ? { lane, t: p.x / useEditor.getState().pxPerSec, row: isRowLane(lane) ? rowAt(layoutRef.current, lane, p.y) : 0 } : null);
  };
  const onDrop = (e: React.DragEvent) => {
    {
      const p = contentXY(e.clientX, e.clientY);
      const lane = laneAt(layoutRef.current, p.y);
      const target: LaneKind | null = e.dataTransfer.types.includes(SFX_DND_TYPE) ? 'sfx' : e.dataTransfer.types.includes(GRAPHIC_DND_TYPE) ? 'graphic' : lane;
      const tk = target ? laneToSel(target) : null;
      if (tk && isLaneLocked(useEditor.getState().doc, tk)) {
        e.preventDefault();
        setDropHint(null);
        lockedHint(tk);
        return;
      }
    }
    const fxRaw = e.dataTransfer.getData(SFX_DND_TYPE);
    if (fxRaw) {
      e.preventDefault();
      setDropHint(null);
      const p = contentXY(e.clientX, e.clientY);
      const lane = laneAt(layoutRef.current, p.y);
      addSfxAt(JSON.parse(fxRaw) as SfxSound, p.x / useEditor.getState().pxPerSec, lane === 'sfx' ? rowAt(layoutRef.current, 'sfx', p.y) : 0);
      return;
    }
    const tplRaw = e.dataTransfer.getData(GRAPHIC_DND_TYPE);
    if (tplRaw) {
      e.preventDefault();
      setDropHint(null);
      const p = contentXY(e.clientX, e.clientY);
      const lane = laneAt(layoutRef.current, p.y);
      const { templateId, presetId } = JSON.parse(tplRaw) as { templateId: string; presetId?: string };
      addGraphicAt(templateId, presetId, p.x / useEditor.getState().pxPerSec, lane === 'graphic' ? rowAt(layoutRef.current, 'graphic', p.y) : undefined);
      return;
    }
    const raw = e.dataTransfer.getData(ASSET_DND_TYPE);
    setDropHint(null);
    if (!raw) return;
    e.preventDefault();
    const p = contentXY(e.clientX, e.clientY);
    const lane = laneAt(layoutRef.current, p.y);
    dropAssetOnTimeline(JSON.parse(raw).id, lane, p.x / useEditor.getState().pxPerSec, isRowLane(lane) ? rowAt(layoutRef.current, lane, p.y) : undefined);
  };

  const audioTrack = doc.tracks.find((t) => t.kind === 'audio');
  const musicTrack = doc.tracks.find((t) => t.kind === 'music');
  const imageTrack = doc.tracks.find((t) => t.kind === 'image');
  const overlayTrack = doc.tracks.find((t) => t.kind === 'overlay');
  const subTrack = doc.tracks.find((t) => t.kind === 'subtitle');
  const graphicTrack = doc.tracks.find((t) => t.kind === 'graphic');
  const sfxTrack = doc.tracks.find((t) => t.kind === 'sfx');
  const toggleTrack = (kind: 'audio' | 'music' | 'sfx' | 'overlay' | 'image' | 'graphic' | 'subtitle', prop: 'muted' | 'hidden', label: string) =>
    useEditor.getState().commit(label, (d) => ({ ...d, tracks: d.tracks.map((t) => (t.kind === kind ? { ...t, [prop]: !(t as unknown as Record<string, unknown>)[prop] } : t)) }));
  const locks = lockedKinds(doc);
  const selMapNow = selectionMap(selection);
  const selLanes = Object.keys(selMapNow).length;
  const selCount = Object.values(selMapNow).reduce((n, ids) => n + (ids?.length ?? 0), 0);
  const magnetOn = isMagnetic(doc);

  return (
    <section className="timeline" data-testid="timeline">
      <div className="timeline-toolbar">
        <button className="btn ghost" onClick={splitAtPlayhead} disabled={!hasSource} title="Tách tại kim phát (S)" data-testid="split">
          <Scissors size={15} /> Tách
        </button>
        <button className="btn ghost" onClick={deleteSelected} disabled={!hasSource} title="Xóa các đoạn đang chọn (Delete)" data-testid="delete">
          <Trash size={15} /> Xóa
        </button>
        <button className="btn ghost" onClick={duplicateSelected} disabled={!hasSource} title="Nhân bản các đoạn đang chọn (Ctrl+D)">
          <Copy size={15} /> Nhân bản
        </button>
        <button className="btn ghost" onClick={groupSelected} disabled={selCount < 2} title="Nhóm các mục đang chọn trên mọi làn (Ctrl+G)" data-testid="group">
          <Group size={15} /> Nhóm
        </button>
        <button className="btn ghost" onClick={ungroupSelected} disabled={!selCount} title="Bỏ nhóm (Ctrl+Shift+G)" data-testid="ungroup">
          <Ungroup size={15} /> Bỏ nhóm
        </button>
        <button
          className={`btn ghost ${magnetOn ? 'on' : 'muted'}`}
          onClick={toggleMagnet}
          title={magnetOn ? 'Hút dính đang BẬT: các đoạn video dồn liền nhau. Bấm để tắt (kéo tự do, để khoảng trống).' : 'Hút dính đang TẮT: kéo đoạn video tự do, có thể để khoảng trống. Bấm để dồn liền các đoạn lại.'}
          data-testid="magnet"
          aria-pressed={magnetOn}
        >
          <Magnet size={15} color={magnetOn ? 'var(--accent)' : undefined} /> Hút dính
        </button>
        <button className={`btn ghost ${snapOn ? '' : 'muted'}`} onClick={() => setSnapOn(!snapOn)} title="Bắt điểm: khi kéo, mép đoạn tự dính vào mép đoạn khác và kim phát" data-testid="snap" aria-pressed={snapOn}>
          <Crosshair size={15} color={snapOn ? 'var(--accent)' : undefined} /> Bắt điểm
        </button>
        {selCount > 0 && (
          <span className="sel-badge" data-testid="sel-count">
            Đã chọn {selCount}{' '}
            {selLanes > 1 ? 'mục (nhiều làn)' : selection!.kind === 'video' ? 'đoạn' : selection!.kind === 'subtitle' ? 'phụ đề' : selection!.kind === 'image' ? 'ảnh' : selection!.kind === 'overlay' ? 'video phủ' : selection!.kind === 'graphic' ? 'đồ họa' : selection!.kind === 'sfx' ? 'tiếng hiệu ứng' : 'đoạn âm thanh'}
          </span>
        )}
        <div className="grow" />
        <span className="muted small hide-narrow">Ctrl/Shift+click hoặc kéo vùng trống để chọn nhiều · Ctrl+G nhóm</span>
        <span className="muted small">
          {mainClips(doc).length} đoạn · {duration.toFixed(1).replace('.', ',')} giây
        </span>
        <button className="btn ghost icon" onClick={() => zoomAt(1 / 1.5)} title="Thu nhỏ (Ctrl + lăn chuột)">
          <ZoomOut size={15} />
        </button>
        <input
          type="range"
          min={Math.log(MIN_PPS)}
          max={Math.log(MAX_PPS)}
          step={0.01}
          value={Math.log(pps)}
          onChange={(e) => zoomAt(Math.exp(Number(e.target.value)) / pps)}
          style={{ width: 110 }}
          aria-label="Mức phóng timeline"
        />
        <button className="btn ghost icon" onClick={() => zoomAt(1.5)} title="Phóng to (Ctrl + lăn chuột)">
          <ZoomIn size={15} />
        </button>
        <button className="btn ghost icon" onClick={fitToView} title="Vừa khung nhìn">
          <Maximize2 size={15} />
        </button>
      </div>
      <div className="timeline-body">
        <div
          className="track-headers"
          ref={headersRef}
          onWheel={(e) => {
            if (scrollRef.current) scrollRef.current.scrollTop += e.deltaY;
          }}
          onScroll={(e) => {
            // a header brought into view (keyboard focus…) moves the lanes too
            const el = scrollRef.current;
            const top = (e.currentTarget as HTMLElement).scrollTop;
            if (el && Math.abs(el.scrollTop - top) > 0.5) el.scrollTop = top;
          }}
        >
          <div className="track-headers-inner" style={{ height: layout.totalH + 20 }}>
          <div className="th-ruler-cover" style={{ height: RULER_H }} />
          <div className="pinned-bg" style={{ top: layout.pinTop - GAP, height: layout.pinH + GAP }} />
          {layout.lanes.map((l) => {
            const lockKind = l.kind === 'kf' ? null : (l.kind as SelKind);
            const locked = lockKind ? locks.has(lockKind) : false;
            return (
            <div
              key={l.kind}
              className={`track-header ${l.pinned ? 'pinned' : ''} ${locked ? 'locked' : ''}`}
              style={{ position: 'absolute', left: 0, right: 0, top: layout.tops[l.kind], height: l.h }}
              data-lane={l.kind}
              title={
                l.kind === 'image'
                  ? 'Ảnh ở hàng trên nằm đè lên ảnh ở hàng dưới. Kéo ảnh lên/xuống để đổi lớp; ảnh trùng thời gian tự sang hàng khác.'
                  : l.kind === 'overlay'
                    ? 'Video phủ (quay màn hình, B-roll, ảnh có khung) nằm trên hình chính, dưới ảnh và phụ đề. Hàng trên đè hàng dưới; kéo lên/xuống để đổi lớp.'
                    : l.kind === 'graphic'
                      ? 'Đồ họa (chữ động…) nằm trên cùng, đè lên mọi làn khác. Hàng trên đè hàng dưới; kéo lên/xuống để đổi lớp. Xuất video có đồ họa cần bản Windows.'
                      : l.kind === 'sfx'
                        ? 'Tiếng hiệu ứng (whoosh, pop, ding…) tạo bằng thuật toán hoặc tiếng của bạn. Tiếng có biểu tượng mắt xích đi theo đồ họa của nó. Thêm ở tab Âm thanh bên trái.'
                        : undefined
              }
            >
              {lockKind && (
                <button
                  className={`btn ghost icon tiny lock-btn ${locked ? 'on' : ''}`}
                  onClick={() => toggleLaneLock(lockKind)}
                  title={locked ? `Làn ${LANE_LOCK_LABEL[lockKind]} đang khóa: không chọn, kéo, cắt hay thả vào được. Bấm để mở khóa.` : `Khóa làn ${LANE_LOCK_LABEL[lockKind]} để tránh thao tác nhầm`}
                  aria-label={locked ? `Mở khóa làn ${LANE_LOCK_LABEL[lockKind]}` : `Khóa làn ${LANE_LOCK_LABEL[lockKind]}`}
                  aria-pressed={locked}
                  data-testid={`lock-${lockKind}`}
                >
                  {locked ? <Lock size={12} /> : <LockOpen size={12} />}
                </button>
              )}
              {l.kind === 'video' && <Film size={13} />}
              {l.kind === 'kf' && <Crop size={12} />}
              {l.kind === 'audio' && (
                <button className="btn ghost icon tiny" onClick={() => toggleTrack('audio', 'muted', audioTrack?.muted ? 'Bật tiếng gốc' : 'Tắt tiếng gốc')} title={audioTrack?.muted ? 'Bật tiếng âm thanh gốc' : 'Tắt tiếng âm thanh gốc'} data-testid="mute-original">
                  {audioTrack?.muted ? <VolumeX size={13} /> : <Volume2 size={13} />}
                </button>
              )}
              {l.kind === 'music' && (
                <button className="btn ghost icon tiny" onClick={() => toggleTrack('music', 'muted', musicTrack?.muted ? 'Bật âm thanh thêm' : 'Tắt âm thanh thêm')} title="Bật/tắt tiếng âm thanh thêm">
                  {musicTrack?.muted ? <VolumeX size={13} /> : <Music size={13} />}
                </button>
              )}
              {l.kind === 'sfx' && (
                <button className="btn ghost icon tiny" onClick={() => toggleTrack('sfx', 'muted', sfxTrack?.muted ? 'Bật tiếng hiệu ứng' : 'Tắt tiếng hiệu ứng')} title="Bật/tắt tiếng hiệu ứng" data-testid="mute-sfx">
                  {sfxTrack?.muted ? <VolumeX size={13} /> : <AudioLines size={13} />}
                </button>
              )}
              {l.kind === 'overlay' && (
                <>
                  <button className="btn ghost icon tiny" onClick={() => toggleTrack('overlay', 'hidden', overlayTrack?.hidden ? 'Hiện video phủ' : 'Ẩn video phủ')} title="Ẩn/hiện video phủ" data-testid="hide-overlay">
                    {overlayTrack?.hidden ? <EyeOff size={13} /> : <Layers size={13} />}
                  </button>
                  <button className="btn ghost icon tiny" onClick={() => toggleTrack('overlay', 'muted', overlayTrack?.muted ? 'Bật tiếng video phủ' : 'Tắt tiếng video phủ')} title="Bật/tắt tiếng video phủ" data-testid="mute-overlay">
                    {overlayTrack?.muted ? <VolumeX size={13} /> : <Volume2 size={13} />}
                  </button>
                </>
              )}
              {l.kind === 'image' && (
                <button className="btn ghost icon tiny" onClick={() => toggleTrack('image', 'hidden', imageTrack?.hidden ? 'Hiện ảnh' : 'Ẩn ảnh')} title="Ẩn/hiện ảnh">
                  {imageTrack?.hidden ? <EyeOff size={13} /> : <ImageIcon size={13} />}
                </button>
              )}
              {l.kind === 'graphic' && (
                <button className="btn ghost icon tiny" onClick={() => toggleTrack('graphic', 'hidden', graphicTrack?.hidden ? 'Hiện đồ họa' : 'Ẩn đồ họa')} title="Ẩn/hiện đồ họa" data-testid="hide-graphic">
                  {graphicTrack?.hidden ? <EyeOff size={13} /> : <Sparkles size={13} />}
                </button>
              )}
              {l.kind === 'subtitle' && (
                <>
                  <button className="btn ghost icon tiny" onClick={() => toggleTrack('subtitle', 'hidden', subTrack?.hidden ? 'Hiện phụ đề' : 'Ẩn phụ đề')} title="Ẩn/hiện phụ đề">
                    {subTrack?.hidden ? <EyeOff size={13} /> : <Captions size={13} />}
                  </button>
                </>
              )}
              <span className="track-name">
                <span className="tn">{l.label}</span>
                {isRowLane(l.kind) && rowsOf(layout, l.kind) > 1 && <span className="row-count">{rowsOf(layout, l.kind) - 1} lớp</span>}
              </span>
              {l.kind === 'graphic' && (
                <button className="btn ghost icon tiny" onClick={() => addGraphicAt('chu', undefined, usePlayback.getState().time)} title="Thêm chữ (mẫu Chữ) tại kim phát" data-testid="add-graphic">
                  <Plus size={13} />
                </button>
              )}
              {l.kind === 'subtitle' && (
                <button className="btn ghost icon tiny" onClick={addCueAtPlayhead} title="Thêm phụ đề tại kim phát" data-testid="add-cue">
                  <Plus size={13} />
                </button>
              )}
            </div>
            );
          })}
          </div>
        </div>
        <div
          className="timeline-scroll"
          ref={scrollRef}
          style={{ scrollPaddingTop: RULER_H, scrollPaddingBottom: layout.pinH + GAP }}
          onDragOver={onDragOver}
          onDragLeave={() => setDropHint(null)}
          onDrop={onDrop}
        >
          <div className="timeline-content" style={{ width: contentW, height: layout.totalH }}>
            <Ruler view={view} pps={pps} contentW={contentW} onPointerDown={scrub} />
            <div className="lanes-bg" style={{ position: 'absolute', left: 0, right: 0, top: RULER_H, bottom: 0 }} onPointerDown={onBackgroundDown} data-testid="lanes-bg" />
            <div className="pinned-bg" style={{ top: layout.pinTop - GAP, height: layout.pinH + GAP }} onPointerDown={onBackgroundDown} data-testid="pinned-bg" />
            <VideoLane top={layout.tops.video} h={laneH(layout, 'video')} pps={pps} view={view} snapOn={snapOn} setSnapLine={setSnapLine} timeFromClientX={timeFromClientX} />
            <KeyframeLane top={layout.tops.kf} h={laneH(layout, 'kf')} pps={pps} />
            <AudioLane top={layout.tops.audio} h={laneH(layout, 'audio')} pps={pps} view={view} muted={!!audioTrack?.muted} snapOn={snapOn} setSnapLine={setSnapLine} />
            <FreeLane kind="music" top={layout.tops.music} h={laneH(layout, 'music')} pps={pps} view={view} snapOn={snapOn} setSnapLine={setSnapLine} snapCandidates={snapCandidates} dim={!!musicTrack?.muted} />
            <FreeLane kind="sfx" top={layout.tops.sfx} h={laneH(layout, 'sfx')} rows={layout.sfxRows} pps={pps} view={view} snapOn={snapOn} setSnapLine={setSnapLine} snapCandidates={snapCandidates} dim={!!sfxTrack?.muted} />
            <FreeLane kind="overlay" top={layout.tops.overlay} h={laneH(layout, 'overlay')} rows={layout.overlayRows} pps={pps} view={view} snapOn={snapOn} setSnapLine={setSnapLine} snapCandidates={snapCandidates} dim={!!overlayTrack?.hidden} />
            <FreeLane kind="image" top={layout.tops.image} h={laneH(layout, 'image')} rows={layout.imageRows} pps={pps} view={view} snapOn={snapOn} setSnapLine={setSnapLine} snapCandidates={snapCandidates} dim={!!imageTrack?.hidden} />
            <FreeLane kind="graphic" top={layout.tops.graphic} h={laneH(layout, 'graphic')} rows={layout.graphicRows} pps={pps} view={view} snapOn={snapOn} setSnapLine={setSnapLine} snapCandidates={snapCandidates} dim={!!graphicTrack?.hidden} />
            <FreeLane kind="subtitle" top={layout.tops.subtitle} h={laneH(layout, 'subtitle')} pps={pps} view={view} snapOn={snapOn} setSnapLine={setSnapLine} snapCandidates={snapCandidates} dim={!!subTrack?.hidden} />
            <Playhead pps={pps} />
            {snapLine !== null && <div className="snap-line" style={{ left: snapLine * pps }} />}
            {marquee && <div className="marquee" style={{ left: marquee.x0, top: marquee.y0, width: marquee.x1 - marquee.x0, height: marquee.y1 - marquee.y0 }} />}
            {dropHint && (dropHint.lane === 'audio' || dropHint.lane === 'music' || dropHint.lane === 'image' || dropHint.lane === 'video' || dropHint.lane === 'overlay' || dropHint.lane === 'graphic' || dropHint.lane === 'sfx') && (
              <div className={`drop-hint ${dropHint.locked ? 'locked' : ''}`} style={dropHintBox(layout, dropHint, pps)}>
                {dropHint.locked
                  ? `Làn ${LANE_LABEL[dropHint.lane]} đang khóa`
                  : dropHint.lane === 'sfx'
                  ? 'Thả để thêm tiếng hiệu ứng'
                  : dropHint.lane === 'audio'
                  ? 'Thả để thay âm thanh gốc'
                  : dropHint.lane === 'music'
                    ? 'Thả để thêm âm thanh'
                    : dropHint.lane === 'video'
                      ? 'Thả để chèn ảnh vào giữa video'
                      : dropHint.lane === 'overlay'
                        ? 'Thả để thêm video phủ'
                        : dropHint.lane === 'graphic'
                          ? 'Thả để thêm đồ họa'
                          : 'Thả để chèn ảnh (lớp phủ)'}
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

let lastLockHint = 0;
/** A click on a locked lane says why nothing happens (at most every 2 s). */
function lockedHint(kind: SelKind): void {
  const now = Date.now();
  if (now - lastLockHint < 2000) return;
  lastLockHint = now;
  toast('info', `Làn ${LANE_LOCK_LABEL[kind]} đang khóa. Bấm ổ khóa ở đầu làn để mở.`);
}

function laneToSel(l: LaneKind | null): SelKind | null {
  if (!l || l === 'kf') return null;
  return l;
}

function dropHintBox(layout: Layout, hint: { lane: LaneKind; t: number; row: number }, pps: number): React.CSSProperties {
  if (isRowLane(hint.lane)) {
    const rows = rowsOf(layout, hint.lane);
    const rowH = laneH(layout, hint.lane) / rows;
    return { left: hint.t * pps, top: layout.tops[hint.lane] + (rows - 1 - hint.row) * rowH, height: rowH };
  }
  return { left: hint.t * pps, top: layout.tops[hint.lane], height: laneH(layout, hint.lane) };
}

function idsInRange(d: ProjectDoc, kind: SelKind, a: number, b: number, rowOk?: (row: number) => boolean): string[] {
  if (kind === 'video' || kind === 'audio') {
    const out: string[] = [];
    for (const c of mainClips(d)) {
      if (kind === 'audio' && isImageClip(c)) continue;
      const s0 = c.start + (kind === 'audio' ? c.audioOffset ?? 0 : 0);
      const e = s0 + clipDuration(c);
      if (e > a && s0 < b) out.push(c.id);
    }
    return out;
  }
  return (items(d, kind) as FreeItem[])
    .filter((it) => itemEnd(it) > a && it.start < b && (!rowOk || rowOk((it as ImageClip | OverlayClip | GraphicClip).row ?? 0)))
    .map((it) => it.id);
}

function addCueAtPlayhead(): void {
  const t = usePlayback.getState().time;
  const st = useEditor.getState();
  const r = addCue(st.doc, t, t + 2, 'Phụ đề mới');
  st.commit('Thêm phụ đề', () => r.doc);
  select('subtitle', [r.id]);
  window.dispatchEvent(new CustomEvent('pcgx:edit-cue', { detail: r.id }));
}

function Ruler({ view, pps, contentW, onPointerDown }: { view: { left: number; width: number }; pps: number; contentW: number; onPointerDown: (e: React.PointerEvent) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(1, view.width);
    c.width = Math.round(w * dpr);
    c.height = Math.round(RULER_H * dpr);
    c.style.width = `${w}px`;
    c.style.height = `${RULER_H}px`;
    const ctx = c.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, RULER_H);
    const steps = [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600];
    const major = steps.find((s) => s * pps >= 70) ?? 3600;
    const minor = major / 5;
    const t0 = Math.floor(view.left / pps / minor) * minor;
    const t1 = (view.left + w) / pps;
    ctx.strokeStyle = '#4a4c57';
    ctx.fillStyle = '#9a9cab';
    ctx.font = '10px "Be Vietnam Pro", sans-serif';
    ctx.beginPath();
    for (let t = t0; t <= t1; t += minor) {
      const x = Math.round(t * pps - view.left) + 0.5;
      const isMajor = Math.abs(t / major - Math.round(t / major)) < 1e-6;
      ctx.moveTo(x, RULER_H);
      ctx.lineTo(x, isMajor ? RULER_H - 12 : RULER_H - 5);
      if (isMajor) ctx.fillText(labelFor(t, major), x + 3, 11);
    }
    ctx.stroke();
  }, [view, pps, contentW]);
  return (
    <div className="ruler" style={{ width: contentW }} onPointerDown={onPointerDown} data-testid="ruler">
      <canvas ref={ref} style={{ position: 'sticky', left: 0, display: 'block' }} />
    </div>
  );
}

function labelFor(t: number, step: number): string {
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  if (step < 1) return `${m}:${s.toFixed(1).padStart(4, '0')}`;
  return `${m}:${String(Math.round(s)).padStart(2, '0')}`;
}

function Playhead({ pps }: { pps: number }) {
  const time = usePlayback((s) => s.time);
  return <div className="playhead" style={{ left: time * pps }} data-testid="playhead" />;
}

interface LaneProps {
  top: number;
  h: number;
  pps: number;
}

function mods(e: React.PointerEvent | PointerEvent) {
  return { ctrl: e.ctrlKey || e.metaKey, shift: e.shiftKey };
}

function speedBadge(speed: number): string {
  return speed !== 1 ? ` · ${String(Math.round(speed * 100) / 100).replace('.', ',')}×` : '';
}

// ---------------- video lane ----------------

function VideoLane({
  top,
  h,
  pps,
  view,
  snapOn,
  setSnapLine,
  timeFromClientX,
}: LaneProps & {
  view: { left: number; width: number };
  snapOn: boolean;
  setSnapLine: (v: number | null) => void;
  timeFromClientX: (x: number) => number;
}) {
  const doc = useEditor((s) => s.doc);
  const selection = useEditor((s) => s.selection);
  const magnetic = isMagnetic(doc);
  const locked = isLaneLocked(doc, 'video');
  const selected = new Set(selectionMap(selection).video ?? []);
  const clips = mainClips(doc);
  const runtimes = useAssets((s) => s.map);
  const [drag, setDrag] = useState<{ ids: string[]; dx: number; dropIndex: number } | null>(null);
  const order = clips.map((c) => c.id);

  const onClipPointerDown = (e: React.PointerEvent, clip: Clip) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    if (locked) return lockedHint('video');
    const m = mods(e);
    clickSelect('video', clip.id, order, m);
    if (m.ctrl || m.shift) return;
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const x0 = e.clientX;
    let moved = false;
    const selMap0 = selectionMap(useEditor.getState().selection);
    const smap: SelMap = (selMap0.video ?? []).includes(clip.id) ? selMap0 : { video: [clip.id] };
    const group = smap.video!;
    const base = useEditor.getState().doc;
    const gset = new Set(group);
    const members = mainClips(base).filter((c) => gset.has(c.id));
    const gStart = Math.min(...members.map((c) => c.start));
    const gEnd = Math.max(...members.map(clipEnd));
    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - x0;
      if (!moved && Math.abs(dx) < 4) return;
      if (!moved && !magnetic) useEditor.getState().beginGesture();
      moved = true;
      if (magnetic) {
        // "Hút dính" on: drag = change the order
        const t = timeFromClientX(ev.clientX);
        let idx = 0;
        for (const c of clips) {
          if (gset.has(c.id)) continue;
          if (t > c.start + clipDuration(c) / 2) idx++;
        }
        setDrag({ ids: group, dx, dropIndex: idx });
        return;
      }
      // free track: drag = move in time (gaps allowed); clips in the way are pushed
      const pps2 = useEditor.getState().pxPerSec;
      let dt = dx / pps2;
      let snapped: number | null = null;
      if (snapOn) {
        const cands = [0, usePlayback.getState().time, ...mainClips(base).filter((c) => !gset.has(c.id)).flatMap((c) => [c.start, clipEnd(c)])];
        const thr = SNAP_PX / pps2;
        const a = snapTime(gStart + dt, cands, thr);
        const b = snapTime(gEnd + dt, cands, thr);
        if (a.snapped) {
          dt = a.t - gStart;
          snapped = a.t;
        } else if (b.snapped) {
          dt = b.t - gEnd;
          snapped = b.t;
        }
      }
      setSnapLine(snapped);
      useEditor.getState().liveUpdate(() => moveSelectionInTime(base, smap, dt));
    };
    const onUp = () => {
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      setSnapLine(null);
      if (magnetic) {
        setDrag((d) => {
          if (d && moved) useEditor.getState().commit(d.ids.length > 1 ? `Di chuyển ${d.ids.length} đoạn` : 'Đổi thứ tự đoạn', (doc2) => reorderSelection(doc2, smap, d.dropIndex));
          return null;
        });
      } else if (moved) {
        useEditor.getState().endGesture(group.length > 1 ? `Di chuyển ${group.length} mục` : 'Di chuyển đoạn');
      }
      if (!moved && !m.ctrl && !m.shift) selectItem('video', clip.id);
    };
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
  };

  const onTrimDown = (e: React.PointerEvent, clip: Clip, edge: 'start' | 'end') => {
    if (e.button !== 0) return;
    e.stopPropagation();
    if (locked) return lockedHint('video');
    engine.pause();
    select('video', [clip.id]);
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const x0 = e.clientX;
    const st = useEditor.getState();
    st.beginGesture();
    const orig = { s: clip.sourceStart, e: clip.sourceEnd };
    const clipStart = clip.start;
    const sp = clip.speed || 1;
    const edges = clipEdges(st.doc, clip.id);
    const onMove = (ev: PointerEvent) => {
      const dt = (ev.clientX - x0) / useEditor.getState().pxPerSec;
      const ph = usePlayback.getState().time;
      const thr = SNAP_PX / useEditor.getState().pxPerSec;
      let snapped: number | null = null;
      if (edge === 'start') {
        let edgeT = clipStart + dt;
        if (snapOn) {
          const s2 = snapTime(edgeT, [ph, ...edges], thr);
          if (s2.snapped) {
            edgeT = s2.t;
            snapped = s2.t;
          }
        }
        useEditor.getState().liveUpdate((d) => trimClip(d, clip.id, 'start', orig.s + (edgeT - clipStart) * sp));
      } else {
        let edgeT = clipStart + (orig.e - orig.s) / sp + dt;
        if (snapOn) {
          const s2 = snapTime(edgeT, [ph, ...edges], thr);
          if (s2.snapped) {
            edgeT = s2.t;
            snapped = s2.t;
          }
        }
        useEditor.getState().liveUpdate((d) => trimClip(d, clip.id, 'end', orig.s + (edgeT - clipStart) * sp));
      }
      setSnapLine(snapped);
    };
    const onUp = () => {
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      setSnapLine(null);
      useEditor.getState().endGesture(edge === 'start' ? 'Cắt mép đầu đoạn' : 'Cắt mép cuối đoạn');
    };
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
  };

  let dropX: number | null = null;
  if (drag) {
    const others = clips.filter((c) => !drag.ids.includes(c.id));
    let t = 0;
    for (let i = 0; i < drag.dropIndex && i < others.length; i++) t += clipDuration(others[i]);
    dropX = t * pps;
  }

  return (
    <div className={`lane pinned-lane ${locked ? 'locked' : ''}`} style={{ position: 'absolute', left: 0, right: 0, top, height: h }} data-testid="video-lane">
      {clips.map((clip) => {
        const start = clip.start;
        const dur = clipDuration(clip);
        const left = start * pps;
        const width = Math.max(2, dur * pps);
        const isDrag = drag?.ids.includes(clip.id);
        const visible = left + width >= view.left - 50 && left <= view.left + view.width + 50;
        const image = isImageClip(clip);
        const rt = image && clip.assetId ? runtimes[clip.assetId] : undefined;
        const asset = image && clip.assetId ? doc.assets.find((a) => a.id === clip.assetId) : undefined;
        return (
          <div
            key={clip.id}
            className={`clip ${image ? 'image-clip' : clip.origin === 'ai' ? 'ai' : clip.origin === 'auto' ? 'auto' : ''} ${selected.has(clip.id) ? 'selected' : ''} ${isDrag ? 'dragging' : ''} ${clip.groupId ? 'grouped' : ''}`}
            style={{ left: left + (isDrag ? drag!.dx : 0), width }}
            onPointerDown={(e) => onClipPointerDown(e, clip)}
            onMouseMove={(e) => (clip.reason || image) && showTip(e, image ? `Ảnh: ${asset?.name ?? '?'} — kéo mép để đổi thời lượng` : clip.reason!)}
            onMouseLeave={hideTip}
            data-testid="clip"
            data-origin={clip.origin}
            data-kind={image ? 'image' : 'video'}
            data-id={clip.id}
            data-group={clip.groupId}
          >
            {visible && !image && <ClipThumbs clip={clip} left={left} width={width} height={h} view={view} pps={pps} />}
            {image && rt?.url && <div className="image-clip-fill" style={{ backgroundImage: `url("${rt.url}")` }} />}
            {width > 44 && (
              <span className="clip-label">
                {image ? '🖼 ' : ''}
                {dur.toFixed(1).replace('.', ',')}s{image ? '' : speedBadge(clip.speed)}
                {image ? ` · ${asset?.name ?? 'Ảnh'}` : clip.origin === 'ai' ? ' · AI' : clip.origin === 'auto' ? ' · Tự động' : ''}
              </span>
            )}
            {clip.groupId && <span className="group-mark" title="Thuộc một nhóm (Ctrl+Shift+G để bỏ nhóm)">⛓</span>}
            {clip.transitionIn && (
              <span className={`tr-mark k-${clip.transitionIn.kind}`} style={{ width: Math.max(6, Math.min(width / 2, clip.transitionIn.dur * pps)) }} title={`Chuyển cảnh: ${TRANSITION_LABEL[clip.transitionIn.kind]} (${clip.transitionIn.dur.toFixed(2).replace('.', ',')} s)`} data-testid="tr-mark" />
            )}
            {clip.fx && width > 30 && <span className="fx-mark" title={`Hiệu ứng: zoom ${Math.round(clip.fx.zoomFrom * 100)}% → ${Math.round(clip.fx.zoomTo * 100)}%${clip.fx.shake ? `, rung ${clip.fx.shake}%` : ''}`}>⤢</span>}
            <div className="trim l" onPointerDown={(e) => onTrimDown(e, clip, 'start')} title="Kéo để cắt mép đầu" />
            <div className="trim r" onPointerDown={(e) => onTrimDown(e, clip, 'end')} title="Kéo để cắt mép cuối" />
          </div>
        );
      })}
      {dropX !== null && <div className="drop-marker" style={{ left: dropX - 1 }} />}
    </div>
  );
}

// ---------------- crop keyframe lane ----------------

function KeyframeLane({ top, h, pps }: LaneProps) {
  const doc = useEditor((s) => s.doc);
  const reframe = useEditor((s) => s.analysis?.reframe);
  const clips = mainClips(doc);
  const end = timelineDuration(doc);
  const out: React.ReactNode[] = [];
  for (const c of clips) {
    if (isImageClip(c)) continue;
    const start = c.start;
    const sp = c.speed || 1;
    const toX = (t: number) => (start + (t - c.sourceStart) / sp) * pps;
    if (reframe) {
      for (const w of reframe.wideIntervals) {
        const a = Math.max(w.start, c.sourceStart);
        const b = Math.min(w.end, c.sourceEnd);
        if (b > a) out.push(<div key={`w${c.id}${w.start}`} className="wide-band" style={{ left: toX(a), width: ((b - a) / sp) * pps }} title="Hai người ở xa nhau" />);
      }
    }
    if (c.crop.mode === 'track' && reframe && pps >= 2) {
      let last = -1e9;
      for (const k of reframe.keyframes) {
        if (k.t < c.sourceStart || k.t > c.sourceEnd) continue;
        const x = toX(k.t);
        if (x - last < 6) continue;
        last = x;
        out.push(<div key={`a${c.id}${k.t}`} className="kf auto" style={{ left: x }} />);
      }
    }
    if (c.crop.mode === 'manual') {
      for (const k of c.crop.keyframes) {
        if (k.t < c.sourceStart - 1e-6 || k.t > c.sourceEnd + 1e-6) continue;
        out.push(
          <div
            key={`m${c.id}${k.t}`}
            className="kf"
            style={{ left: toX(k.t) }}
            title="Keyframe thủ công — bấm để nhảy tới, chuột phải để xóa"
            onPointerDown={(e) => {
              e.stopPropagation();
              engine.seek(start + (k.t - c.sourceStart) / sp);
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              if (isLaneLocked(useEditor.getState().doc, 'video')) return lockedHint('video');
              useEditor.getState().commit('Xóa keyframe', (d) => removeManualKeyframe(d, c.id, k.t));
            }}
          />,
        );
      }
    }
  }
  return (
    <div className="kf-lane pinned-lane" style={{ position: 'absolute', left: 0, width: end * pps, top, height: h }} data-testid="kf-lane">
      {out}
    </div>
  );
}

// ---------------- original audio lane ----------------

/**
 * Original audio of each video clip. Drag a segment left/right to move the
 * sound away from its picture (silence stays where it was); "Gắn lại với
 * hình" in the Âm thanh tab puts it back.
 */
function AudioLane({
  top,
  h,
  pps,
  view,
  muted,
  snapOn,
  setSnapLine,
}: LaneProps & { view: { left: number; width: number }; muted: boolean; snapOn: boolean; setSnapLine: (v: number | null) => void }) {
  const doc = useEditor((s) => s.doc);
  const selection = useEditor((s) => s.selection);
  const selected = new Set(selectionMap(selection).audio ?? []);
  const locked = isLaneLocked(doc, 'audio');
  const hasAudio = doc.source?.hasAudio;
  const clips = mainClips(doc).filter((c) => !isImageClip(c));
  const order = clips.map((c) => c.id);

  const onDown = (e: React.PointerEvent, c: Clip) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    if (locked) return lockedHint('audio');
    const m = mods(e);
    clickSelect('audio', c.id, order, m);
    if (m.ctrl || m.shift) return;
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const x0 = e.clientX;
    const base = useEditor.getState().doc;
    const sel = useEditor.getState().selection;
    const group = sel?.kind === 'audio' && sel.ids.includes(c.id) ? sel.ids : [c.id];
    const gset = new Set(group);
    const members = mainClips(base).filter((x) => gset.has(x.id));
    const at = (x: Clip) => x.start + (x.audioOffset ?? 0);
    const gStart = Math.min(...members.map(at));
    const gEnd = Math.max(...members.map((x) => at(x) + clipDuration(x)));
    let moved = false;
    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - x0;
      if (!moved && Math.abs(dx) < 4) return;
      if (!moved) {
        engine.pause();
        useEditor.getState().beginGesture();
      }
      moved = true;
      const pps2 = useEditor.getState().pxPerSec;
      let dt = dx / pps2;
      let snapped: number | null = null;
      if (snapOn) {
        const cands = [0, usePlayback.getState().time, ...clipEdges(base)];
        const thr = SNAP_PX / pps2;
        const a = snapTime(gStart + dt, cands, thr);
        const b = snapTime(gEnd + dt, cands, thr);
        if (a.snapped) {
          dt = a.t - gStart;
          snapped = a.t;
        } else if (b.snapped) {
          dt = b.t - gEnd;
          snapped = b.t;
        }
      }
      dt = Math.max(dt, -gStart);
      setSnapLine(snapped);
      useEditor.getState().liveUpdate(() => updateClips(base, group, (x) => ({ ...x, audioOffset: roundOffset((x.audioOffset ?? 0) + dt) })));
    };
    const onUp = () => {
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      setSnapLine(null);
      if (moved) useEditor.getState().endGesture(group.length > 1 ? `Kéo tách âm thanh ${group.length} đoạn` : 'Kéo tách âm thanh');
      else if (!m.ctrl && !m.shift) select('audio', [c.id]);
    };
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
  };

  return (
    <div className={`lane pinned-lane ${locked ? 'locked' : ''}`} style={{ position: 'absolute', left: 0, right: 0, top, height: h }} data-testid="audio-lane">
      {hasAudio &&
        clips.map((c) => {
          const start = c.start + (c.audioOffset ?? 0);
          const dur = clipDuration(c);
          const left = start * pps;
          const width = Math.max(2, dur * pps);
          const visible = left + width >= view.left - 50 && left <= view.left + view.width + 50;
          const detached = !!c.audioOffset;
          return (
            <div
              key={c.id}
              className={`audio-clip ${muted || c.volume === 0 ? 'muted' : ''} ${selected.has(c.id) ? 'selected' : ''} ${detached ? 'detached' : ''} ${c.groupId ? 'grouped' : ''}`}
              style={{ left, width }}
              data-testid="audio-seg"
              data-id={c.id}
              data-offset={c.audioOffset ?? 0}
              onPointerDown={(e) => onDown(e, c)}
              title={detached ? `Âm thanh đã kéo lệch ${(c.audioOffset ?? 0).toFixed(2).replace('.', ',')} giây so với hình — kéo tiếp, hoặc "Gắn lại với hình" ở tab Âm thanh` : 'Âm thanh gốc của đoạn — bấm để chọn, kéo trái/phải để tách khỏi hình (tạo khoảng lặng)'}
            >
              {visible && <ClipWave clip={c} left={left} width={width} height={h} view={view} pps={pps} />}
              {width > 60 && (c.volume !== 1 || c.speed !== 1 || detached) && (
                <span className="clip-label small-label">
                  {detached ? '⇄ ' : ''}
                  {Math.round(c.volume * 100)}%{speedBadge(c.speed)}
                </span>
              )}
            </div>
          );
        })}
    </div>
  );
}

function roundOffset(v: number): number {
  const r = Math.round(v * 1000) / 1000;
  return Math.abs(r) < 0.005 ? 0 : r;
}

// ---------------- free lanes: added audio, "Video phủ", images, subtitles ----------------

function FreeLane({
  kind,
  top,
  h,
  pps,
  view,
  snapOn,
  setSnapLine,
  snapCandidates,
  dim,
  rows = 1,
}: LaneProps & {
  kind: FreeKind;
  view: { left: number; width: number };
  snapOn: boolean;
  setSnapLine: (v: number | null) => void;
  snapCandidates: (exclude: Set<string>) => number[];
  dim: boolean;
  /** Image / overlay lanes: number of rows (layers) shown. */
  rows?: number;
}) {
  const doc = useEditor((s) => s.doc);
  const selection = useEditor((s) => s.selection);
  const assets = doc.assets;
  const runtimes = useAssets((s) => s.map);
  const list = items(doc, kind) as FreeItem[];
  const order = list.map((c) => c.id);
  const selected = new Set(selectionMap(selection)[kind] ?? []);
  const locked = isLaneLocked(doc, kind);
  const rowH0 = h / rows;
  // 2.4 D: ducking curve drawn over the ducked music clips
  const duck = useDuck();
  const depthDb = duckSettings(doc).depthDb;
  // 2.4 D: user sounds decoded later redraw their outline
  useSounds((s) => (kind === 'sfx' ? s.ver : 0));
  const rowed = isRowLane(kind);
  /** Vertical box of an item: rows are stacked, the highest row on top. */
  const itemBox = (it: FreeItem): React.CSSProperties | undefined =>
    rowed && rows > 1 ? { top: (rows - 1 - Math.min(rows - 1, (it as ImageClip | OverlayClip | GraphicClip | SfxClip).row ?? 0)) * rowH0 + 1, height: rowH0 - 2 } : undefined;

  const startDrag = (e: React.PointerEvent, it: FreeItem, mode: 'move' | 'l' | 'r') => {
    if (e.button !== 0) return;
    e.stopPropagation();
    if (locked) return lockedHint(kind);
    const m = mods(e);
    if (mode === 'move') {
      clickSelect(kind, it.id, order, m);
      if (m.ctrl || m.shift) return;
    } else {
      select(kind, [it.id]);
    }
    engine.pause();
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const x0 = e.clientX;
    const y0 = e.clientY;
    const rowH = h / rows;
    const st = useEditor.getState();
    const smap = selectionMap(st.selection);
    const group = mode === 'move' ? (smap[kind]?.includes(it.id) ? smap[kind]! : [it.id]) : [it.id];
    // several lanes (Ctrl+click across lanes, or a group): move them all together
    const multiLane = mode === 'move' && smap[kind]?.includes(it.id) && Object.keys(smap).some((k) => k !== kind && (smap as Record<string, string[]>)[k]?.length);
    const exclude = new Set(group);
    const base = st.doc;
    // images / overlays: drag only into the rows shown (the empty top row included)
    const topRow = rowed ? Math.max(...(items(base, kind as RowLane) as Array<ImageClip | OverlayClip | GraphicClip | SfxClip>).filter((c) => exclude.has(c.id)).map((c) => c.row ?? 0)) : 0;
    let moved = false;
    const groupStart = Math.min(...list.filter((c) => exclude.has(c.id)).map((c) => c.start));
    const groupEnd = Math.max(...list.filter((c) => exclude.has(c.id)).map(itemEnd));
    const onMove = (ev: PointerEvent) => {
      const dxPx = ev.clientX - x0;
      // images and overlays can also be dragged up / down to another row (layer)
      const dRow = rowed && mode === 'move' ? Math.min(rows - 1 - topRow, Math.round(-(ev.clientY - y0) / rowH)) : 0;
      if (!moved && Math.abs(dxPx) < 3 && !dRow) return;
      if (!moved) useEditor.getState().beginGesture();
      moved = true;
      const pps2 = useEditor.getState().pxPerSec;
      let dt = dxPx / pps2;
      const thr = SNAP_PX / pps2;
      let snapped: number | null = null;
      if (snapOn) {
        const cands = snapCandidates(exclude);
        if (mode === 'move') {
          const a = snapTime(groupStart + dt, cands, thr);
          const b = snapTime(groupEnd + dt, cands, thr);
          if (a.snapped) {
            dt = a.t - groupStart;
            snapped = a.t;
          } else if (b.snapped) {
            dt = b.t - groupEnd;
            snapped = b.t;
          }
        } else {
          const edgeT = (mode === 'l' ? it.start : itemEnd(it)) + dt;
          const s = snapTime(edgeT, cands, thr);
          if (s.snapped) {
            dt = s.t - (mode === 'l' ? it.start : itemEnd(it));
            snapped = s.t;
          }
        }
      }
      setSnapLine(snapped);
      useEditor.getState().liveUpdate(() => (multiLane ? moveSelectionInTime(base, smap, dt, kind === 'image' || kind === 'graphic' || kind === 'sfx' ? dRow : 0) : applyFreeDrag(base, kind, it, group, mode, dt, dRow)));
    };
    const onUp = () => {
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      setSnapLine(null);
      if (moved) useEditor.getState().endGesture(mode === 'move' ? `Di chuyển ${group.length > 1 ? `${group.length} mục` : 'mục'}` : 'Cắt mép');
      else if (mode === 'move' && !m.ctrl && !m.shift) selectItem(kind, it.id);
    };
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
  };

  return (
    <div className={`lane free-lane ${dim ? 'dim' : ''} ${locked ? 'locked' : ''}`} style={{ position: 'absolute', left: 0, right: 0, top, height: h }} data-testid={`${kind}-lane`}>
      {rowed && Array.from({ length: rows - 1 }, (_, k) => <div key={`rl${k}`} className="image-row-line" style={{ top: (k + 1) * rowH0 }} />)}
      {list.map((it) => {
        const left = it.start * pps;
        const width = Math.max(4, (itemEnd(it) - it.start) * pps);
        const visible = left + width >= view.left - 50 && left <= view.left + view.width + 50;
        const asset = 'assetId' in it ? assets.find((a) => a.id === it.assetId) : undefined;
        const rt = asset ? runtimes[asset.id] : undefined;
        const missing = asset && rt && (rt.status === 'missing' || rt.status === 'error');
        return (
          <div
            key={it.id}
            className={`free-item ${kind} ${selected.has(it.id) ? 'selected' : ''} ${missing ? 'missing' : ''} ${(it as { groupId?: string }).groupId ? 'grouped' : ''}`}
            style={{ left, width, ...itemBox(it) }}
            onPointerDown={(e) => startDrag(e, it, 'move')}
            onDoubleClick={() => (kind === 'subtitle' ? window.dispatchEvent(new CustomEvent('pcgx:edit-cue', { detail: it.id })) : kind === 'graphic' && window.dispatchEvent(new CustomEvent('pcgx:edit-graphic', { detail: it.id })))}
            data-testid={`${kind}-item`}
            data-id={it.id}
            data-row={rowed ? (it as ImageClip | OverlayClip | GraphicClip | SfxClip).row : undefined}
            title={kind === 'subtitle' ? (it as SubtitleCue).text : kind === 'graphic' ? `${graphicLabel(it as GraphicClip)} — bấm đúp để sửa` : kind === 'sfx' ? sfxTitle(it as SfxClip) : asset?.name}
          >
            {kind === 'sfx' && visible && <SfxWave clip={it as SfxClip} width={width} height={rowed && rows > 1 ? rowH0 - 2 : h} />}
            {kind === 'sfx' && (it as SfxClip).graphicId && <Link2 size={10} className="sfx-link" aria-label="Đi theo đồ họa" />}
            {kind === 'music' && visible && rt?.peaks && <MusicWave clip={it as AudioClip} peaks={rt.peaks} left={left} width={width} height={h} view={view} pps={pps} />}
            {kind === 'music' && <FadeMarks clip={it as AudioClip} pps={pps} h={h} />}
            {kind === 'music' && visible && duck && isDucked(it as AudioClip) && <DuckLine clip={it as AudioClip} curve={duck} depthDb={depthDb} left={left} width={width} height={h} view={view} pps={pps} />}
            {kind === 'music' && (it as AudioClip).voice && <span className="voice-badge" title="Giọng đọc: nhạc được hạ khi đoạn này có tiếng">Giọng</span>}
            {kind === 'image' && rt?.url && <img className="img-thumb" src={rt.url} alt="" draggable={false} />}
            {kind === 'overlay' && (rt?.thumb || (asset?.kind === 'image' && rt?.url)) && <img className="img-thumb" src={rt.thumb ?? rt.url} alt="" draggable={false} />}
            {kind === 'overlay' && (it as OverlayClip).keyframes.length > 0 && <OverlayKfMarks clip={it as OverlayClip} pps={pps} />}
            <span className="free-label">
              {kind === 'subtitle' ? (it as SubtitleCue).text.replace(/\n/g, ' / ') : kind === 'graphic' ? graphicLabel(it as GraphicClip) : kind === 'sfx' ? soundLabel((it as SfxClip).sound) : `${asset?.name ?? '?'}${missing ? ' (thiếu file)' : ''}`}
              {kind === 'music' ? speedBadge((it as AudioClip).speed) : kind === 'overlay' ? speedBadge((it as OverlayClip).speed) : ''}
            </span>
            <div className="trim l" onPointerDown={(e) => startDrag(e, it, 'l')} />
            <div className="trim r" onPointerDown={(e) => startDrag(e, it, 'r')} />
          </div>
        );
      })}
    </div>
  );
}

/** Keyframe diamonds of an overlay clip (positions relative to the clip). */
function OverlayKfMarks({ clip, pps }: { clip: OverlayClip; pps: number }) {
  return (
    <>
      {clip.keyframes.map((k) => (
        <span key={k.t} className="ov-kf" style={{ left: k.t * pps }} />
      ))}
    </>
  );
}

function FadeMarks({ clip, pps }: { clip: AudioClip; pps: number; h: number }) {
  const fi = clip.fadeIn * pps;
  const fo = clip.fadeOut * pps;
  return (
    <>
      {fi > 1 && <div className="fade-mark in" style={{ width: fi }} />}
      {fo > 1 && <div className="fade-mark out" style={{ width: fo }} />}
    </>
  );
}

/** Apply a drag (move or edge trim) to a fresh copy of the original document. */
function applyFreeDrag(base: ProjectDoc, kind: FreeKind, it: FreeItem, group: string[], mode: 'move' | 'l' | 'r', dt: number, dRow = 0): ProjectDoc {
  if (mode === 'move') return kind === 'image' || kind === 'graphic' || kind === 'sfx' ? moveRowItems(base, kind, group, dt, dRow) : kind === 'overlay' ? moveOverlays(base, group, dt, dRow) : moveItems(base, kind, group, dt);
  if (kind === 'overlay') {
    // edges stop at the neighbours of the same row; a video cannot grow past its file
    const o = it as OverlayClip;
    const asset = base.assets.find((x) => x.id === o.assetId);
    const isVideo = asset?.kind === 'video';
    const bounds = overlayTrimBounds(items(base, 'overlay'), o.id);
    const next = trimOverlay(o, mode === 'l' ? 'start' : 'end', dt, isVideo, asset?.duration ?? o.sourceEnd, bounds);
    return withOverlayRows(updateItems(base, 'overlay', [o.id], () => next), [o.id]);
  }
  if (kind === 'music') {
    const a = it as AudioClip;
    const asset = base.assets.find((x) => x.id === a.assetId);
    const dur = asset?.duration ?? a.sourceEnd;
    return mode === 'l' ? trimAudioClip(base, a.id, 'start', a.sourceStart + dt * a.speed, dur) : trimAudioClip(base, a.id, 'end', a.sourceEnd + dt * a.speed, dur);
  }
  if (kind === 'sfx') {
    // 2.4 D: never past the sound's own ends nor the neighbours of the same row
    const fx = it as SfxClip;
    const next = trimSfx(fx, mode, dt, rowTrimBounds(base, 'sfx', fx.id));
    return updateItems(base, 'sfx', [fx.id], () => next);
  }
  if (kind === 'image' || kind === 'graphic') {
    // edges stop at the neighbours of the same row (items of one row never overlap)
    const im = it as ImageClip | GraphicClip;
    const end = im.start + im.duration;
    const lim = rowTrimBounds(base, kind, im.id);
    return updateItems(base, kind, [im.id], ((c: ImageClip | GraphicClip) => {
      if (mode === 'l') {
        const s = Math.max(lim.min, Math.min(end - 0.2, im.start + dt));
        return { ...c, start: s, duration: end - s };
      }
      return { ...c, duration: Math.max(0.2, Math.min(lim.max, end + dt) - im.start) };
    }) as never);
  }
  const q = it as SubtitleCue;
  return updateItems(base, 'subtitle', [q.id], (c: SubtitleCue) =>
    mode === 'l' ? { ...c, start: Math.max(0, Math.min(q.end - 0.2, q.start + dt)) } : { ...c, end: Math.max(q.start + 0.2, q.end + dt) },
  );
}


function sfxTitle(c: SfxClip): string {
  const what = soundLabel(c.sound);
  return c.graphicId ? `${what} — đi theo đồ họa (lúc ${c.at === 'out' ? 'ẩn đi' : 'hiện ra'})` : what;
}
