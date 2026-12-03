// Properties of the selection. One item: full editor. Several items: the
// controls apply to all of them at once (speed, volume, crop, zoom, …).
import { useEffect, useRef, useState } from 'react';
import { SlidersHorizontal, Info, Gauge, Music, Image as ImageIcon, Captions, Trash, Upload, Download, Sparkles, BringToFront, SendToBack, Film, RotateCcw, FlipHorizontal2, Link2, Sun, Contrast, Droplet } from 'lucide-react';
import { useEditor, select, toast, type Selection, type SelKind } from '../state/store';
import { usePlayback } from '../state/playback';
import { clampSpeed, clipDuration, isImageClip, mainClips, trimClip, updateClips } from '../core/timeline';
import { setClipCrop } from '../core/cropOps';
import { cropCenter } from '../core/crop';
import { formatTime } from '../core/format';
import { assetById, items, itemEnd, MAX_IMAGE_ROWS, resolveImageRows, setSubtitleStyle, shiftImageRows, subtitleStyle, updateItems } from '../core/tracks';
import type { AudioClip, Clip, ClipAdjust, ClipTransition, CropMode, ImageClip, SubtitleCue } from '../core/types';
import { defaultTransitionDur, TRANSITION_LABEL } from '../core/fx';
import { deleteSelected } from './editActions';
import { autoSubtitles, exportSrtFile, importSrtFile } from '../state/subtitleActions';

const MODES: Array<{ id: CropMode; label: string; hint: string }> = [
  { id: 'track', label: 'Theo chủ thể', hint: 'Khung tự bám khuôn mặt / người / vùng chuyển động (kết quả phân tích)' },
  { id: 'center', label: 'Giữa khung', hint: 'Cắt cố định ở giữa khung hình' },
  { id: 'manual', label: 'Thủ công', hint: 'Dùng keyframe bạn đặt bằng cách kéo hộp cắt ở chế độ Xem khung gốc' },
  { id: 'fit-blur', label: 'Vừa khung + nền mờ', hint: 'Giữ nguyên toàn bộ khung gốc, nền phía sau làm mờ' },
];

const SPEEDS = [0.5, 1, 1.5, 2, 3];
const NO_INTERVALS: Array<{ start: number; end: number }> = [];

type PTab = 'video' | 'audio' | 'image' | 'subtitle';

function tabFor(kind: SelKind): PTab {
  return kind === 'video' ? 'video' : kind === 'audio' || kind === 'music' ? 'audio' : kind === 'image' ? 'image' : 'subtitle';
}

const PTABS: Array<{ id: PTab; label: string; icon: React.ReactNode }> = [
  { id: 'video', label: 'Video', icon: <Film size={13} /> },
  { id: 'audio', label: 'Âm thanh', icon: <Music size={13} /> },
  { id: 'image', label: 'Ảnh', icon: <ImageIcon size={13} /> },
  { id: 'subtitle', label: 'Phụ đề', icon: <Captions size={13} /> },
];

/**
 * Properties panel with tabs (like CapCut): Video (scale, position, mirror,
 * frame mode, speed, colour), Âm thanh (volume, detached audio, added audio),
 * Ảnh (overlay pictures), Phụ đề (cue text + style). The tab follows the
 * selection; the user can switch freely.
 */
export function RightPanel() {
  const selection = useEditor((s) => s.selection);
  const playheadClipId = usePlayback((s) => s.clipId);
  const fallback = useEditor((s) => (s.selection ? null : mainClips(s.doc).find((c) => c.id === playheadClipId) ?? null));
  const [tab, setTab] = useState<PTab>('video');
  const selKey = selection ? `${selection.kind}:${selection.ids[0]}` : '';
  useEffect(() => {
    if (selection) setTab(tabFor(selection.kind));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selKey]);
  const clipIds = selection?.kind === 'video' || selection?.kind === 'audio' ? selection.ids : fallback ? [fallback.id] : [];
  const implicit = !selection && !!fallback;
  let body: React.ReactNode;
  if (tab === 'video') {
    body = clipIds.length ? <VideoEditor ids={clipIds} implicit={implicit} /> : <div className="hint">Chọn một hoặc nhiều đoạn trên làn Video (Ctrl/Shift+click hoặc kéo vùng trống) để chỉnh.</div>;
  } else if (tab === 'audio') {
    if (selection?.kind === 'music') body = <MusicEditor sel={selection} />;
    else if (clipIds.length) body = <AudioSegEditor ids={clipIds} />;
    else body = <div className="hint">Chọn một đoạn âm thanh gốc (làn Âm thanh gốc) hoặc âm thanh tải lên (làn Âm thanh thêm) để chỉnh âm lượng.</div>;
  } else if (tab === 'image') {
    body = selection?.kind === 'image' ? <ImageEditor sel={selection} /> : <div className="hint">Chọn một ảnh trên làn Ảnh để chỉnh vị trí, cỡ, độ đậm, lớp. Ảnh nằm trên làn Video thì chỉnh ở tab Video.</div>;
  } else {
    body = (
      <>
        {selection?.kind === 'subtitle' && <SubtitleEditor sel={selection} />}
        <SubtitleTools />
      </>
    );
  }
  return (
    <aside className="panel right" data-testid="clip-props">
      <div className="prop-tabs" role="tablist">
        {PTABS.map((t) => (
          <button key={t.id} role="tab" className={tab === t.id ? 'on' : ''} onClick={() => setTab(t.id)} data-testid={`prop-tab-${t.id}`} aria-selected={tab === t.id}>
            {t.icon} {t.label}
          </button>
        ))}
      </div>
      <div className="section">
        <h3>
          <SlidersHorizontal size={14} /> Thuộc tính
        </h3>
        {body}
      </div>
    </aside>
  );
}

/** Collapsible group of controls with an optional reset button (CapCut "Cơ bản", "Điều chỉnh"…). */
function PropSection({ title, children, onReset, testId }: { title: string; children: React.ReactNode; onReset?: () => void; testId?: string }) {
  const [open, setOpen] = useState(true);
  return (
    <div className="prop-section" data-testid={testId}>
      <div className="prop-section-head">
        <button className="btn ghost tiny" onClick={() => setOpen(!open)} aria-expanded={open}>
          {open ? '▾' : '▸'} {title}
        </button>
        <div className="grow" />
        {onReset && (
          <button className="btn ghost icon tiny" onClick={onReset} title="Đặt lại">
            <RotateCcw size={12} />
          </button>
        )}
      </div>
      {open && <div className="prop-section-body">{children}</div>}
    </div>
  );
}

