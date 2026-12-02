// Timeline: ruler + lanes (video, crop keyframes, original audio, added audio,
// images, subtitles). Multi-selection: click, Ctrl/Cmd+click (toggle),
// Shift+click (range), drag on empty space (marquee), Ctrl+A.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Copy, Magnet, Scissors, Trash, ZoomIn, ZoomOut, Maximize2, Volume2, VolumeX, Film, Crop, Music, Image as ImageIcon, Captions, Plus, EyeOff } from 'lucide-react';
import { clickSelect, select, useEditor, type SelKind } from '../../state/store';
import { usePlayback } from '../../state/playback';
import { engine } from '../../media/player';
import { useAssets } from '../../media/assets';
import { clipDuration, clipEdges, mainClips, moveClips, snapTime, timelineDuration, trimClip } from '../../core/timeline';
import { addCue, itemEnd, items, moveItems, trimAudioClip, updateItems, type FreeItem, type FreeKind } from '../../core/tracks';
import { removeManualKeyframe } from '../../core/cropOps';
import type { AudioClip, Clip, ImageClip, ProjectDoc, SubtitleCue } from '../../core/types';
import { hideTip, showTip } from '../tooltip';
import { deleteSelected, duplicateSelected, splitAtPlayhead } from '../editActions';
import { ClipThumbs, ClipWave, MusicWave } from './ClipMedia';
import { dropAssetOnTimeline, ASSET_DND_TYPE } from '../../state/assetActions';

const RULER_H = 26;
const SNAP_PX = 8;
const MIN_PPS = 0.02;
const MAX_PPS = 400;
const GAP = 4;

type LaneKind = 'video' | 'kf' | 'audio' | 'music' | 'image' | 'subtitle';
const LANES: Array<{ kind: LaneKind; h: number; label: string }> = [
  { kind: 'video', h: 56, label: 'Video' },
  { kind: 'kf', h: 16, label: 'Khung' },
  { kind: 'audio', h: 36, label: 'Âm thanh gốc' },
  { kind: 'music', h: 36, label: 'Âm thanh thêm' },
  { kind: 'image', h: 30, label: 'Ảnh' },
  { kind: 'subtitle', h: 30, label: 'Phụ đề' },
];

function laneTops(): Record<LaneKind, number> {
  const out = {} as Record<LaneKind, number>;
  let y = RULER_H + GAP;
  for (const l of LANES) {
    out[l.kind] = y;
    y += l.h + GAP;
  }
  return out;
}
const TOPS = laneTops();
const TOTAL_H = TOPS.subtitle + LANES[LANES.length - 1].h + 10;

function laneAt(y: number): LaneKind | null {
  for (const l of LANES) if (y >= TOPS[l.kind] - GAP / 2 && y < TOPS[l.kind] + l.h + GAP / 2) return l.kind;
  return null;
}

