import { useRef, useState } from 'react';
import { Film, Upload, Music, Image as ImageIcon, ScanSearch, CircleCheck, Square, Sparkles, Wand2, Type } from 'lucide-react';
import { AssetLibrary } from './AssetLibrary';
import { useEditor } from '../state/store';
import { importVideo } from '../state/actions';
import { formatBytes, formatDuration } from '../core/format';
import { codecLabel } from '../media/source';
import { ShortPanel } from './ShortPanel';
import { ANALYSIS_TASK_LABEL, ANALYSIS_VERSION, startAnalysis, stopAnalysis } from '../state/analysisActions';
import { AiOptionsList } from './AiOptionsList';
import { CleanupPanel } from './CleanupPanel';
import { GraphicsLibrary } from './GraphicsLibrary';
import { SfxLibrary } from './SfxLibrary';
import { AudioFxPanel } from './AudioFxPanel';

type Tab = 'video' | 'audio' | 'image' | 'graphic' | 'short' | 'edit';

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
          <button className={tab === 'graphic' ? 'on' : ''} onClick={() => setTab('graphic')} role="tab" data-testid="tab-graphic" title="Mẫu đồ họa: chữ động, hộp đánh dấu, đếm số…">
            <Type size={14} /> Đồ họa
          </button>
          <button className={tab === 'short' ? 'on' : ''} onClick={() => setTab('short')} role="tab" data-testid="tab-short" title="Chuyển video dài thành video ngắn (AI hoặc thủ công)">
            <Sparkles size={14} /> AI short video
          </button>
          <button className={tab === 'edit' ? 'on' : ''} onClick={() => setTab('edit')} role="tab" data-testid="tab-edit" title="Tối ưu video có thoại: cắt khoảng lặng, tiếng đệm, nói vấp, nói lại; làm mượt điểm cắt">
            <Wand2 size={14} /> AI edit Video
          </button>
        </div>
        {tab === 'video' && <ImportSection />}
        {tab === 'video' && (
          <div className="sub-library" data-testid="video-library">
            <div className="sub-title">
              Video phụ <span className="hint">(B-roll, quay màn hình — làn Video phủ)</span>
            </div>
            <AssetLibrary kind="video" />
          </div>
        )}
        {tab === 'audio' && <AudioFxPanel />}
        {tab === 'audio' && <AssetLibrary kind="audio" />}
        {tab === 'audio' && <SfxLibrary />}
        {tab === 'image' && <AssetLibrary kind="image" />}
        {tab === 'graphic' && <GraphicsLibrary />}
      </div>
      {tab === 'short' && (
        <>
          <ShortPanel />
          <AiOptionsList />
        </>
      )}
      {tab === 'edit' && <CleanupPanel />}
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
  if (!a) return s.tasks.some((t) => t.label === ANALYSIS_TASK_LABEL) ? 'Đang phân tích…' : 'Chưa phân tích';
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
      {src && status === 'ready' && <AnalysisBox />}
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
            {src.proxyPath && (
              <span className="hint" data-testid="source-proxy" title={src.proxyPath}>
                {' '}
                · đang dùng bản proxy H.264
              </span>
            )}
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

/** 2.2.5: the analysis runs only when the user asks for it. */
function AnalysisBox() {
  const task = useEditor((s) => s.tasks.find((t) => t.label === ANALYSIS_TASK_LABEL));
  const progress = task?.progress ?? null;
  const analysis = useEditor((s) => (s.analysis && s.analysis.version === ANALYSIS_VERSION ? s.analysis : undefined));
  const scenes = analysis?.scenes?.length ?? 0;
  const done = !!analysis?.done.audio && !!analysis?.done.video;
  const partial = !done && !!(analysis?.done.audio || analysis?.thumbs);
  if (done && !task) {
    return (
      <div className="analysis-box" data-testid="analysis-done">
        <div className="done">
          <CircleCheck size={14} /> Đã phân tích video{scenes ? `: ${scenes} cảnh` : ''}, khung dọc bám theo chủ thể.
        </div>
      </div>
    );
  }
  return (
    <div className="analysis-box">
      {task ? (
        <div className="row">
          <button className="btn primary big grow" disabled data-testid="run-analysis">
            <ScanSearch size={16} /> Đang phân tích…{progress !== null ? ` ${Math.round(progress * 100)}%` : ''}
          </button>
          <button className="btn icon" style={{ height: 42, width: 42 }} onClick={stopAnalysis} title="Dừng phân tích" data-testid="stop-analysis">
            <Square size={14} />
          </button>
        </div>
      ) : (
        <button className="btn primary big" onClick={startAnalysis} data-testid="run-analysis">
          <ScanSearch size={16} /> {partial ? 'Phân tích tiếp video' : 'Chạy phân tích video'}
        </button>
      )}
      <p className="hint" style={{ margin: '6px 0 0' }}>
        Tìm chuyển cảnh, khoảng lặng, khuôn mặt/chủ thể: khung dọc tự bám chủ thể, timeline có ảnh thu nhỏ và sóng âm, Chuyển Short chọn điểm cắt chính xác hơn.
      </p>
    </div>
  );
}