// ---------------- shared controls ----------------

function SliderField(props: { label: string; min: number; max: number; step: number; value: number; onLive: (v: number) => void; commitLabel: string; testId?: string }) {
  return (
    <div className="field">
      <span className="field-label">{props.label}</span>
      <input
        type="range"
        min={props.min}
        max={props.max}
        step={props.step}
        value={props.value}
        data-testid={props.testId}
        onPointerDown={() => useEditor.getState().beginGesture()}
        onPointerUp={() => useEditor.getState().endGesture(props.commitLabel)}
        onKeyDown={() => useEditor.getState().beginGesture()}
        onKeyUp={() => useEditor.getState().endGesture(props.commitLabel)}
        onChange={(e) => {
          if (!useEditor.getState().gestureBase) useEditor.getState().beginGesture();
          props.onLive(Number(e.target.value));
        }}
        onBlur={() => useEditor.getState().endGesture(props.commitLabel)}
      />
    </div>
  );
}

function SpeedControl({ value, mixed, onCommit, note }: { value: number; mixed?: boolean; onCommit: (v: number, live: boolean) => void; note?: string }) {
  return (
    <div className="field">
      <span className="field-label row">
        <Gauge size={13} /> Tốc độ: {mixed ? 'khác nhau' : `${String(Math.round(value * 100) / 100).replace('.', ',')}×`}
      </span>
      <input
        type="range"
        min={Math.log(0.25)}
        max={Math.log(4)}
        step={0.01}
        value={Math.log(value)}
        data-testid="speed-slider"
        onPointerDown={() => useEditor.getState().beginGesture()}
        onPointerUp={() => useEditor.getState().endGesture('Đổi tốc độ')}
        onChange={(e) => {
          if (!useEditor.getState().gestureBase) useEditor.getState().beginGesture();
          onCommit(Math.round(Math.exp(Number(e.target.value)) * 100) / 100, true);
        }}
      />
      <div className="chips">
        {SPEEDS.map((s) => (
          <button key={s} className={`chip ${!mixed && Math.abs(value - s) < 0.001 ? 'on' : ''}`} onClick={() => onCommit(s, false)} data-testid={`speed-${s}`}>
            {String(s).replace('.', ',')}×
          </button>
        ))}
      </div>
      {note && <span className="hint">{note}</span>}
    </div>
  );
}

function TimeField({ label, value, fps, onCommit, testId }: { label: string; value: number; fps: number; onCommit: (v: number) => void; testId?: string }) {
  const [draft, setDraft] = useState(value.toFixed(2));
  useEffect(() => setDraft(value.toFixed(2)), [value]);
  const commit = () => {
    const v = parseTimeInput(draft);
    if (v === null) setDraft(value.toFixed(2));
    else if (Math.abs(v - value) > 1e-4) onCommit(v);
  };
  return (
    <div className="field grow">
      <span className="field-label" title={formatTime(value, true, fps)}>
        {label} (giây)
      </span>
      <input type="text" value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && commit()} data-testid={testId} />
    </div>
  );
}

/** Accepts "12.5", "12,5", "1:02.5", "1:02:03". */
export function parseTimeInput(s: string): number | null {
  const parts = s.trim().replace(',', '.').split(':');
  if (parts.some((p) => p === '' || isNaN(Number(p)))) return null;
  return parts.reduce((acc, p) => acc * 60 + Number(p), 0);
}

function same<T>(vals: T[]): boolean {
  return vals.every((v) => v === vals[0]);
}

function originLabel(o: Clip['origin']): string {
  return o === 'ai' ? 'Do AI chọn' : o === 'auto' ? 'Do thuật toán chọn' : 'Cắt tay';
}

// ---------------- video clips ----------------

const IMAGE_MODES: Array<{ id: CropMode; label: string; hint: string }> = [
  { id: 'fit-blur', label: 'Vừa khung + nền mờ', hint: 'Giữ trọn ảnh, nền phía sau làm mờ' },
  { id: 'center', label: 'Lấp đầy khung', hint: 'Phóng ảnh phủ kín khung dọc, cắt phần thừa ở giữa' },
  { id: 'manual', label: 'Lấp đầy, chọn vị trí', hint: 'Phủ kín khung, đặt vị trí bằng Vị trí X/Y' },
];

/** Number box that commits on blur / Enter. */
function NumBox({ value, onCommit, min, max, step = 1, suffix, testId, width = 64, disabled }: { value: number; onCommit: (v: number) => void; min: number; max: number; step?: number; suffix?: string; testId?: string; width?: number; disabled?: boolean }) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  const commit = () => {
    const v = Number(draft.replace(',', '.'));
    if (!Number.isFinite(v)) setDraft(String(value));
    else {
      const c = Math.min(max, Math.max(min, v));
      if (c !== value) onCommit(c);
      else setDraft(String(value));
    }
  };
  return (
    <span className="numbox">
      <input type="text" inputMode="decimal" style={{ width }} value={draft} disabled={disabled} onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && commit()} data-testid={testId} step={step} />
      {suffix && <span className="muted small">{suffix}</span>}
    </span>
  );
}

const ADJ: Array<{ key: keyof ClipAdjust; label: string; icon: React.ReactNode }> = [
  { key: 'brightness', label: 'Độ sáng', icon: <Sun size={12} /> },
  { key: 'contrast', label: 'Tương phản', icon: <Contrast size={12} /> },
  { key: 'saturation', label: 'Độ bão hòa', icon: <Droplet size={12} /> },
];
const NO_ADJ: ClipAdjust = { brightness: 1, contrast: 1, saturation: 1 };

