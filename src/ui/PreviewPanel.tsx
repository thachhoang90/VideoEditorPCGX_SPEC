import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Pause, Play, SkipBack, SkipForward, Crop, Film } from 'lucide-react';
import { useEditor } from '../state/store';
import { usePlayback } from '../state/playback';
import { engine } from '../media/player';
import { formatTime } from '../core/format';
import { timelineDuration } from '../core/timeline';
import { ASPECT_PRESETS, FREE_ASPECT_ID, SOURCE_ASPECT_ID } from '../config/aspects';
import { setAspectPreset, setFreeAspect } from '../state/actions';
import { CropOverlay } from './CropOverlay';
import { ImageOverlay } from './ImageOverlay';
import { SubtitleBox } from './SubtitleBox';
import { OverlayBoxes } from './OverlayBoxes';
import { GraphicsLayer } from './GraphicsLayer';

export function PreviewPanel() {
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [stage, setStage] = useState({ w: 0, h: 0 });
  const src = useEditor((s) => s.doc.source);
  const aspect = useEditor((s) => s.doc.aspect);
  const viewMode = useEditor((s) => s.viewMode);
  const ready = useEditor((s) => s.sourceStatus === 'ready');

  useLayoutEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setStage({ w: el.clientWidth - 24, h: el.clientHeight - 24 }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const ratio = viewMode === 'source' && src ? src.width / src.height : aspect.w / aspect.h;
  let boxW = Math.max(0, Math.min(stage.w, stage.h * ratio));
  let boxH = ratio > 0 ? boxW / ratio : 0;
  if (viewMode === 'source') {
    // leave room for the crop label above the box
    boxH = Math.min(boxH, stage.h - 20);
    boxW = boxH * ratio;
  }

  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    let w = Math.max(2, Math.round(boxW * dpr));
    let h = Math.max(2, Math.round(boxH * dpr));
    const cap = 1920;
    if (Math.max(w, h) > cap) {
      const k = cap / Math.max(w, h);
      w = Math.round(w * k);
      h = Math.round(h * k);
    }
    if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
    }
    engine.attachCanvas(c);
    engine.requestDraw();
  }, [boxW, boxH, viewMode, ready, aspect.w, aspect.h]);

  useEffect(() => () => engine.attachCanvas(null), []);

  return (
    <section className="center">
      <div className="preview-toolbar">
        <span className="muted small">Tỉ lệ</span>
        <div className="segmented" role="radiogroup" aria-label="Tỉ lệ khung">
          <button
            className={aspect.preset === SOURCE_ASPECT_ID ? 'on' : ''}
            onClick={() => setAspectPreset(SOURCE_ASPECT_ID)}
            data-testid="aspect-source"
            title={src ? `Giữ tỉ lệ của video gốc (${aspect.preset === SOURCE_ASPECT_ID ? `${aspect.w}:${aspect.h}` : `${src.width}×${src.height}`})` : 'Giữ tỉ lệ của video gốc'}
          >
            Gốc
          </button>
          {ASPECT_PRESETS.map((p) => (
            <button key={p.id} className={aspect.preset === p.id ? 'on' : ''} onClick={() => setAspectPreset(p.id)} data-testid={`aspect-${p.id}`}>
              {p.label}
            </button>
          ))}
          <button className={aspect.preset === FREE_ASPECT_ID ? 'on' : ''} onClick={() => setAspectPreset(FREE_ASPECT_ID)} data-testid="aspect-free">
            Tự do
          </button>
        </div>
        {aspect.preset === FREE_ASPECT_ID && <FreeAspectInputs w={aspect.w} h={aspect.h} />}
        <div className="grow" />
        <button
          className={`btn ${viewMode === 'source' ? 'primary' : ''}`}
          onClick={() => useEditor.setState({ viewMode: viewMode === 'source' ? 'output' : 'source' })}
          disabled={!src}
          data-testid="toggle-source-view"
          title="Hiện toàn bộ khung của video gốc, vùng cắt là hộp kéo được"
        >
          <Crop size={15} /> {viewMode === 'source' ? 'Xem khung đầu ra' : 'Xem khung gốc'}
        </button>
      </div>
      <div className="preview-stage" ref={stageRef}>
        {src ? (
          <div className="preview-box" style={{ width: boxW, height: boxH }}>
            <canvas ref={canvasRef} data-testid="preview-canvas" />
            {viewMode === 'output' && <GraphicsLayer boxW={boxW} boxH={boxH} />}
            {viewMode === 'source' && <CropOverlay boxW={boxW} boxH={boxH} />}
            {viewMode === 'output' && <OverlayBoxes boxW={boxW} boxH={boxH} />}
            {viewMode === 'output' && <ImageOverlay boxW={boxW} boxH={boxH} />}
            {viewMode === 'output' && <SubtitleBox boxW={boxW} boxH={boxH} />}
          </div>
        ) : (
          <div className="empty-stage">
            <div className="big-icon">
              <Film size={56} />
            </div>
            <div style={{ fontWeight: 600, color: 'var(--text-2)' }}>Chưa có video</div>
            <div className="hint">Nạp video ở cột trái hoặc kéo thả file vào cửa sổ. Khung giữ tỉ lệ gốc của video; chọn 9:16 (hoặc 3:4…) để chuyển video ngang thành video dọc, app tự đặt khung bám theo chủ thể.</div>
          </div>
        )}
      </div>
      <Transport />
    </section>
  );
}

