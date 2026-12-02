import { useRef, useState } from 'react';
import { Film, Upload, Music, Image as ImageIcon } from 'lucide-react';
import { AssetLibrary } from './AssetLibrary';
import { useEditor } from '../state/store';
import { importVideo } from '../state/actions';
import { formatBytes, formatDuration } from '../core/format';
import { codecLabel } from '../media/source';
import { ShortPanel } from './ShortPanel';
import { AiOptionsList } from './AiOptionsList';

type Tab = 'video' | 'audio' | 'image';

export function LeftPanel() {
  const [tab, setTab] = useState<Tab>('video');
  const nAudio = useEditor((s) => s.doc.assets.filter((a) => a.kind === 'audio').length);
  const nImage = useEditor((s) => s.doc.assets.filter((a) => a.kind === 'image').length);
  return (
    <aside className="panel left">
      <div className="section">
        <div className="tabs" role="tablist">
          <button className={tab === 'video' ? 'on' : ''} onClick={() => setTab('video')} role="tab" data-testid="tab-video">
            <Film size={14} /> Video
          </button>
          <button className={tab === 'audio' ? 'on' : ''} onClick={() => setTab('audio')} role="tab" data-testid="tab-audio">
            <Music size={14} /> Âm thanh{nAudio ? ` (${nAudio})` : ''}
          </button>
          <button className={tab === 'image' ? 'on' : ''} onClick={() => setTab('image')} role="tab" data-testid="tab-image">
            <ImageIcon size={14} /> Ảnh{nImage ? ` (${nImage})` : ''}
          </button>
        </div>
        {tab === 'video' && <ImportSection />}
        {tab === 'audio' && <AssetLibrary kind="audio" />}
        {tab === 'image' && <AssetLibrary kind="image" />}
      </div>
      <ShortPanel />
      <AiOptionsList />
    </aside>
  );
}

function speechLabel(s: ReturnType<typeof useEditor.getState>): string {
  if (s.transcript) {
    const words = s.transcript.words.length;
    const minutes = (s.doc.source?.duration ?? 0) / 60;
    const wpm = minutes > 0 ? words / minutes : 0;
    return wpm > 0 ? `Có (${Math.round(wpm)} từ/phút)` : 'Không';
  }
  const a = s.analysis?.audio;
  if (!s.doc.source?.hasAudio) return 'Không có âm thanh';
  if (!a) return 'Đang phân tích…';
  return a.speechLikely ? 'Có (ước tính)' : 'Không rõ / ít (ước tính)';
}

function ImportSection() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const src = useEditor((s) => s.doc.source);
  const status = useEditor((s) => s.sourceStatus);
  const error = useEditor((s) => s.sourceError);
  const speech = useEditor(speechLabel);

  const pick = () => inputRef.current?.click();
  const onFile = (f: File | undefined) => {
    if (!f) return;
    const st = useEditor.getState();
    void importVideo({ kind: 'file', file: f }, { relink: st.sourceStatus === 'missing' && !!st.doc.source });
  };

  return (
    <div>
      <input
        ref={inputRef}
        type="file"
        accept="video/*,.mp4,.mov,.mkv,.webm,.m4v"
        style={{ display: 'none' }}
        data-testid="file-input"
        onChange={(e) => {
          onFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      {status === 'missing' && !src && (
        <div className="banner info" style={{ borderRadius: 6, marginBottom: 10 }}>
          Dự án chưa ghi video nguồn. Hãy chọn video để gắn vào timeline của dự án.
        </div>
      )}
      {status === 'missing' && src && (
        <div className="banner info" style={{ borderRadius: 6, marginBottom: 10 }}>
          Dự án cần video <b>{src.name}</b> ({formatBytes(src.size)}). Hãy chọn lại video nguồn để tiếp tục; app sẽ kiểm tra khớp bằng tên, dung lượng và hash.
        </div>
      )}
      <div
        className={`dropzone ${over ? 'over' : ''}`}
        onClick={pick}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOver(false);
          onFile(e.dataTransfer.files?.[0]);
        }}
      >
        <Upload size={20} />
        <div style={{ fontWeight: 600, marginTop: 6 }}>{status === 'missing' ? 'Chọn lại video nguồn' : 'Nhập video'}</div>
        <div className="hint">Bấm để chọn hoặc kéo thả file vào đây (MP4 H.264 khuyên dùng)</div>
      </div>
      {error && status !== 'ready' && <div className="hint" style={{ color: 'var(--danger)', marginTop: 8 }}>{error}</div>}
      {src && (
        <dl className="kv" style={{ marginTop: 12 }} data-testid="source-info">
          <dt>Tên</dt>
          <dd title={src.name}>{src.name}</dd>
          <dt>Độ phân giải</dt>
          <dd>
            {src.width}×{src.height}
          </dd>
          <dt>Thời lượng</dt>
          <dd>{formatDuration(src.duration)}</dd>
          <dt>Khung hình/giây</dt>
          <dd>{Math.round(src.fps * 100) / 100}</dd>
          <dt>Codec</dt>
          <dd>
            {codecLabel(src.videoCodec)}
            {src.hasAudio ? ` + ${codecLabel(src.audioCodec)}` : ''}
          </dd>
          <dt>Dung lượng</dt>
          <dd>{formatBytes(src.size)}</dd>
          <dt>Tiếng nói</dt>
          <dd data-testid="speech-info">{speech}</dd>
        </dl>
      )}
    </div>
  );
}