function VideoEditor({ ids, implicit }: { ids: string[]; implicit?: boolean }) {
  const st = useEditor.getState;
  const fps = useEditor((s) => s.doc.source?.fps ?? 30);
  const all = useEditor((s) => mainClips(s.doc));
  const assets = useEditor((s) => s.doc.assets);
  const auto = useEditor((s) => s.analysis?.reframe?.keyframes);
  const wideAny = useEditor((s) => s.analysis?.reframe?.wideIntervals) ?? NO_INTERVALS;
  const clips = all.filter((c) => ids.includes(c.id));
  if (!clips.length) return <div className="hint">Không còn đoạn nào được chọn.</div>;
  const c0 = clips[0];
  const multi = clips.length > 1;
  const allImages = clips.every(isImageClip);
  const anyImage = clips.some(isImageClip);
  const idx = all.findIndex((c) => c.id === c0.id);
  const total = clips.reduce((a, c) => a + clipDuration(c), 0);
  const label = (s: string) => (multi ? `${s} (${clips.length} đoạn)` : s);
  const center = cropCenter(c0, c0.crop.mode === 'manual' ? c0.crop.keyframes[0]?.t ?? c0.sourceStart : c0.sourceStart, isImageClip(c0) ? [] : auto);
  const wide = clips.some((c) => !isImageClip(c) && wideAny.some((w) => w.start < c.sourceEnd && w.end > c.sourceStart));
  const live = (fn: (c: Clip) => Clip) => {
    if (!st().gestureBase) st().beginGesture();
    st().liveUpdate((d) => updateClips(d, ids, fn));
  };
  const commit = (l: string, fn: (c: Clip) => Clip) => st().commit(label(l), (d) => updateClips(d, ids, fn));
  const posFn = (x: number, y: number) => (c: Clip): Clip => ({ ...c, crop: { ...c.crop, mode: c.crop.mode === 'fit-blur' ? 'fit-blur' : 'manual', keyframes: [{ t: c.sourceStart, x, y }] } });
  const setPos = (x: number, y: number) => live(posFn(x, y));
  const fitBlur = c0.crop.mode === 'fit-blur';
  const adj = c0.adjust ?? NO_ADJ;
  const modes = allImages ? IMAGE_MODES : MODES;
  const asset = isImageClip(c0) && c0.assetId ? assets.find((a) => a.id === c0.assetId) : undefined;
  const resetBasic = () =>
    commit('Đặt lại thu phóng / vị trí', (c) => ({ ...c, flipH: undefined, crop: { mode: isImageClip(c) ? 'fit-blur' : 'track', zoom: 1, keyframes: [] } }));

  return (
    <div data-testid="video-editor">
      {implicit && <div className="hint" style={{ marginBottom: 8 }}>Đang hiển thị đoạn dưới kim phát. Bấm vào đoạn để chọn.</div>}
      <div className="row small muted" style={{ marginBottom: 8 }}>
        {multi ? (
          <span className="sel-badge">
            {clips.length} đoạn đã chọn · tổng {total.toFixed(1).replace('.', ',')} giây
          </span>
        ) : isImageClip(c0) ? (
          <span className="sel-badge">
            <ImageIcon size={12} /> Ảnh trên làn video · {asset?.name ?? '?'}
          </span>
        ) : (
          <>
            Đoạn #{idx + 1} · {originLabel(c0.origin)}
          </>
        )}
      </div>

      <PropSection title="Cơ bản" onReset={resetBasic} testId="sec-basic">
        <div className="field">
          <span className="field-label row">
            Tỷ lệ (thu phóng)
            <span className="grow" />
            <NumBox value={Math.round(c0.crop.zoom * 100)} min={100} max={400} suffix="%" testId="scale-input" onCommit={(v) => commit('Đổi tỷ lệ', (c) => ({ ...c, crop: { ...c.crop, zoom: v / 100 } }))} />
          </span>
          <input
            type="range"
            min={1}
            max={4}
            step={0.01}
            value={c0.crop.zoom}
            data-testid="scale-slider"
            onPointerDown={() => st().beginGesture()}
            onPointerUp={() => st().endGesture(label('Đổi tỷ lệ'))}
            onBlur={() => st().endGesture(label('Đổi tỷ lệ'))}
            onChange={(e) => live((c) => ({ ...c, crop: { ...c.crop, zoom: Number(e.target.value) } }))}
          />
        </div>
        <div className="field">
          <span className="field-label">Vị trí (0–100 %, 50 = giữa){multi ? ' — áp cho tất cả đoạn đã chọn' : ''}</span>
          {fitBlur ? (
            <span className="hint">Chế độ "Vừa khung + nền mờ" luôn đặt hình ở giữa. Đổi chế độ khung để chỉnh vị trí.</span>
          ) : (
            <>
              <div className="row">
                <span className="small muted" style={{ width: 14 }}>X</span>
                <input className="grow" type="range" min={0} max={1} step={0.005} value={center.x} data-testid="crop-x" onPointerDown={() => st().beginGesture()} onPointerUp={() => st().endGesture(label('Đặt vị trí khung'))} onChange={(e) => setPos(Number(e.target.value), center.y)} onBlur={() => st().endGesture(label('Đặt vị trí khung'))} />
                <NumBox value={Math.round(center.x * 100)} min={0} max={100} width={46} testId="pos-x" onCommit={(v) => commit('Đặt vị trí khung', posFn(v / 100, center.y))} />
              </div>
              <div className="row">
                <span className="small muted" style={{ width: 14 }}>Y</span>
                <input className="grow" type="range" min={0} max={1} step={0.005} value={center.y} data-testid="crop-y" onPointerDown={() => st().beginGesture()} onPointerUp={() => st().endGesture(label('Đặt vị trí khung'))} onChange={(e) => setPos(center.x, Number(e.target.value))} onBlur={() => st().endGesture(label('Đặt vị trí khung'))} />
                <NumBox value={Math.round(center.y * 100)} min={0} max={100} width={46} testId="pos-y" onCommit={(v) => commit('Đặt vị trí khung', posFn(center.x, v / 100))} />
              </div>
              <div className="row wrap align-row" title="Căn khung cắt">
                <button className="btn tiny" onClick={() => commit('Căn trái', posFn(0, center.y))} data-testid="align-left">⇤ Trái</button>
                <button className="btn tiny" onClick={() => commit('Căn giữa ngang', posFn(0.5, center.y))} data-testid="align-hcenter">Giữa ngang</button>
                <button className="btn tiny" onClick={() => commit('Căn phải', posFn(1, center.y))}>Phải ⇥</button>
                <button className="btn tiny" onClick={() => commit('Căn trên', posFn(center.x, 0))}>Trên</button>
                <button className="btn tiny" onClick={() => commit('Căn giữa dọc', posFn(center.x, 0.5))}>Giữa dọc</button>
                <button className="btn tiny" onClick={() => commit('Căn dưới', posFn(center.x, 1))}>Dưới</button>
              </div>
            </>
          )}
        </div>
        <label className="row" style={{ marginBottom: 4 }}>
          <input type="checkbox" checked={clips.every((c) => c.flipH)} onChange={(e) => commit(e.target.checked ? 'Lật ngang' : 'Bỏ lật ngang', (c) => ({ ...c, flipH: e.target.checked || undefined }))} data-testid="flip-h" />
          <FlipHorizontal2 size={13} /> Lật ngang (soi gương)
        </label>
      </PropSection>

      <PropSection title="Khung hình" testId="sec-frame">
        <div className="field">
          <span className="field-label">Chế độ khung</span>
          <select
            value={same(clips.map((c) => c.crop.mode)) ? c0.crop.mode : ''}
            onChange={(e) => {
              const mode = e.target.value as CropMode;
              if (mode) commit('Đổi chế độ khung', (c) => ({ ...c, crop: { ...c.crop, mode: isImageClip(c) && mode === 'track' ? 'center' : mode } }));
            }}
            data-testid="crop-mode"
          >
            {!same(clips.map((c) => c.crop.mode)) && <option value="">— khác nhau —</option>}
            {modes.map((m) => (
              <option key={m.id} value={m.id} title={m.hint}>
                {m.label}
              </option>
            ))}
          </select>
          <span className="hint">{modes.find((m) => m.id === c0.crop.mode)?.hint}</span>
        </div>
        {wide && !clips.every((c) => c.crop.mode === 'fit-blur') && (
          <div className="banner" style={{ borderRadius: 6, marginBottom: 10 }}>
            Có đoạn chứa hai người ở xa nhau trong thời gian dài, khung dọc không chứa đủ cả hai.
            <div style={{ marginTop: 6 }}>
              <button className="btn" onClick={() => commit('Chuyển sang Vừa khung + nền mờ', (c) => ({ ...c, crop: { ...c.crop, mode: 'fit-blur' } }))}>
                Dùng "Vừa khung + nền mờ"
              </button>
            </div>
          </div>
        )}
        {!multi && !isImageClip(c0) && (
          <div className="field">
            <span className="field-label">Keyframe thủ công</span>
            <div className="row">
              <span className="grow">{c0.crop.keyframes.length} keyframe</span>
              <button
                className="btn"
                disabled={c0.crop.keyframes.length === 0}
                onClick={() => st().commit('Xóa keyframe thủ công', (d) => setClipCrop(d, c0.id, { keyframes: [], mode: c0.crop.mode === 'manual' ? 'track' : c0.crop.mode }))}
              >
                Xóa hết
              </button>
            </div>
            <span className="hint">Bật "Xem khung gốc" rồi kéo hộp cắt để đặt khung theo thời gian (tạo keyframe tại kim phát).</span>
          </div>
        )}
      </PropSection>

      {!anyImage && (
        <PropSection title="Tốc độ" testId="sec-speed">
          <SpeedControl
            value={c0.speed}
            mixed={!same(clips.map((c) => c.speed))}
            note="Đổi tốc độ cả hình và âm thanh gốc của đoạn, giữ nguyên cao độ giọng."
            onCommit={(v, lv) => (lv ? st().liveUpdate((d) => updateClips(d, ids, { speed: clampSpeed(v) })) : st().commit(label('Đổi tốc độ'), (d) => updateClips(d, ids, { speed: clampSpeed(v) })))}
          />
        </PropSection>
      )}

      <PropSection title="Chuyển cảnh & hiệu ứng" testId="sec-fx" onReset={() => commit('Bỏ chuyển cảnh / hiệu ứng', (c) => ({ ...c, transitionIn: undefined, fx: undefined }))}>
        <div className="field">
          <span className="field-label">Chuyển cảnh vào đoạn (từ đoạn trước)</span>
          <div className="row">
            <select
              className="grow"
              value={same(clips.map((c) => c.transitionIn?.kind ?? '')) ? c0.transitionIn?.kind ?? '' : 'mixed'}
              data-testid="transition-kind"
              onChange={(e) => {
                const kind = e.target.value as ClipTransition['kind'] | '';
                if (e.target.value === 'mixed') return;
                commit(kind ? 'Đặt chuyển cảnh' : 'Bỏ chuyển cảnh', (c) => ({ ...c, transitionIn: kind ? { kind, dur: c.transitionIn?.dur ?? defaultTransitionDur(kind) } : undefined }));
              }}
            >
              {!same(clips.map((c) => c.transitionIn?.kind ?? '')) && <option value="mixed">— khác nhau —</option>}
              <option value="">Không (cắt thẳng)</option>
              {(Object.keys(TRANSITION_LABEL) as Array<ClipTransition['kind']>).map((k) => (
                <option key={k} value={k}>
                  {TRANSITION_LABEL[k]}
                </option>
              ))}
            </select>
            <NumBox
              value={Math.round((c0.transitionIn?.dur ?? 0.3) * 100) / 100}
              min={0.05}
              max={2}
              step={0.05}
              suffix="s"
              width={58}
              disabled={!c0.transitionIn}
              testId="transition-dur"
              onCommit={(v) => commit('Đổi độ dài chuyển cảnh', (c) => (c.transitionIn ? { ...c, transitionIn: { ...c.transitionIn, dur: v, auto: undefined } } : c))}
            />
          </div>
          <span className="hint">Morph cut làm mượt chỗ cắt của cùng một cảnh quay (người nói bị giật vị trí). Chuyển cảnh nằm trong đầu đoạn, không làm đổi thời lượng.</span>
        </div>
        <div className="field">
          <span className="field-label row">
            Zoom trong đoạn
            <span className="grow" />
            <NumBox value={Math.round((c0.fx?.zoomFrom ?? 1) * 100)} min={100} max={200} suffix="%" width={58} testId="fx-zoom-from" onCommit={(v) => commit('Đổi zoom đầu đoạn', (c) => fxPatch(c, { zoomFrom: v / 100 }))} />
            <span className="small muted">→</span>
            <NumBox value={Math.round((c0.fx?.zoomTo ?? 1) * 100)} min={100} max={200} suffix="%" width={58} testId="fx-zoom-to" onCommit={(v) => commit('Đổi zoom cuối đoạn', (c) => fxPatch(c, { zoomTo: v / 100 }))} />
          </span>
          <div className="row wrap align-row">
            <button className="btn tiny" onClick={() => commit('Zoom chậm vào', (c) => fxPatch(c, { zoomFrom: 1, zoomTo: 1.15 }))} data-testid="fx-slow-in">Zoom chậm vào</button>
            <button className="btn tiny" onClick={() => commit('Zoom chậm ra', (c) => fxPatch(c, { zoomFrom: 1.15, zoomTo: 1 }))}>Zoom chậm ra</button>
            <button className="btn tiny" onClick={() => commit('Zoom giật', (c) => fxPatch(c, { zoomFrom: 1.12, zoomTo: 1.12 }))}>Zoom giật 112%</button>
            <button className="btn tiny" onClick={() => commit('Bỏ zoom', (c) => fxPatch(c, { zoomFrom: 1, zoomTo: 1 }))}>Bỏ zoom</button>
          </div>
        </div>
        <SliderField
          label={`Rung nhẹ: ${(c0.fx?.shake ?? 0).toFixed(1).replace('.', ',')}% khung`}
          min={0}
          max={3}
          step={0.1}
          value={c0.fx?.shake ?? 0}
          testId="fx-shake"
          onLive={(v) => live((c) => fxPatch(c, { shake: v }))}
          commitLabel={label('Đổi độ rung')}
        />
      </PropSection>

      <PropSection title="Điều chỉnh màu" testId="sec-adjust" onReset={() => commit('Đặt lại màu', (c) => ({ ...c, adjust: undefined }))}>
        {ADJ.map((a) => (
          <div className="field" key={a.key}>
            <span className="field-label row">
              {a.icon} {a.label}: {Math.round((adj[a.key] - 1) * 100) > 0 ? '+' : ''}
              {Math.round((adj[a.key] - 1) * 100)}
            </span>
            <input
              type="range"
              min={0}
              max={2}
              step={0.01}
              value={adj[a.key]}
              data-testid={`adj-${a.key}`}
              onPointerDown={() => st().beginGesture()}
              onPointerUp={() => st().endGesture(label(`Đổi ${a.label.toLowerCase()}`))}
              onBlur={() => st().endGesture(label(`Đổi ${a.label.toLowerCase()}`))}
              onChange={(e) => live((c) => ({ ...c, adjust: cleanAdjust({ ...(c.adjust ?? NO_ADJ), [a.key]: Number(e.target.value) }) }))}
            />
          </div>
        ))}
      </PropSection>

      <PropSection title="Thông tin" testId="sec-info">
        {!multi && !isImageClip(c0) && (
          <>
            <div className="row">
              <TimeField label="Điểm vào" value={c0.sourceStart} fps={fps} onCommit={(v) => st().commit('Sửa điểm vào', (d) => trimClip(d, c0.id, 'start', v))} />
              <TimeField label="Điểm ra" value={c0.sourceEnd} fps={fps} onCommit={(v) => st().commit('Sửa điểm ra', (d) => trimClip(d, c0.id, 'end', v))} />
            </div>
            <div className="field">
              <span className="field-label">Thời lượng trên timeline</span>
              <span>{clipDuration(c0).toFixed(2).replace('.', ',')} giây · bắt đầu ở {c0.start.toFixed(2).replace('.', ',')} giây</span>
            </div>
          </>
        )}
        {!multi && isImageClip(c0) && (
          <div className="row">
            <TimeField label="Thời lượng" value={clipDuration(c0)} fps={fps} testId="image-clip-duration" onCommit={(v) => st().commit('Đổi thời lượng ảnh', (d) => trimClip(d, c0.id, 'end', Math.max(0.2, v)))} />
          </div>
        )}
        {!multi && c0.reason && (
          <div className="field">
            <span className="field-label row">
              <Info size={13} /> Lý do chọn đoạn
            </span>
            <div className="hint" style={{ color: 'var(--text-2)', userSelect: 'text' }} data-testid="clip-reason">
              {c0.reason}
            </div>
          </div>
        )}
      </PropSection>
      {!implicit && (
        <button className="btn" onClick={deleteSelected}>
          <Trash size={14} /> Xóa {multi ? `${clips.length} đoạn` : 'đoạn'}
        </button>
      )}
    </div>
  );
}