export function Timeline() {
  const scrollRef = useRef<HTMLDivElement>(null);
  const pps = useEditor((s) => s.pxPerSec);
  const doc = useEditor((s) => s.doc);
  const selection = useEditor((s) => s.selection);
  const hasSource = useEditor((s) => !!s.doc.source);
  const [view, setView] = useState({ left: 0, width: 800 });
  const [snapOn, setSnapOn] = useState(true);
  const [snapLine, setSnapLine] = useState<number | null>(null);
  const [marquee, setMarquee] = useState<{ x0: number; x1: number; y0: number; y1: number } | null>(null);
  const [dropHint, setDropHint] = useState<{ lane: LaneKind; t: number } | null>(null);
  const duration = timelineDuration(doc);
  const freeEnd = Math.max(0, ...(['music', 'image', 'subtitle'] as FreeKind[]).flatMap((k) => (items(doc, k) as FreeItem[]).map(itemEnd)));
  const contentW = Math.max(view.width, Math.max(duration, freeEnd) * pps + 240);

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const update = () => setView({ left: el.scrollLeft, width: el.clientWidth });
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
    for (const k of ['music', 'image', 'subtitle'] as FreeKind[]) {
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
    const lane = laneAt(p0.y);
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
      const hits = idsInRange(useEditor.getState().doc, kind, a, b);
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
    if (!e.dataTransfer.types.includes(ASSET_DND_TYPE)) return;
    e.preventDefault();
    const p = contentXY(e.clientX, e.clientY);
    const lane = laneAt(p.y);
    setDropHint(lane ? { lane, t: p.x / useEditor.getState().pxPerSec } : null);
  };
  const onDrop = (e: React.DragEvent) => {
    const raw = e.dataTransfer.getData(ASSET_DND_TYPE);
    setDropHint(null);
    if (!raw) return;
    e.preventDefault();
    const p = contentXY(e.clientX, e.clientY);
    dropAssetOnTimeline(JSON.parse(raw).id, laneAt(p.y), p.x / useEditor.getState().pxPerSec);
  };

  const audioTrack = doc.tracks.find((t) => t.kind === 'audio');
  const musicTrack = doc.tracks.find((t) => t.kind === 'music');
  const imageTrack = doc.tracks.find((t) => t.kind === 'image');
  const subTrack = doc.tracks.find((t) => t.kind === 'subtitle');
  const toggleTrack = (kind: 'audio' | 'music' | 'image' | 'subtitle', prop: 'muted' | 'hidden', label: string) =>
    useEditor.getState().commit(label, (d) => ({ ...d, tracks: d.tracks.map((t) => (t.kind === kind ? { ...t, [prop]: !(t as unknown as Record<string, unknown>)[prop] } : t)) }));
  const selCount = selection?.ids.length ?? 0;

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
        <button className={`btn ghost ${snapOn ? '' : 'muted'}`} onClick={() => setSnapOn(!snapOn)} title="Hút dính vào mép đoạn và kim phát">
          <Magnet size={15} color={snapOn ? 'var(--accent)' : undefined} /> Hút dính
        </button>
        {selCount > 0 && (
          <span className="sel-badge" data-testid="sel-count">
            Đã chọn {selCount} {selection!.kind === 'video' ? 'đoạn' : selection!.kind === 'subtitle' ? 'phụ đề' : selection!.kind === 'image' ? 'ảnh' : 'đoạn âm thanh'}
          </span>
        )}
        <div className="grow" />
        <span className="muted small hide-narrow">Ctrl/Shift+click hoặc kéo vùng trống để chọn nhiều · Ctrl+A chọn tất cả</span>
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
        <div className="track-headers" style={{ paddingTop: RULER_H }}>
          {LANES.map((l) => (
            <div key={l.kind} className="track-header" style={{ height: l.h, marginTop: GAP }}>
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
              {l.kind === 'image' && (
                <button className="btn ghost icon tiny" onClick={() => toggleTrack('image', 'hidden', imageTrack?.hidden ? 'Hiện ảnh' : 'Ẩn ảnh')} title="Ẩn/hiện ảnh">
                  {imageTrack?.hidden ? <EyeOff size={13} /> : <ImageIcon size={13} />}
                </button>
              )}
              {l.kind === 'subtitle' && (
                <>
                  <button className="btn ghost icon tiny" onClick={() => toggleTrack('subtitle', 'hidden', subTrack?.hidden ? 'Hiện phụ đề' : 'Ẩn phụ đề')} title="Ẩn/hiện phụ đề">
                    {subTrack?.hidden ? <EyeOff size={13} /> : <Captions size={13} />}
                  </button>
                </>
              )}
              <span className="track-name">{l.label}</span>
              {l.kind === 'subtitle' && (
                <button className="btn ghost icon tiny" onClick={addCueAtPlayhead} title="Thêm phụ đề tại kim phát" data-testid="add-cue">
                  <Plus size={13} />
                </button>
              )}
            </div>
          ))}
        </div>
        <div className="timeline-scroll" ref={scrollRef} onDragOver={onDragOver} onDragLeave={() => setDropHint(null)} onDrop={onDrop}>
          <div className="timeline-content" style={{ width: contentW, height: TOTAL_H }}>
            <Ruler view={view} pps={pps} contentW={contentW} onPointerDown={scrub} />
            <div className="lanes-bg" style={{ position: 'absolute', left: 0, right: 0, top: RULER_H, bottom: 0 }} onPointerDown={onBackgroundDown} data-testid="lanes-bg" />
            <VideoLane top={TOPS.video} h={LANES[0].h} pps={pps} view={view} snapOn={snapOn} setSnapLine={setSnapLine} timeFromClientX={timeFromClientX} />
            <KeyframeLane top={TOPS.kf} h={LANES[1].h} pps={pps} />
            <AudioLane top={TOPS.audio} h={LANES[2].h} pps={pps} view={view} muted={!!audioTrack?.muted} />
            <FreeLane kind="music" top={TOPS.music} h={LANES[3].h} pps={pps} view={view} snapOn={snapOn} setSnapLine={setSnapLine} snapCandidates={snapCandidates} dim={!!musicTrack?.muted} />
            <FreeLane kind="image" top={TOPS.image} h={LANES[4].h} pps={pps} view={view} snapOn={snapOn} setSnapLine={setSnapLine} snapCandidates={snapCandidates} dim={!!imageTrack?.hidden} />
            <FreeLane kind="subtitle" top={TOPS.subtitle} h={LANES[5].h} pps={pps} view={view} snapOn={snapOn} setSnapLine={setSnapLine} snapCandidates={snapCandidates} dim={!!subTrack?.hidden} />
            <Playhead pps={pps} />
            {snapLine !== null && <div className="snap-line" style={{ left: snapLine * pps }} />}
            {marquee && <div className="marquee" style={{ left: marquee.x0, top: marquee.y0, width: marquee.x1 - marquee.x0, height: marquee.y1 - marquee.y0 }} />}
            {dropHint && (dropHint.lane === 'audio' || dropHint.lane === 'music' || dropHint.lane === 'image' || dropHint.lane === 'video') && (
              <div className="drop-hint" style={{ left: dropHint.t * pps, top: TOPS[dropHint.lane === 'video' ? 'image' : dropHint.lane], height: LANES.find((l) => l.kind === (dropHint.lane === 'video' ? 'image' : dropHint.lane))!.h }}>
                {dropHint.lane === 'audio' ? 'Thả để thay âm thanh gốc' : dropHint.lane === 'music' ? 'Thả để thêm âm thanh' : 'Thả để chèn ảnh'}
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

function laneToSel(l: LaneKind | null): SelKind | null {
  if (!l || l === 'kf') return null;
  return l;
}

function idsInRange(d: ProjectDoc, kind: SelKind, a: number, b: number): string[] {
  if (kind === 'video' || kind === 'audio') {
    const out: string[] = [];
    let acc = 0;
    for (const c of mainClips(d)) {
      const s = acc;
      const e = acc + clipDuration(c);
      acc = e;
      if (e > a && s < b) out.push(c.id);
    }
    return out;
  }
  return (items(d, kind) as FreeItem[]).filter((it) => itemEnd(it) > a && it.start < b).map((it) => it.id);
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
  const selected = new Set(selection?.kind === 'video' ? selection.ids : []);
  const clips = mainClips(doc);
  const [drag, setDrag] = useState<{ ids: string[]; dx: number; dropIndex: number } | null>(null);

  let acc = 0;
  const positions = clips.map((c) => {
    const p = { clip: c, start: acc, dur: clipDuration(c) };
    acc += p.dur;
    return p;
  });
  const order = clips.map((c) => c.id);

  const onClipPointerDown = (e: React.PointerEvent, clip: Clip) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const m = mods(e);
    clickSelect('video', clip.id, order, m);
    if (m.ctrl || m.shift) return;
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const x0 = e.clientX;
    let moved = false;
    const group = useEditor.getState().selection?.ids ?? [clip.id];
    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - x0;
      if (!moved && Math.abs(dx) < 4) return;
      moved = true;
      const t = timeFromClientX(ev.clientX);
      let idx = 0;
      for (const p of positions) {
        if (group.includes(p.clip.id)) continue;
        if (t > p.start + p.dur / 2) idx++;
      }
      setDrag({ ids: group, dx, dropIndex: idx });
    };
    const onUp = () => {
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      setDrag((d) => {
        if (d && moved) useEditor.getState().commit(d.ids.length > 1 ? `Di chuyển ${d.ids.length} đoạn` : 'Đổi thứ tự đoạn', (doc2) => moveClips(doc2, d.ids, d.dropIndex));
        return null;
      });
      if (!moved && !m.ctrl && !m.shift) select('video', [clip.id]);
    };
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
  };

  const onTrimDown = (e: React.PointerEvent, clip: Clip, edge: 'start' | 'end', clipStart: number) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    engine.pause();
    select('video', [clip.id]);
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const x0 = e.clientX;
    const st = useEditor.getState();
    st.beginGesture();
    const orig = { s: clip.sourceStart, e: clip.sourceEnd };
    const sp = clip.speed || 1;
    const edgesBefore = clipEdges(st.doc).filter((x) => x <= clipStart + 1e-6);
    const onMove = (ev: PointerEvent) => {
      const dt = (ev.clientX - x0) / useEditor.getState().pxPerSec;
      const ph = usePlayback.getState().time;
      const thr = SNAP_PX / useEditor.getState().pxPerSec;
      let snapped: number | null = null;
      if (edge === 'start') {
        let ns = orig.s + dt * sp;
        if (snapOn && Math.abs(clipStart + dt - ph) <= thr) {
          ns = orig.s + (ph - clipStart) * sp;
          snapped = ph;
        }
        useEditor.getState().liveUpdate((d) => trimClip(d, clip.id, 'start', ns));
      } else {
        let edgeT = clipStart + (orig.e - orig.s) / sp + dt;
        if (snapOn) {
          const s = snapTime(edgeT, [ph, ...edgesBefore], thr);
          if (s.snapped) {
            edgeT = s.t;
            snapped = s.t;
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
    const others = positions.filter((p) => !drag.ids.includes(p.clip.id));
    let t = 0;
    for (let i = 0; i < drag.dropIndex && i < others.length; i++) t += others[i].dur;
    dropX = t * pps;
  }

  return (
    <div className="lane" style={{ position: 'absolute', left: 0, right: 0, top, height: h }} data-testid="video-lane">
      {positions.map(({ clip, start, dur }) => {
        const left = start * pps;
        const width = Math.max(2, dur * pps);
        const isDrag = drag?.ids.includes(clip.id);
        const visible = left + width >= view.left - 50 && left <= view.left + view.width + 50;
        return (
          <div
            key={clip.id}
            className={`clip ${clip.origin === 'ai' ? 'ai' : clip.origin === 'auto' ? 'auto' : ''} ${selected.has(clip.id) ? 'selected' : ''} ${isDrag ? 'dragging' : ''}`}
            style={{ left: left + (isDrag ? drag!.dx : 0), width }}
            onPointerDown={(e) => onClipPointerDown(e, clip)}
            onMouseMove={(e) => clip.reason && showTip(e, clip.reason)}
            onMouseLeave={hideTip}
            data-testid="clip"
            data-origin={clip.origin}
            data-id={clip.id}
          >
            {visible && <ClipThumbs clip={clip} left={left} width={width} height={h} view={view} pps={pps} />}
            {width > 44 && (
              <span className="clip-label">
                {dur.toFixed(1).replace('.', ',')}s{speedBadge(clip.speed)}
                {clip.origin === 'ai' ? ' · AI' : clip.origin === 'auto' ? ' · Tự động' : ''}
              </span>
            )}
            <div className="trim l" onPointerDown={(e) => onTrimDown(e, clip, 'start', start)} title="Kéo để cắt mép đầu" />
            <div className="trim r" onPointerDown={(e) => onTrimDown(e, clip, 'end', start)} title="Kéo để cắt mép cuối" />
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
  let acc = 0;
  const out: React.ReactNode[] = [];
  for (const c of clips) {
    const start = acc;
    const dur = clipDuration(c);
    acc += dur;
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
              useEditor.getState().commit('Xóa keyframe', (d) => removeManualKeyframe(d, c.id, k.t));
            }}
          />,
        );
      }
    }
  }
  return (
    <div className="kf-lane" style={{ position: 'absolute', left: 0, width: acc * pps, top, height: h }} data-testid="kf-lane">
      {out}
    </div>
  );
}

// ---------------- original audio lane ----------------

function AudioLane({ top, h, pps, view, muted }: LaneProps & { view: { left: number; width: number }; muted: boolean }) {
  const doc = useEditor((s) => s.doc);
  const selection = useEditor((s) => s.selection);
  const selected = new Set(selection?.kind === 'audio' ? selection.ids : []);
  const hasAudio = doc.source?.hasAudio;
  const clips = mainClips(doc);
  const order = clips.map((c) => c.id);
  let acc = 0;
  return (
    <div className="lane" style={{ position: 'absolute', left: 0, right: 0, top, height: h }} data-testid="audio-lane">
      {hasAudio &&
        clips.map((c) => {
          const start = acc;
          const dur = clipDuration(c);
          acc += dur;
          const left = start * pps;
          const width = Math.max(2, dur * pps);
          const visible = left + width >= view.left - 50 && left <= view.left + view.width + 50;
          return (
            <div
              key={c.id}
              className={`audio-clip ${muted || c.volume === 0 ? 'muted' : ''} ${selected.has(c.id) ? 'selected' : ''}`}
              style={{ left, width }}
              data-testid="audio-seg"
              data-id={c.id}
              onPointerDown={(e) => {
                if (e.button !== 0) return;
                e.stopPropagation();
                clickSelect('audio', c.id, order, mods(e));
              }}
              title="Âm thanh gốc của đoạn — bấm để chọn, Ctrl/Shift để chọn nhiều"
            >
              {visible && <ClipWave clip={c} left={left} width={width} height={h} view={view} pps={pps} />}
              {width > 60 && (c.volume !== 1 || c.speed !== 1) && (
                <span className="clip-label small-label">
                  {Math.round(c.volume * 100)}%{speedBadge(c.speed)}
                </span>
              )}
            </div>
          );
        })}
    </div>
  );
}

// ---------------- free lanes: added audio, images, subtitles ----------------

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
}: LaneProps & {
  kind: FreeKind;
  view: { left: number; width: number };
  snapOn: boolean;
  setSnapLine: (v: number | null) => void;
  snapCandidates: (exclude: Set<string>) => number[];
  dim: boolean;
}) {
  const doc = useEditor((s) => s.doc);
  const selection = useEditor((s) => s.selection);
  const assets = doc.assets;
  const runtimes = useAssets((s) => s.map);
  const list = items(doc, kind) as FreeItem[];
  const order = list.map((c) => c.id);
  const selected = new Set(selection?.kind === kind ? selection.ids : []);

  const startDrag = (e: React.PointerEvent, it: FreeItem, mode: 'move' | 'l' | 'r') => {
    if (e.button !== 0) return;
    e.stopPropagation();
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
    const st = useEditor.getState();
    const group = mode === 'move' ? st.selection?.ids ?? [it.id] : [it.id];
    const exclude = new Set(group);
    const base = st.doc;
    let moved = false;
    const groupStart = Math.min(...list.filter((c) => exclude.has(c.id)).map((c) => c.start));
    const groupEnd = Math.max(...list.filter((c) => exclude.has(c.id)).map(itemEnd));
    const onMove = (ev: PointerEvent) => {
      const dxPx = ev.clientX - x0;
      if (!moved && Math.abs(dxPx) < 3) return;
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
      useEditor.getState().liveUpdate(() => applyFreeDrag(base, kind, it, group, mode, dt));
    };
    const onUp = () => {
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      setSnapLine(null);
      if (moved) useEditor.getState().endGesture(mode === 'move' ? `Di chuyển ${group.length > 1 ? `${group.length} mục` : 'mục'}` : 'Cắt mép');
      else if (mode === 'move' && !m.ctrl && !m.shift) select(kind, [it.id]);
    };
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
  };

  return (
    <div className={`lane free-lane ${dim ? 'dim' : ''}`} style={{ position: 'absolute', left: 0, right: 0, top, height: h }} data-testid={`${kind}-lane`}>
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
            className={`free-item ${kind} ${selected.has(it.id) ? 'selected' : ''} ${missing ? 'missing' : ''}`}
            style={{ left, width }}
            onPointerDown={(e) => startDrag(e, it, 'move')}
            onDoubleClick={() => kind === 'subtitle' && window.dispatchEvent(new CustomEvent('pcgx:edit-cue', { detail: it.id }))}
            data-testid={`${kind}-item`}
            data-id={it.id}
            title={kind === 'subtitle' ? (it as SubtitleCue).text : asset?.name}
          >
            {kind === 'music' && visible && rt?.peaks && <MusicWave clip={it as AudioClip} peaks={rt.peaks} left={left} width={width} height={h} view={view} pps={pps} />}
            {kind === 'music' && <FadeMarks clip={it as AudioClip} pps={pps} h={h} />}
            {kind === 'image' && rt?.url && <img className="img-thumb" src={rt.url} alt="" draggable={false} />}
            <span className="free-label">
              {kind === 'subtitle' ? (it as SubtitleCue).text.replace(/\n/g, ' / ') : `${asset?.name ?? '?'}${missing ? ' (thiếu file)' : ''}`}
              {kind === 'music' ? speedBadge((it as AudioClip).speed) : ''}
            </span>
            <div className="trim l" onPointerDown={(e) => startDrag(e, it, 'l')} />
            <div className="trim r" onPointerDown={(e) => startDrag(e, it, 'r')} />
          </div>
        );
      })}
    </div>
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
function applyFreeDrag(base: ProjectDoc, kind: FreeKind, it: FreeItem, group: string[], mode: 'move' | 'l' | 'r', dt: number): ProjectDoc {
  if (mode === 'move') return moveItems(base, kind, group, dt);
  if (kind === 'music') {
    const a = it as AudioClip;
    const asset = base.assets.find((x) => x.id === a.assetId);
    const dur = asset?.duration ?? a.sourceEnd;
    return mode === 'l' ? trimAudioClip(base, a.id, 'start', a.sourceStart + dt * a.speed, dur) : trimAudioClip(base, a.id, 'end', a.sourceEnd + dt * a.speed, dur);
  }
  if (kind === 'image') {
    const im = it as ImageClip;
    return updateItems(base, 'image', [im.id], (c: ImageClip) =>
      mode === 'l'
        ? { ...c, start: Math.max(0, Math.min(im.start + im.duration - 0.2, im.start + dt)), duration: Math.max(0.2, im.duration - Math.max(-im.start, Math.min(im.duration - 0.2, dt))) }
        : { ...c, duration: Math.max(0.2, im.duration + dt) },
    );
  }
  const q = it as SubtitleCue;
  return updateItems(base, 'subtitle', [q.id], (c: SubtitleCue) =>
    mode === 'l' ? { ...c, start: Math.max(0, Math.min(q.end - 0.2, q.start + dt)) } : { ...c, end: Math.max(q.start + 0.2, q.end + dt) },
  );
}