function FreeAspectInputs({ w, h }: { w: number; h: number }) {
  const [dw, setDw] = useState(String(w));
  const [dh, setDh] = useState(String(h));
  useEffect(() => {
    setDw(String(Math.round(w * 100) / 100));
    setDh(String(Math.round(h * 100) / 100));
  }, [w, h]);
  const apply = () => {
    const a = Number(dw.replace(',', '.'));
    const b = Number(dh.replace(',', '.'));
    if (a > 0 && b > 0 && a / b >= 0.2 && a / b <= 5) setFreeAspect(a, b);
  };
  return (
    <div className="row" title="Nhập tỉ lệ W:H hoặc kéo mép hộp ở chế độ Xem khung gốc">
      <input type="text" style={{ width: 52 }} value={dw} onChange={(e) => setDw(e.target.value)} onBlur={apply} onKeyDown={(e) => e.key === 'Enter' && apply()} aria-label="W" />
      <span className="muted">:</span>
      <input type="text" style={{ width: 52 }} value={dh} onChange={(e) => setDh(e.target.value)} onBlur={apply} onKeyDown={(e) => e.key === 'Enter' && apply()} aria-label="H" />
    </div>
  );
}

function Transport() {
  const playing = usePlayback((s) => s.playing);
  const time = usePlayback((s) => s.time);
  const total = useEditor((s) => timelineDuration(s.doc));
  const fps = useEditor((s) => s.doc.source?.fps ?? 30);
  const ready = useEditor((s) => s.sourceStatus === 'ready');
  return (
    <div className="transport">
      <button className="btn ghost icon" onClick={() => engine.step(-1)} disabled={!ready} title="Lùi 1 khung (←)">
        <SkipBack size={16} />
      </button>
      <button className="btn icon primary" onClick={() => engine.toggle()} disabled={!ready} title="Phát/Dừng (Space)" data-testid="play">
        {playing ? <Pause size={16} /> : <Play size={16} />}
      </button>
      <button className="btn ghost icon" onClick={() => engine.step(1)} disabled={!ready} title="Tiến 1 khung (→)">
        <SkipForward size={16} />
      </button>
      <span className="timecode" data-testid="timecode">
        {formatTime(time, true, fps)} / {formatTime(total, true, fps)}
      </span>
    </div>
  );
}