/** Change the zoom / shake of a clip; an effect that does nothing is removed. */
function fxPatch(c: Clip, patch: Partial<NonNullable<Clip['fx']>>): Clip {
  const fx = { zoomFrom: 1, zoomTo: 1, ...(c.fx ?? {}), ...patch, auto: undefined };
  if (!fx.shake) delete fx.shake;
  delete fx.auto;
  const none = Math.abs(fx.zoomFrom - 1) < 1e-3 && Math.abs(fx.zoomTo - 1) < 1e-3 && !fx.shake;
  return { ...c, fx: none ? undefined : fx };
}

function cleanAdjust(a: ClipAdjust): ClipAdjust | undefined {
  return Math.abs(a.brightness - 1) < 0.005 && Math.abs(a.contrast - 1) < 0.005 && Math.abs(a.saturation - 1) < 0.005 ? undefined : a;
}

// ---------------- original audio segments ----------------

function AudioSegEditor({ ids: idsIn }: { ids: string[] }) {
  const st = useEditor.getState;
  const allClips = useEditor((s) => mainClips(s.doc));
  const clips = allClips.filter((c) => idsIn.includes(c.id) && !isImageClip(c));
  const ids = clips.map((c) => c.id);
  const muted = useEditor((s) => !!s.doc.tracks.find((t) => t.kind === 'audio')?.muted);
  if (!clips.length) return <div className="hint">Không còn đoạn nào được chọn.</div>;
  const c0 = clips[0];
  const multi = clips.length > 1;
  const label = (s: string) => (multi ? `${s} (${clips.length} đoạn âm thanh)` : s);
  return (
    <div data-testid="audio-editor">
      <div className="row small" style={{ marginBottom: 8 }}>
        <span className="sel-badge">
          <Music size={12} /> Âm thanh gốc · {clips.length} đoạn
        </span>
      </div>
      {muted && <div className="banner" style={{ borderRadius: 6, marginBottom: 10 }}>Cả làn âm thanh gốc đang tắt tiếng (biểu tượng loa ở đầu làn).</div>}
      <SliderField
        label={`Âm lượng: ${same(clips.map((c) => c.volume)) ? `${Math.round(c0.volume * 100)}%` : 'khác nhau'}`}
        min={0}
        max={2}
        step={0.01}
        value={c0.volume}
        onLive={(v) => st().liveUpdate((d) => updateClips(d, ids, { volume: v }))}
        commitLabel={label('Đổi âm lượng')}
        testId="volume-slider"
      />
      <div className="row" style={{ marginBottom: 10 }}>
        <button className="btn" onClick={() => st().commit(label('Tắt tiếng'), (d) => updateClips(d, ids, { volume: 0 }))}>
          Tắt tiếng
        </button>
        <button className="btn" onClick={() => st().commit(label('Âm lượng 100%'), (d) => updateClips(d, ids, { volume: 1 }))}>
          100%
        </button>
      </div>
      <SpeedControl
        value={c0.speed}
        mixed={!same(clips.map((c) => c.speed))}
        note="Âm thanh gốc gắn với hình: đổi tốc độ áp cho cả đoạn (hình + tiếng) để không lệch tiếng. Âm thanh tải lên ở làn Âm thanh thêm có tốc độ riêng."
        onCommit={(v, live) => (live ? st().liveUpdate((d) => updateClips(d, ids, { speed: clampSpeed(v) })) : st().commit(label('Đổi tốc độ'), (d) => updateClips(d, ids, { speed: clampSpeed(v) })))}
      />
      <div className="field" data-testid="audio-offset-box">
        <span className="field-label row">
          <Link2 size={13} /> Vị trí âm thanh so với hình
        </span>
        <div className="row">
          <span className="grow small">
            {clips.some((c) => c.audioOffset)
              ? same(clips.map((c) => c.audioOffset ?? 0))
                ? `Lệch ${(c0.audioOffset ?? 0) > 0 ? '+' : ''}${(c0.audioOffset ?? 0).toFixed(2).replace('.', ',')} giây`
                : 'Lệch khác nhau'
              : 'Đi liền với hình'}
          </span>
          {!multi && <NumBox value={Math.round((c0.audioOffset ?? 0) * 100) / 100} min={-600} max={600} suffix="giây" width={56} testId="audio-offset" onCommit={(v) => st().commit('Đặt độ lệch âm thanh', (d) => updateClips(d, ids, { audioOffset: v || undefined }))} />}
        </div>
        <button className="btn small" disabled={!clips.some((c) => c.audioOffset)} onClick={() => st().commit(label('Gắn lại âm thanh với hình'), (d) => updateClips(d, ids, { audioOffset: undefined }))} data-testid="audio-reattach">
          Gắn lại với hình
        </button>
        <span className="hint">Kéo đoạn trên làn Âm thanh gốc sang trái/phải để tách tiếng khỏi hình (chỗ cũ thành khoảng lặng). Phụ đề đi theo tiếng.</span>
      </div>
      <button className="btn ghost small" onClick={() => select('video', ids)}>
        Chọn các đoạn hình tương ứng
      </button>
    </div>
  );
}

