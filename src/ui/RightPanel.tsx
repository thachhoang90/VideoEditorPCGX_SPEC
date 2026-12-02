// Properties of the selection. One item: full editor. Several items: the
// controls apply to all of them at once (speed, volume, crop, zoom, …).
import { useEffect, useRef, useState } from 'react';
import { SlidersHorizontal, Info, Gauge, Music, Image as ImageIcon, Captions, Trash, Upload, Download, Sparkles, BringToFront, SendToBack } from 'lucide-react';
import { useEditor, select, toast, type Selection } from '../state/store';
import { usePlayback } from '../state/playback';
import { clampSpeed, clipDuration, mainClips, trimClip, updateClips } from '../core/timeline';
import { setClipCrop } from '../core/cropOps';
import { cropCenter } from '../core/crop';
import { formatTime } from '../core/format';
import { assetById, items, itemEnd, MAX_IMAGE_ROWS, resolveImageRows, setSubtitleStyle, shiftImageRows, subtitleStyle, updateItems } from '../core/tracks';
import type { AudioClip, Clip, CropMode, ImageClip, SubtitleCue } from '../core/types';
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

export function RightPanel() {
  const selection = useEditor((s) => s.selection);
  const playheadClipId = usePlayback((s) => s.clipId);
  const fallback = useEditor((s) => (s.selection ? null : mainClips(s.doc).find((c) => c.id === playheadClipId) ?? null));
  let body: React.ReactNode;
  if (!selection) {
    body = fallback ? <VideoEditor ids={[fallback.id]} implicit /> : <div className="hint">Chọn một hoặc nhiều đoạn trên timeline (Ctrl/Shift+click hoặc kéo vùng trống) để chỉnh.</div>;
  } else if (selection.kind === 'video') body = <VideoEditor ids={selection.ids} />;
  else if (selection.kind === 'audio') body = <AudioSegEditor ids={selection.ids} />;
  else if (selection.kind === 'music') body = <MusicEditor sel={selection} />;
  else if (selection.kind === 'image') body = <ImageEditor sel={selection} />;
  else body = <SubtitleEditor sel={selection} />;
  return (
    <aside className="panel right" data-testid="clip-props">
      <div className="section">
        <h3>
          <SlidersHorizontal size={14} /> Thuộc tính
        </h3>
        {body}
      </div>
      {selection?.kind !== 'subtitle' && <SubtitleTools compact />}
    </aside>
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

function VideoEditor({ ids, implicit }: { ids: string[]; implicit?: boolean }) {
  const st = useEditor.getState;
  const fps = useEditor((s) => s.doc.source?.fps ?? 30);
  const all = useEditor((s) => mainClips(s.doc));
  const auto = useEditor((s) => s.analysis?.reframe?.keyframes);
  const wideAny = useEditor((s) => s.analysis?.reframe?.wideIntervals) ?? NO_INTERVALS;
  const clips = all.filter((c) => ids.includes(c.id));
  if (!clips.length) return <div className="hint">Không còn đoạn nào được chọn.</div>;
  const c0 = clips[0];
  const multi = clips.length > 1;
  const idx = all.findIndex((c) => c.id === c0.id);
  const total = clips.reduce((a, c) => a + clipDuration(c), 0);
  const label = (s: string) => (multi ? `${s} (${clips.length} đoạn)` : s);
  const center = cropCenter(c0, c0.crop.mode === 'manual' ? c0.crop.keyframes[0]?.t ?? c0.sourceStart : c0.sourceStart, auto);
  const wide = clips.some((c) => wideAny.some((w) => w.start < c.sourceEnd && w.end > c.sourceStart));
  const setPos = (x: number, y: number) => {
    if (!st().gestureBase) st().beginGesture();
    st().liveUpdate((d) => updateClips(d, ids, (c) => ({ ...c, crop: { ...c.crop, mode: c.crop.mode === 'fit-blur' ? 'fit-blur' : 'manual', keyframes: [{ t: c.sourceStart, x, y }] } })));
  };

  return (
    <div data-testid="video-editor">
      {implicit && <div className="hint" style={{ marginBottom: 8 }}>Đang hiển thị đoạn dưới kim phát. Bấm vào đoạn để chọn.</div>}
      <div className="row small muted" style={{ marginBottom: 8 }}>
        {multi ? (
          <span className="sel-badge">
            {clips.length} đoạn đã chọn · tổng {total.toFixed(1).replace('.', ',')} giây
          </span>
        ) : (
          <>
            Đoạn #{idx + 1} · {originLabel(c0.origin)}
          </>
        )}
      </div>
      {!multi && (
        <>
          <div className="row">
            <TimeField label="Điểm vào" value={c0.sourceStart} fps={fps} onCommit={(v) => st().commit('Sửa điểm vào', (d) => trimClip(d, c0.id, 'start', v))} />
            <TimeField label="Điểm ra" value={c0.sourceEnd} fps={fps} onCommit={(v) => st().commit('Sửa điểm ra', (d) => trimClip(d, c0.id, 'end', v))} />
          </div>
          <div className="field">
            <span className="field-label">Thời lượng trên timeline</span>
            <span>{clipDuration(c0).toFixed(2).replace('.', ',')} giây</span>
          </div>
        </>
      )}
      <SpeedControl
        value={c0.speed}
        mixed={!same(clips.map((c) => c.speed))}
        note="Đổi tốc độ cả hình và âm thanh gốc của đoạn, giữ nguyên cao độ giọng."
        onCommit={(v, live) => (live ? st().liveUpdate((d) => updateClips(d, ids, { speed: clampSpeed(v) })) : st().commit(label('Đổi tốc độ'), (d) => updateClips(d, ids, { speed: clampSpeed(v) })))}
      />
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
      <div className="field">
        <span className="field-label">Chế độ khung</span>
        <select
          value={same(clips.map((c) => c.crop.mode)) ? c0.crop.mode : ''}
          onChange={(e) => {
            const mode = e.target.value as CropMode;
            if (mode) st().commit(label('Đổi chế độ khung'), (d) => updateClips(d, ids, (c) => ({ ...c, crop: { ...c.crop, mode } })));
          }}
          data-testid="crop-mode"
        >
          {!same(clips.map((c) => c.crop.mode)) && <option value="">— khác nhau —</option>}
          {MODES.map((m) => (
            <option key={m.id} value={m.id} title={m.hint}>
              {m.label}
            </option>
          ))}
        </select>
        <span className="hint">{MODES.find((m) => m.id === c0.crop.mode)?.hint}</span>
      </div>
      {wide && !clips.every((c) => c.crop.mode === 'fit-blur') && (
        <div className="banner" style={{ borderRadius: 6, marginBottom: 10 }}>
          Có đoạn chứa hai người ở xa nhau trong thời gian dài, khung dọc không chứa đủ cả hai.
          <div style={{ marginTop: 6 }}>
            <button className="btn" onClick={() => st().commit(label('Chuyển sang Vừa khung + nền mờ'), (d) => updateClips(d, ids, (c) => ({ ...c, crop: { ...c.crop, mode: 'fit-blur' } })))}>
              Dùng "Vừa khung + nền mờ"
            </button>
          </div>
        </div>
      )}
      <SliderField
        label={`Mức zoom: ${same(clips.map((c) => c.crop.zoom)) ? `${c0.crop.zoom.toFixed(2).replace('.', ',')}×` : 'khác nhau'}`}
        min={1}
        max={4}
        step={0.01}
        value={c0.crop.zoom}
        onLive={(v) => st().liveUpdate((d) => updateClips(d, ids, (c) => ({ ...c, crop: { ...c.crop, zoom: v } })))}
        commitLabel={label('Đổi mức zoom')}
      />
      {c0.crop.mode !== 'fit-blur' && (
        <div className="field">
          <span className="field-label">Vị trí khung cắt (cố định){multi ? ' — áp cho tất cả đoạn đã chọn' : ''}</span>
          <div className="row">
            <span className="small muted" style={{ width: 34 }}>Ngang</span>
            <input
              className="grow"
              type="range"
              min={0}
              max={1}
              step={0.005}
              value={center.x}
              data-testid="crop-x"
              onPointerDown={() => st().beginGesture()}
              onPointerUp={() => st().endGesture(label('Đặt vị trí khung'))}
              onChange={(e) => setPos(Number(e.target.value), center.y)}
              onBlur={() => st().endGesture(label('Đặt vị trí khung'))}
            />
          </div>
          <div className="row">
            <span className="small muted" style={{ width: 34 }}>Dọc</span>
            <input
              className="grow"
              type="range"
              min={0}
              max={1}
              step={0.005}
              value={center.y}
              onPointerDown={() => st().beginGesture()}
              onPointerUp={() => st().endGesture(label('Đặt vị trí khung'))}
              onChange={(e) => setPos(center.x, Number(e.target.value))}
              onBlur={() => st().endGesture(label('Đặt vị trí khung'))}
            />
          </div>
          <span className="hint">
            Hoặc bật "Xem khung gốc" rồi kéo hộp cắt{multi ? ': vị trí mới áp cho cả nhóm đang chọn' : ' (tạo keyframe tại kim phát)'}. Chọn "Theo chủ thể" để quay lại khung tự động.
          </span>
        </div>
      )}
      {!multi && (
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
      {!implicit && (
        <button className="btn" onClick={deleteSelected}>
          <Trash size={14} /> Xóa {multi ? `${clips.length} đoạn` : 'đoạn'}
        </button>
      )}
    </div>
  );
}

// ---------------- original audio segments ----------------

function AudioSegEditor({ ids }: { ids: string[] }) {
  const st = useEditor.getState;
  const allClips = useEditor((s) => mainClips(s.doc));
  const clips = allClips.filter((c) => ids.includes(c.id));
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
      <SubtitleTools />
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
