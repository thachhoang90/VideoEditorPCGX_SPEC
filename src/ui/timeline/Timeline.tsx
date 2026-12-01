import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Copy, Magnet, Scissors, Trash, ZoomIn, ZoomOut, Maximize2, Volume2, VolumeX, Film, Crop } from 'lucide-react';
import { useEditor } from '../../state/store';
import { usePlayback } from '../../state/playback';
import { engine } from '../../media/player';
import { clipDuration, clipEdges, mainClips, moveClip, snapTime, timelineDuration, trimClip } from '../../core/timeline';
import { removeManualKeyframe } from '../../core/cropOps';
import type { Clip } from '../../core/types';
import { hideTip, showTip } from '../tooltip';
import { deleteSelected, duplicateSelected, splitAtPlayhead } from '../editActions';
import { ClipThumbs, ClipWave } from './ClipMedia';

const RULER_H = 26;
const VIDEO_H = 58;
const KF_H = 18;
const AUDIO_H = 40;
const GAP = 6;
const SNAP_PX = 8;
const MIN_PPS = 0.02;
const MAX_PPS = 400;

export function Timeline() {
  const scrollRef = useRef<HTMLDivElement>(null);
  const pps = useEditor((s) => s.pxPerSec);
  const doc = useEditor((s) => s.doc);
  const hasSource = useEditor((s) => !!s.doc.source);
  const [view, setView] = useState({ left: 0, width: 800 });
  const [snapOn, setSnapOn] = useState(true);
  const [snapLine, setSnapLine] = useState<number | null>(null);
  const duration = timelineDuration(doc);
  const contentW = Math.max(view.width, duration * pps + 240);
  const audioTrack = doc.tracks.find((t) => t.kind === 'audio');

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

  // Fit the whole timeline when a new source is loaded.
  const srcKey = doc.source?.hash1mb;
  useEffect(() => {
    if (srcKey) fitToView();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [srcKey]);

  const fitToView = useCallback(() => {
    const el = scrollRef.current;
    const d = timelineDuration(useEditor.getState().doc);
    if (!el || d <= 0) return;
    const p = Math.min(MAX_PPS, Math.max(MIN_PPS, (el.clientWidth - 60) / d));
    useEditor.setState({ pxPerSec: p });
    el.scrollLeft = 0;
  }, []);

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

  // Ctrl + wheel zoom, plain wheel scrolls horizontally.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const rect = el.getBoundingClientRect();
        zoomAt(e.deltaY < 0 ? 1.2 : 1 / 1.2, e.clientX - rect.left);
      } else if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        e.preventDefault();
        el.scrollLeft += e.deltaY;
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomAt]);

  // Keep the playhead visible while playing.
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

  const timeFromClientX = (clientX: number) => {
    const el = scrollRef.current!;
    const rect = el.getBoundingClientRect();
    return Math.max(0, (clientX - rect.left + el.scrollLeft) / useEditor.getState().pxPerSec);
  };

  // ---- scrubbing on ruler / empty space ----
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

  const lanesTop = RULER_H;
  const videoTop = lanesTop + GAP;
  const kfTop = videoTop + VIDEO_H + 2;
  const audioTop = kfTop + KF_H + 4;
  const totalH = audioTop + AUDIO_H + 8;

  return (
    <section className="timeline" data-testid="timeline">
      <div className="timeline-toolbar">
        <button className="btn ghost" onClick={splitAtPlayhead} disabled={!hasSource} title="Tách tại kim phát (S)" data-testid="split">
          <Scissors size={15} /> Tách
        </button>
        <button className="btn ghost" onClick={deleteSelected} disabled={!hasSource} title="Xóa đoạn đang chọn và dồn khoảng trống (Delete)" data-testid="delete">
          <Trash size={15} /> Xóa
        </button>
        <button className="btn ghost" onClick={duplicateSelected} disabled={!hasSource} title="Nhân bản đoạn đang chọn (Ctrl+D)">
          <Copy size={15} /> Nhân bản
        </button>
        <button className={`btn ghost ${snapOn ? '' : 'muted'}`} onClick={() => setSnapOn(!snapOn)} title="Hút dính vào mép đoạn và kim phát">
          <Magnet size={15} color={snapOn ? 'var(--accent)' : undefined} /> Hút dính
        </button>
        <div className="grow" />
        <span className="muted small">{mainClips(doc).length} đoạn · {duration.toFixed(1).replace('.', ',')} giây</span>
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
        <div className="track-headers">
          <div className="track-header" style={{ height: VIDEO_H, marginTop: GAP }}>
            <Film size={13} /> Video
          </div>
          <div className="track-header" style={{ height: KF_H, marginTop: 2 }}>
            <Crop size={12} /> Khung
          </div>
          <div className="track-header" style={{ height: AUDIO_H, marginTop: 4 }}>
            <button
              className="btn ghost icon"
              style={{ width: 22, height: 22 }}
              onClick={() =>
                useEditor.getState().commit(audioTrack?.muted ? 'Bật tiếng' : 'Tắt tiếng', (d) => ({
                  ...d,
                  tracks: d.tracks.map((t) => (t.kind === 'audio' ? { ...t, muted: !t.muted } : t)),
                }))
              }
              title={audioTrack?.muted ? 'Bật tiếng track' : 'Tắt tiếng track'}
            >
              {audioTrack?.muted ? <VolumeX size={13} /> : <Volume2 size={13} />}
            </button>
            Âm thanh
          </div>
        </div>
        <div className="timeline-scroll" ref={scrollRef}>
          <div className="timeline-content" style={{ width: contentW, height: totalH }}>
            <Ruler view={view} pps={pps} contentW={contentW} onPointerDown={scrub} />
            <div style={{ position: 'absolute', left: 0, right: 0, top: RULER_H, bottom: 0 }} onPointerDown={(e) => {
              if (e.target === e.currentTarget) {
                useEditor.setState({ selectedClipId: null });
                scrub(e);
              }
            }} />
            <VideoLane top={videoTop} pps={pps} view={view} snapOn={snapOn} setSnapLine={setSnapLine} timeFromClientX={timeFromClientX} />
            <KeyframeLane top={kfTop} pps={pps} />
            <AudioLane top={audioTop} pps={pps} view={view} muted={!!audioTrack?.muted} />
            <Playhead pps={pps} />
            {snapLine !== null && <div className="snap-line" style={{ left: snapLine * pps }} />}
          </div>
        </div>
      </div>
    </section>
  );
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
  pps: number;
}