// ---------------- added audio ----------------

function MusicEditor({ sel }: { sel: Selection }) {
  const st = useEditor.getState;
  const doc = useEditor((s) => s.doc);
  const list = items(doc, 'music').filter((c) => sel.ids.includes(c.id));
  if (!list.length) return <div className="hint">Không còn mục nào được chọn.</div>;
  const c0 = list[0];
  const multi = list.length > 1;
  const asset = assetById(doc, c0.assetId);
  const upd = (patch: Partial<AudioClip> | ((c: AudioClip) => AudioClip), live: boolean, l: string) =>
    live ? st().liveUpdate((d) => updateItems(d, 'music', sel.ids, patch)) : st().commit(multi ? `${l} (${list.length} mục)` : l, (d) => updateItems(d, 'music', sel.ids, patch));
  return (
    <div data-testid="music-editor">
      <div className="row small" style={{ marginBottom: 8 }}>
        <span className="sel-badge">
          <Music size={12} /> {multi ? `${list.length} đoạn âm thanh thêm` : asset?.name ?? 'Âm thanh'}
        </span>
      </div>
      {!multi && (
        <div className="row">
          <TimeField label="Bắt đầu trên timeline" value={c0.start} fps={30} onCommit={(v) => upd({ start: Math.max(0, v) }, false, 'Đổi vị trí')} />
          <div className="field grow">
            <span className="field-label">Dài</span>
            <span>{(itemEnd(c0) - c0.start).toFixed(2).replace('.', ',')} giây</span>
          </div>
        </div>
      )}
      <SliderField
        label={`Âm lượng: ${same(list.map((c) => c.volume)) ? `${Math.round(c0.volume * 100)}%` : 'khác nhau'}`}
        min={0}
        max={2}
        step={0.01}
        value={c0.volume}
        onLive={(v) => upd({ volume: v }, true, 'Đổi âm lượng')}
        commitLabel="Đổi âm lượng"
        testId="volume-slider"
      />
      <SpeedControl value={c0.speed} mixed={!same(list.map((c) => c.speed))} note="Giữ nguyên cao độ." onCommit={(v, live) => upd({ speed: clampSpeed(v) }, live, 'Đổi tốc độ')} />
      <div className="row">
        <div className="field grow">
          <span className="field-label">Fade in (giây)</span>
          <input type="number" min={0} max={30} step={0.5} defaultValue={c0.fadeIn} key={`fi${c0.id}${c0.fadeIn}`} onBlur={(e) => upd({ fadeIn: Math.max(0, Number(e.target.value) || 0) }, false, 'Đổi fade in')} />
        </div>
        <div className="field grow">
          <span className="field-label">Fade out (giây)</span>
          <input type="number" min={0} max={30} step={0.5} defaultValue={c0.fadeOut} key={`fo${c0.id}${c0.fadeOut}`} onBlur={(e) => upd({ fadeOut: Math.max(0, Number(e.target.value) || 0) }, false, 'Đổi fade out')} />
        </div>
      </div>
      <button className="btn" onClick={deleteSelected}>
        <Trash size={14} /> Xóa
      </button>
    </div>
  );
}

