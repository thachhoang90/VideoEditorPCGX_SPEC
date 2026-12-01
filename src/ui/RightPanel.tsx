import { useEffect, useState } from 'react';
import { SlidersHorizontal, Info } from 'lucide-react';
import { useEditor } from '../state/store';
import { clipDuration, mainClips, trimClip, updateClip } from '../core/timeline';
import { setClipCrop, setClipMode } from '../core/cropOps';
import { formatTime } from '../core/format';
import type { Clip, CropMode } from '../core/types';
import { usePlayback } from '../state/playback';

const MODES: Array<{ id: CropMode; label: string; hint: string }> = [
  { id: 'track', label: 'Theo chủ thể', hint: 'Khung tự bám khuôn mặt / người / vùng chuyển động (kết quả phân tích)' },
  { id: 'center', label: 'Giữa khung', hint: 'Cắt cố định ở giữa khung hình' },
  { id: 'manual', label: 'Thủ công', hint: 'Dùng keyframe bạn đặt bằng cách kéo hộp cắt ở chế độ Xem khung gốc' },
  { id: 'fit-blur', label: 'Vừa khung + nền mờ', hint: 'Giữ nguyên toàn bộ khung gốc, nền phía sau làm mờ' },
];

export function RightPanel() {
  const selectedId = useEditor((s) => s.selectedClipId);
  const playheadClipId = usePlayback((s) => s.clipId);
  const clip = useEditor((s) => {
    const clips = mainClips(s.doc);
    return clips.find((c) => c.id === selectedId) ?? null;
  });
  const fallback = useEditor((s) => (selectedId ? null : mainClips(s.doc).find((c) => c.id === playheadClipId) ?? null));
  const shown = clip ?? fallback;
  return (
    <aside className="panel right" data-testid="clip-props">
      <div className="section">
        <h3>
          <SlidersHorizontal size={14} /> Thuộc tính đoạn
        </h3>
        {!shown ? (
          <div className="hint">Chọn một đoạn trên timeline để chỉnh điểm vào/ra, âm lượng và khung cắt.</div>
        ) : (
          <ClipEditor clip={shown} selected={!!clip} />
        )}
      </div>
    </aside>
  );
}