function VideoLane({
  top,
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
  const selected = useEditor((s) => s.selectedClipId);
  const clips = mainClips(doc);
  const [drag, setDrag] = useState<{ id: string; dx: number; dropIndex: number } | null>(null);

  let acc = 0;
  const positions = clips.map((c) => {
    const p = { clip: c, start: acc, dur: clipDuration(c) };
    acc += p.dur;
    return p;
  });

  const onClipPointerDown = (e: React.PointerEvent, clip: Clip, start: number) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    useEditor.setState({ selectedClipId: clip.id });
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const x0 = e.clientX;
    let moved = false;
    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - x0;
      if (!moved && Math.abs(dx) < 4) return;
      moved = true;
      // drop index: compare pointer time with clip midpoints
      const t = timeFromClientX(ev.clientX);
      let idx = 0;
      for (const p of positions) {
        if (p.clip.id === clip.id) continue;
        if (t > p.start + p.dur / 2) idx++;
      }
      setDrag({ id: clip.id, dx, dropIndex: idx });
    };
    const onUp = () => {
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      setDrag((d) => {
        if (d && moved) {
          const from = clips.findIndex((c) => c.id === clip.id);
          if (d.dropIndex !== from) useEditor.getState().commit('Đổi thứ tự đoạn', (doc2) => moveClip(doc2, clip.id, d.dropIndex));
        }
        return null;
      });
      if (!moved) {
        // plain click: nothing else (selection already set)
        void start;
      }
    };
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
  };

  const onTrimDown = (e: React.PointerEvent, clip: Clip, edge: 'start' | 'end', clipStart: number) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    engine.pause();
    useEditor.setState({ selectedClipId: clip.id });
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const x0 = e.clientX;
    const st = useEditor.getState();
    st.beginGesture();
    const orig = { s: clip.sourceStart, e: clip.sourceEnd };
    const edgesBefore = clipEdges(st.doc).filter((x) => x <= clipStart + 1e-6);
    const onMove = (ev: PointerEvent) => {
      const dt = (ev.clientX - x0) / useEditor.getState().pxPerSec;
      const ph = usePlayback.getState().time;
      const thr = SNAP_PX / useEditor.getState().pxPerSec;
      let snapped: number | null = null;
      if (edge === 'start') {
        let ns = orig.s + dt;
        const visual = clipStart + dt;
        if (snapOn && Math.abs(visual - ph) <= thr) {
          ns = orig.s + (ph - clipStart);
          snapped = ph;
        }
        useEditor.getState().liveUpdate((d) => trimClip(d, clip.id, 'start', ns));
      } else {
        let edgeT = clipStart + (orig.e - orig.s) + dt;
        if (snapOn) {
          const s = snapTime(edgeT, [ph, ...edgesBefore], thr);
          if (s.snapped) {
            edgeT = s.t;
            snapped = s.t;
          }
        }
        useEditor.getState().liveUpdate((d) => trimClip(d, clip.id, 'end', orig.s + (edgeT - clipStart)));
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

  const dropX = drag ? dropMarkerX(positions, drag, pps) : null;

  return (
    <div className="lane" style={{ position: 'absolute', left: 0, right: 0, top, height: VIDEO_H, marginTop: 0 }} data-testid="video-lane">
      {positions.map(({ clip, start, dur }) => {
        const left = start * pps;
        const width = Math.max(2, dur * pps);
        const isDrag = drag?.id === clip.id;
        const visible = left + width >= view.left - 50 && left <= view.left + view.width + 50;
        return (
          <div
            key={clip.id}
            className={`clip ${clip.origin === 'ai' ? 'ai' : clip.origin === 'auto' ? 'auto' : ''} ${selected === clip.id ? 'selected' : ''} ${isDrag ? 'dragging' : ''}`}
            style={{ left: left + (isDrag ? drag!.dx : 0), width }}
            onPointerDown={(e) => onClipPointerDown(e, clip, start)}
            onMouseMove={(e) => clip.reason && showTip(e, clip.reason)}
            onMouseLeave={hideTip}
            data-testid="clip"
            data-origin={clip.origin}
          >
            {visible && <ClipThumbs clip={clip} left={left} width={width} height={VIDEO_H} view={view} pps={pps} />}
            {width > 50 && (
              <span className="clip-label">
                {dur.toFixed(1).replace('.', ',')}s{clip.origin === 'ai' ? ' · AI' : clip.origin === 'auto' ? ' · Tự động' : ''}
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

function dropMarkerX(positions: Array<{ clip: Clip; start: number; dur: number }>, drag: { id: string; dropIndex: number }, pps: number): number {
  const others = positions.filter((p) => p.clip.id !== drag.id);
  let t = 0;
  for (let i = 0; i < drag.dropIndex && i < others.length; i++) t += others[i].dur;
  // marker shown in the layout without the dragged clip
  return t * pps;
}

function KeyframeLane({ top, pps }: LaneProps) {
  const doc = useEditor((s) => s.doc);
  const reframe = useEditor((s) => s.analysis?.reframe);
  const clips = mainClips(doc);
  let acc = 0;
  const items: React.ReactNode[] = [];
  for (const c of clips) {
    const start = acc;
    const dur = clipDuration(c);
    acc += dur;
    const toX = (t: number) => (start + (t - c.sourceStart)) * pps;
    if (reframe) {
      for (const w of reframe.wideIntervals) {
        const a = Math.max(w.start, c.sourceStart);
        const b = Math.min(w.end, c.sourceEnd);
        if (b > a) items.push(<div key={`w${c.id}${w.start}`} className="wide-band" style={{ left: toX(a), width: (b - a) * pps }} title="Hai người ở xa nhau" />);
      }
    }
    if (c.crop.mode === 'track' && reframe && pps >= 2) {
      let last = -1e9;
      for (const k of reframe.keyframes) {
        if (k.t < c.sourceStart || k.t > c.sourceEnd) continue;
        const x = toX(k.t);
        if (x - last < 6) continue;
        last = x;
        items.push(<div key={`a${c.id}${k.t}`} className="kf auto" style={{ left: x }} />);
      }
    }
    if (c.crop.mode === 'manual') {
      for (const k of c.crop.keyframes) {
        if (k.t < c.sourceStart - 1e-6 || k.t > c.sourceEnd + 1e-6) continue;
        items.push(
          <div
            key={`m${c.id}${k.t}`}
            className="kf"
            style={{ left: toX(k.t) }}
            title="Keyframe thủ công — bấm để nhảy tới, chuột phải để xóa"
            onPointerDown={(e) => {
              e.stopPropagation();
              engine.seek(start + (k.t - c.sourceStart));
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
    <div className="kf-lane" style={{ position: 'absolute', left: 0, width: acc * pps, top, height: KF_H }} data-testid="kf-lane">
      {items}
    </div>
  );
}

function AudioLane({ top, pps, view, muted }: LaneProps & { view: { left: number; width: number }; muted: boolean }) {
  const doc = useEditor((s) => s.doc);
  const hasAudio = doc.source?.hasAudio;
  const clips = mainClips(doc);
  let acc = 0;
  return (
    <div className="lane" style={{ position: 'absolute', left: 0, right: 0, top, height: AUDIO_H, marginTop: 0 }} data-testid="audio-lane">
      {hasAudio &&
        clips.map((c) => {
          const start = acc;
          const dur = clipDuration(c);
          acc += dur;
          const left = start * pps;
          const width = Math.max(2, dur * pps);
          const visible = left + width >= view.left - 50 && left <= view.left + view.width + 50;
          return (
            <div key={c.id} className={`audio-clip ${muted ? 'muted' : ''}`} style={{ left, width }}>
              {visible && <ClipWave clip={c} left={left} width={width} height={AUDIO_H} view={view} pps={pps} />}
            </div>
          );
        })}
    </div>
  );
}