// ---------------- images ----------------

function ImageEditor({ sel }: { sel: Selection }) {
  const st = useEditor.getState;
  const doc = useEditor((s) => s.doc);
  const list = items(doc, 'image').filter((c) => sel.ids.includes(c.id));
  if (!list.length) return <div className="hint">Không còn ảnh nào được chọn.</div>;
  const c0 = list[0];
  const multi = list.length > 1;
  const asset = assetById(doc, c0.assetId);
  const upd = (patch: Partial<ImageClip> | ((c: ImageClip) => ImageClip), live: boolean, l: string) =>
    live ? st().liveUpdate((d) => updateItems(d, 'image', sel.ids, patch)) : st().commit(multi ? `${l} (${list.length} ảnh)` : l, (d) => updateItems(d, 'image', sel.ids, patch));
  /** Timing changes: images that now overlap another one on their row move to a free row. */
  const updTime = (patch: Partial<ImageClip> | ((c: ImageClip) => ImageClip), l: string) =>
    st().commit(multi ? `${l} (${list.length} ảnh)` : l, (d) => resolveImageRows(updateItems(d, 'image', sel.ids, patch), sel.ids));
  const layer = (delta: 1 | -1) => {
    const before = items(st().doc, 'image').filter((c) => sel.ids.includes(c.id)).map((c) => c.row).join();
    st().commit(delta > 0 ? 'Đưa ảnh lên lớp trên' : 'Đưa ảnh xuống lớp dưới', (d) => shiftImageRows(d, sel.ids, delta));
    const after = items(st().doc, 'image').filter((c) => sel.ids.includes(c.id)).map((c) => c.row).join();
    if (before === after) toast('info', delta > 0 ? 'Không còn lớp trống phía trên ở thời điểm này.' : 'Lớp dưới đang có ảnh trùng thời gian (hoặc ảnh đã ở lớp dưới cùng).');
  };
  const total = mainClips(doc).reduce((a, c) => a + clipDuration(c), 0);
  const rows = items(doc, 'image').reduce((m, c) => Math.max(m, c.row + 1), 1);
  return (
    <div data-testid="image-editor">
      <div className="row small" style={{ marginBottom: 8 }}>
        <span className="sel-badge">
          <ImageIcon size={12} /> {multi ? `${list.length} ảnh` : asset?.name ?? 'Ảnh'}
        </span>
      </div>
      {!multi && (
        <div className="row">
          <TimeField label="Bắt đầu" value={c0.start} fps={30} onCommit={(v) => updTime({ start: Math.max(0, v) }, 'Đổi thời điểm ảnh')} />
          <TimeField label="Thời lượng" value={c0.duration} fps={30} onCommit={(v) => updTime({ duration: Math.max(0.2, v) }, 'Đổi thời lượng ảnh')} />
        </div>
      )}
      <div className="row wrap" style={{ marginBottom: 10 }}>
        <button className="btn small" onClick={() => updTime((c) => ({ ...c, start: 0, duration: Math.max(0.5, total) }), 'Ảnh hiện suốt video')}>
          Hiện suốt video
        </button>
        <button className="btn small" onClick={() => upd({ x: 0.5, y: 0.5, w: 1 }, false, 'Ảnh vừa khung')}>
          Vừa khung
        </button>
        <button className="btn small" onClick={() => upd({ x: 0.8, y: 0.1, w: 0.28 }, false, 'Ảnh góc trên phải')}>
          Góc trên phải
        </button>
      </div>
      <div className="field">
        <span className="field-label" data-testid="image-layer">
          Lớp: {multi ? `${Math.min(...list.map((c) => c.row)) + 1}–${Math.max(...list.map((c) => c.row)) + 1}` : c0.row + 1} / {rows} (lớp trên nằm đè lớp dưới)
        </span>
        <div className="row wrap">
          <button className="btn small" disabled={list.every((c) => c.row >= MAX_IMAGE_ROWS - 1)} onClick={() => layer(1)} data-testid="image-layer-up">
            <BringToFront size={13} /> Đưa lên lớp trên
          </button>
          <button className="btn small" disabled={list.every((c) => c.row <= 0)} onClick={() => layer(-1)} data-testid="image-layer-down">
            <SendToBack size={13} /> Đưa xuống lớp dưới
          </button>
        </div>
      </div>
      <SliderField label={`Kích thước: ${Math.round(c0.w * 100)}% bề ngang`} min={0.05} max={1.5} step={0.01} value={c0.w} onLive={(v) => upd({ w: v }, true, '')} commitLabel="Đổi kích thước ảnh" />
      <SliderField label={`Vị trí ngang: ${Math.round(c0.x * 100)}%`} min={0} max={1} step={0.005} value={c0.x} onLive={(v) => upd({ x: v }, true, '')} commitLabel="Đổi vị trí ảnh" />
      <SliderField label={`Vị trí dọc: ${Math.round(c0.y * 100)}%`} min={0} max={1} step={0.005} value={c0.y} onLive={(v) => upd({ y: v }, true, '')} commitLabel="Đổi vị trí ảnh" />
      <SliderField label={`Độ đậm: ${Math.round(c0.opacity * 100)}%`} min={0} max={1} step={0.01} value={c0.opacity} onLive={(v) => upd({ opacity: v }, true, '')} commitLabel="Đổi độ đậm ảnh" />
      <p className="hint">Có thể kéo ảnh và kéo góc để đổi cỡ ngay trên khung xem trước. Trên timeline, kéo ảnh lên/xuống để đổi lớp.</p>
      <button className="btn" onClick={deleteSelected}>
        <Trash size={14} /> Xóa
      </button>
    </div>
  );
}