function ClipEditor({ clip, selected }: { clip: Clip; selected: boolean }) {
  const st = useEditor.getState;
  const fps = useEditor((s) => s.doc.source?.fps ?? 30);
  const wide = useEditor((s) =>
    (s.analysis?.reframe?.wideIntervals ?? []).some((w) => w.start < clip.sourceEnd && w.end > clip.sourceStart),
  );
  const index = useEditor((s) => mainClips(s.doc).findIndex((c) => c.id === clip.id));
  return (
    <div>
      {!selected && <div className="hint" style={{ marginBottom: 8 }}>Đang hiển thị đoạn dưới kim phát. Bấm vào đoạn để chọn.</div>}
      <div className="row small muted" style={{ marginBottom: 8 }}>
        Đoạn #{index + 1} · {originLabel(clip.origin)}
      </div>
      <div className="row">
        <TimeField
          label="Điểm vào"
          value={clip.sourceStart}
          fps={fps}
          onCommit={(v) => st().commit('Sửa điểm vào', (d) => trimClip(d, clip.id, 'start', v))}
        />
        <TimeField label="Điểm ra" value={clip.sourceEnd} fps={fps} onCommit={(v) => st().commit('Sửa điểm ra', (d) => trimClip(d, clip.id, 'end', v))} />
      </div>
      <div className="field">
        <span className="field-label">Thời lượng</span>
        <span>{clipDuration(clip).toFixed(2).replace('.', ',')} giây</span>
      </div>
      <SliderField
        label={`Âm lượng: ${Math.round(clip.volume * 100)}%`}
        min={0}
        max={2}
        step={0.01}
        value={clip.volume}
        onLive={(v) => st().liveUpdate((d) => updateClip(d, clip.id, { volume: v }))}
        commitLabel="Đổi âm lượng"
      />
      <div className="field">
        <span className="field-label">Chế độ khung</span>
        <select
          value={clip.crop.mode}
          onChange={(e) => st().commit('Đổi chế độ khung', (d) => setClipMode(d, clip.id, e.target.value as CropMode))}
          data-testid="crop-mode"
        >
          {MODES.map((m) => (
            <option key={m.id} value={m.id} title={m.hint}>
              {m.label}
            </option>
          ))}
        </select>
        <span className="hint">{MODES.find((m) => m.id === clip.crop.mode)?.hint}</span>
      </div>
      {wide && clip.crop.mode !== 'fit-blur' && (
        <div className="banner" style={{ borderRadius: 6, marginBottom: 10 }}>
          Đoạn này có hai người ở xa nhau trong thời gian dài, khung dọc không chứa đủ cả hai.
          <div style={{ marginTop: 6 }}>
            <button className="btn" onClick={() => st().commit('Chuyển sang Vừa khung + nền mờ', (d) => setClipMode(d, clip.id, 'fit-blur'))}>
              Dùng "Vừa khung + nền mờ"
            </button>
          </div>
        </div>
      )}
      <SliderField
        label={`Mức zoom: ${clip.crop.zoom.toFixed(2).replace('.', ',')}×`}
        min={1}
        max={4}
        step={0.01}
        value={clip.crop.zoom}
        onLive={(v) => st().liveUpdate((d) => setClipCrop(d, clip.id, { zoom: v }))}
        commitLabel="Đổi mức zoom"
      />
      <div className="field">
        <span className="field-label">Keyframe thủ công</span>
        <div className="row">
          <span className="grow">{clip.crop.keyframes.length} keyframe</span>
          <button
            className="btn"
            disabled={clip.crop.keyframes.length === 0}
            onClick={() => st().commit('Xóa keyframe thủ công', (d) => setClipCrop(d, clip.id, { keyframes: [], mode: clip.crop.mode === 'manual' ? 'track' : clip.crop.mode }))}
          >
            Xóa hết
          </button>
        </div>
        <span className="hint">Bật "Xem khung gốc" rồi kéo hộp cắt để thêm keyframe tại kim phát.</span>
      </div>
      {clip.reason && (
        <div className="field">
          <span className="field-label row">
            <Info size={13} /> Lý do chọn đoạn
          </span>
          <div className="hint" style={{ color: 'var(--text-2)', userSelect: 'text' }} data-testid="clip-reason">
            {clip.reason}
          </div>
        </div>
      )}
    </div>
  );
}

function originLabel(o: Clip['origin']): string {
  return o === 'ai' ? 'Do AI chọn' : o === 'auto' ? 'Do thuật toán chọn' : 'Cắt tay';
}

function TimeField({ label, value, fps, onCommit }: { label: string; value: number; fps: number; onCommit: (v: number) => void }) {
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
      <input type="text" value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && commit()} />
    </div>
  );
}

/** Accepts "12.5", "12,5", "1:02.5", "1:02:03". */
export function parseTimeInput(s: string): number | null {
  const parts = s.trim().replace(',', '.').split(':');
  if (parts.some((p) => p === '' || isNaN(Number(p)))) return null;
  return parts.reduce((acc, p) => acc * 60 + Number(p), 0);
}

function SliderField(props: {
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  onLive: (v: number) => void;
  commitLabel: string;
}) {
  return (
    <div className="field">
      <span className="field-label">{props.label}</span>
      <input
        type="range"
        min={props.min}
        max={props.max}
        step={props.step}
        value={props.value}
        onPointerDown={() => useEditor.getState().beginGesture()}
        onPointerUp={() => useEditor.getState().endGesture(props.commitLabel)}
        onKeyDown={() => useEditor.getState().beginGesture()}
        onKeyUp={() => useEditor.getState().endGesture(props.commitLabel)}
        onChange={(e) => props.onLive(Number(e.target.value))}
      />
    </div>
  );
}