// ---------------- subtitles ----------------

function SubtitleEditor({ sel }: { sel: Selection }) {
  const st = useEditor.getState;
  const doc = useEditor((s) => s.doc);
  const list = items(doc, 'subtitle').filter((c) => sel.ids.includes(c.id));
  const textRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const onEdit = (e: Event) => {
      if ((e as CustomEvent).detail && textRef.current) {
        textRef.current.focus();
        textRef.current.select();
      }
    };
    window.addEventListener('pcgx:edit-cue', onEdit);
    return () => window.removeEventListener('pcgx:edit-cue', onEdit);
  }, []);
  if (!list.length) return <div className="hint">Không còn phụ đề nào được chọn.</div>;
  const c0 = list[0];
  const multi = list.length > 1;
  const upd = (patch: Partial<SubtitleCue>, l: string) => st().commit(l, (d) => updateItems(d, 'subtitle', sel.ids, patch));
  return (
    <div data-testid="subtitle-editor">
      <div className="row small" style={{ marginBottom: 8 }}>
        <span className="sel-badge">
          <Captions size={12} /> {multi ? `${list.length} dòng phụ đề` : 'Phụ đề'}
        </span>
      </div>
      {!multi && (
        <>
          <div className="field">
            <span className="field-label">Nội dung (Enter để xuống dòng)</span>
            <textarea ref={textRef} rows={3} defaultValue={c0.text} key={c0.id + c0.text} onBlur={(e) => e.target.value !== c0.text && upd({ text: e.target.value }, 'Sửa phụ đề')} data-testid="cue-text" />
          </div>
          <div className="row">
            <TimeField label="Bắt đầu" value={c0.start} fps={30} onCommit={(v) => upd({ start: Math.max(0, Math.min(v, c0.end - 0.1)) }, 'Đổi thời điểm phụ đề')} />
            <TimeField label="Kết thúc" value={c0.end} fps={30} onCommit={(v) => upd({ end: Math.max(c0.start + 0.1, v) }, 'Đổi thời điểm phụ đề')} />
          </div>
        </>
      )}
      <button className="btn" onClick={deleteSelected}>
        <Trash size={14} /> Xóa {multi ? `${list.length} dòng` : 'dòng này'}
      </button>
    </div>
  );
}

/** Subtitle style + SRT import/export + auto subtitles (always reachable). */
function SubtitleTools({ compact }: { compact?: boolean }) {
  const doc = useEditor((s) => s.doc);
  const count = items(doc, 'subtitle').length;
  const style = subtitleStyle(doc);
  const burn = doc.exportSettings.burnSubtitles;
  const st = useEditor.getState;
  const fileRef = useRef<HTMLInputElement>(null);
  const setStyle = (patch: Parameters<typeof setSubtitleStyle>[1], live: boolean) =>
    live ? st().liveUpdate((d) => setSubtitleStyle(d, patch)) : st().commit('Đổi kiểu phụ đề', (d) => setSubtitleStyle(d, patch));
  if (compact && count === 0) {
    return (
      <div className="section">
        <h3>
          <Captions size={14} /> Phụ đề
        </h3>
        <div className="row wrap">
          <button className="btn small" onClick={() => void autoSubtitles()}>
            <Sparkles size={13} /> Tạo tự động AI
          </button>
          <button className="btn small" onClick={() => fileRef.current?.click()} data-testid="import-srt">
            <Upload size={13} /> Nhập .srt
          </button>
        </div>
        <input ref={fileRef} type="file" accept=".srt,text/plain" style={{ display: 'none' }} data-testid="srt-input" onChange={(e) => { const f = e.target.files?.[0]; if (f) void importSrtFile(f); e.target.value = ''; }} />
      </div>
    );
  }
  return (
    <div className={compact ? 'section' : ''} style={compact ? undefined : { marginTop: 14 }}>
      <h3>
        <Captions size={14} /> Phụ đề ({count} dòng)
      </h3>
      <div className="row wrap" style={{ marginBottom: 10 }}>
        <button className="btn small" onClick={() => fileRef.current?.click()} data-testid="import-srt">
          <Upload size={13} /> Nhập .srt
        </button>
        <button className="btn small" disabled={!count} onClick={() => void exportSrtFile()} data-testid="export-srt">
          <Download size={13} /> Xuất .srt
        </button>
      </div>
      <input ref={fileRef} type="file" accept=".srt,text/plain" style={{ display: 'none' }} data-testid="srt-input" onChange={(e) => { const f = e.target.files?.[0]; if (f) void importSrtFile(f); e.target.value = ''; }} />
      <label className="row" style={{ marginBottom: 8 }}>
        <input type="checkbox" checked={burn} onChange={(e) => st().commit('Đổi gắn phụ đề khi xuất', (d) => ({ ...d, exportSettings: { ...d.exportSettings, burnSubtitles: e.target.checked } }))} data-testid="burn-subs" /> Gắn phụ đề vào hình khi xuất
      </label>
      <SliderField label={`Cỡ chữ: ${Math.round(style.size * 1000) / 10}% chiều cao`} min={0.025} max={0.1} step={0.001} value={style.size} onLive={(v) => setStyle({ size: v }, true)} commitLabel="Đổi cỡ chữ phụ đề" />
      <SliderField label={`Vị trí dọc: ${Math.round(style.posY * 100)}%`} min={0.05} max={0.95} step={0.005} value={style.posY} onLive={(v) => setStyle({ posY: v }, true)} commitLabel="Đổi vị trí phụ đề" />
      <div className="row wrap" style={{ marginBottom: 8 }}>
        <label className="row small">
          <input type="checkbox" checked={style.outline} onChange={(e) => setStyle({ outline: e.target.checked }, false)} /> Viền chữ
        </label>
        <label className="row small">
          <input type="checkbox" checked={style.box} onChange={(e) => setStyle({ box: e.target.checked }, false)} /> Nền mờ sau chữ
        </label>
        <label className="row small">
          Màu <input type="color" value={style.color} onChange={(e) => setStyle({ color: e.target.value }, false)} style={{ width: 32, height: 22, padding: 0, border: 'none', background: 'none' }} />
        </label>
      </div>
      <div className="field">
        <span className="field-label">Số ký tự tối đa mỗi dòng (khi tạo tự động)</span>
        <input type="number" min={12} max={60} defaultValue={style.maxCharsPerLine} key={`mc${style.maxCharsPerLine}`} onBlur={(e) => setStyle({ maxCharsPerLine: Math.min(60, Math.max(12, Number(e.target.value) || 32)) }, false)} />
      </div>
      <p className="hint" style={{ marginBottom: 0 }}>Phụ đề tự đi theo lời nói khi bạn tách, xóa, cắt mép, kéo đổi chỗ, nhân bản hoặc đổi tốc độ đoạn video.</p>
    </div>
  );
}
