// "AI học phong cách" window: YouTube link or local file → analysis →
// Vietnamese summary table → save <tên>.style.json.
import { useEffect, useRef, useState } from 'react';
import { GraduationCap, FolderOpen, Download, RotateCcw, Link, RefreshCw, ClipboardCopy, Wand2 } from 'lucide-react';
import { toast } from '../state/store';
import { Modal } from './Modal';
import {
  cancelStyleLearn,
  closeStyleLearn,
  learnFromFile,
  learnFromYoutube,
  openFormulaFile,
  resetStyleLearn,
  saveFormula,
  STYLE_MAX_SECONDS,
  useStyleLearn,
} from '../state/styleActions';
import { summaryRows, type StyleFormula } from '../core/styleMath';
import { kitSummaryRows } from '../graphics/styleKit';
import { LearnedKitBox } from './LearnedKitBox';
import { useEditor } from '../state/store';
import { applyLearnedStyleNow, pendingStyleParts, setLearnedStyle } from '../state/learnedStyleActions';
import { LearnedStyleOptions } from './LearnedStyle';
import { electron } from '../platform/electron';
import { useSettings } from '../storage/settings';
import { mockMode } from '../ai/mock';

export function StyleLearnDialog() {
  const s = useStyleLearn();
  const keys = useSettings((x) => x.keys);
  const [url, setUrl] = useState('');
  const [name, setName] = useState('');
  const [useAi, setUseAi] = useState(true);
  const fileRef = useRef<HTMLInputElement>(null);
  const openRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (s.formula) setName(s.formula.name);
  }, [s.formula]);
  if (!s.open) return null;
  const isEl = !!electron();
  const aiOk = !!mockMode() || !!keys.gemini;
  const working = s.phase === 'working';
  const pick = () => fileRef.current?.click();

  return (
    <Modal
      title={
        <span className="row">
          <GraduationCap size={18} color="var(--accent)" /> AI học phong cách
        </span>
      }
      onClose={closeStyleLearn}
      width={720}
      testId="style-dialog"
      footer={
        s.phase === 'result' && s.formula ? (
          <>
            <button className="btn" onClick={resetStyleLearn} data-testid="style-again">
              <RotateCcw size={14} /> Phân tích video khác
            </button>
            <button className="btn primary" onClick={() => void saveFormula(s.formula!, name)} data-testid="style-save">
              <Download size={14} /> Lưu công thức (.style.json)
            </button>
          </>
        ) : working ? (
          <button className="btn" onClick={cancelStyleLearn}>
            Hủy
          </button>
        ) : (
          <button className="btn" onClick={closeStyleLearn}>
            Đóng
          </button>
        )
      }
    >
      <input
        ref={fileRef}
        type="file"
        accept="video/*,.mp4,.mov,.mkv,.webm,.m4v"
        style={{ display: 'none' }}
        data-testid="style-file-input"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void learnFromFile(f, name, useAi);
        }}
      />
      <input
        ref={openRef}
        type="file"
        accept=".json,application/json"
        style={{ display: 'none' }}
        data-testid="style-open-input"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void openFormulaFile(f);
        }}
      />
      {s.error && (
        <div className="banner" style={{ borderRadius: 6, marginBottom: 10 }} data-testid="style-error">
          {s.error}
          {(s.canUpdate || s.errorDetail) && (
            <div className="row wrap" style={{ marginTop: 8 }}>
              {s.canUpdate && isEl && s.lastUrl && (
                <button className="btn small" onClick={() => void learnFromYoutube(s.lastUrl!, name, useAi, { updateFirst: true })} data-testid="style-update-retry">
                  <RefreshCw size={13} /> Cập nhật yt-dlp rồi thử lại
                </button>
              )}
              {s.errorDetail && (
                <button
                  className="btn small ghost"
                  onClick={() => {
                    void navigator.clipboard?.writeText(s.errorDetail!).then(
                      () => toast('success', 'Đã sao chép nhật ký lỗi.'),
                      () => toast('error', 'Không sao chép được.'),
                    );
                  }}
                >
                  <ClipboardCopy size={13} /> Sao chép nhật ký
                </button>
              )}
            </div>
          )}
          {s.errorDetail && (
            <details style={{ marginTop: 6 }}>
              <summary className="small">Chi tiết lỗi (nhật ký yt-dlp)</summary>
              <pre className="err-log" data-testid="style-error-detail">
                {s.errorDetail}
              </pre>
            </details>
          )}
        </div>
      )}

      {s.phase === 'input' && (
        <div data-testid="style-input">
          <p style={{ marginTop: 0 }}>
            Dán link một video YouTube có phong cách bạn thích (hoặc chọn file video trên máy). App đo: độ dài mỗi cảnh, nhịp cắt, vài giây hook đầu, kiểu phụ đề, zoom/rung, B-roll, nhạc nền, rồi lưu thành
            công thức <b>.style.json</b>.
          </p>
          <div className="field">
            <span className="field-label row">
              <Link size={13} /> Link YouTube
            </span>
            <div className="row">
              <input className="grow" type="url" placeholder="https://www.youtube.com/watch?v=… hoặc https://youtu.be/…" value={url} onChange={(e) => setUrl(e.target.value)} data-testid="style-url" disabled={!isEl} />
              <button
                className="btn primary"
                disabled={!isEl || !url.trim()}
                onClick={async () => {
                  const r = await learnFromYoutube(url, name, useAi);
                  if (r === 'pick-file' && !useStyleLearn.getState().error) pick();
                }}
                data-testid="style-run-url"
              >
                Tải và phân tích
              </button>
            </div>
            {!isEl && <span className="hint">Bản web không tải được video YouTube (trình duyệt chặn). Dùng bản Windows, hoặc chọn file video có sẵn trên máy.</span>}
          </div>
          <div className="row" style={{ margin: '6px 0 12px' }}>
            <span className="muted small">hoặc</span>
            <button className="btn" onClick={pick} data-testid="style-pick-file">
              <FolderOpen size={14} /> Chọn file video trên máy để phân tích
            </button>
            <span className="grow" />
            <button className="btn ghost small" onClick={() => openRef.current?.click()} data-testid="style-open">
              Mở công thức đã lưu…
            </button>
          </div>
          <div className="row">
            <div className="field grow">
              <span className="field-label">Tên công thức (đặt tên file .style.json)</span>
              <input type="text" placeholder="Ví dụ: Shorts y tế nhịp nhanh" value={name} onChange={(e) => setName(e.target.value)} data-testid="style-name" />
            </div>
          </div>
          <label className="row" style={{ marginBottom: 8 }} title={aiOk ? '' : 'Cần API key Gemini trong Cài đặt'}>
            <input type="checkbox" checked={useAi && aiOk} disabled={!aiOk} onChange={(e) => setUseAi(e.target.checked)} data-testid="style-use-ai" /> Dùng AI (Gemini) đọc kiểu phụ đề và mô tả hook từ ~10 khung hình
            {!aiOk && <span className="muted small">(cần key Gemini)</span>}
          </label>
          <p className="hint" style={{ marginBottom: 0 }}>
            Chỉ học công thức (số liệu và mô tả cách dựng); không chép hình, chữ hay nhạc của video gốc. Video tải về nằm trong thư mục tạm và bị xóa ngay sau khi phân tích. Video dài hơn {STYLE_MAX_SECONDS / 60} phút chỉ đo {STYLE_MAX_SECONDS / 60} phút đầu.
            Chỉ phân tích video bạn được phép dùng.
          </p>
        </div>
      )}

      {working && (
        <div data-testid="style-working">
          <div className="row small" style={{ marginBottom: 6 }}>
            <span className="grow">{s.stage || 'Đang phân tích…'}</span>
            {s.progress !== null && <span>{Math.round(s.progress * 100)}%</span>}
          </div>
          <div className={`progress ${s.progress === null ? 'indeterminate' : ''}`}>
            <div style={{ width: `${Math.round((s.progress ?? 0.3) * 100)}%` }} />
          </div>
        </div>
      )}

      {s.phase === 'result' && s.formula && (
        <div data-testid="style-result">
          <div className="row" style={{ marginBottom: 8 }}>
            <div className="field grow" style={{ marginBottom: 0 }}>
              <span className="field-label">Tên công thức</span>
              <input type="text" value={name} onChange={(e) => setName(e.target.value)} data-testid="style-name" />
            </div>
          </div>
          <div className="hint" style={{ marginBottom: 8 }}>
            Nguồn: {s.formula.source.type === 'youtube' ? 'YouTube' : 'file trên máy'} · {s.formula.source.width}×{s.formula.source.height} · đã đo {Math.round(s.formula.source.analysedSeconds)} giây
            {s.formula.aiReader ? ` · đọc khung hình: ${s.formula.aiReader}` : ' · chỉ số liệu đo (không dùng AI)'}
          </div>
          <table className="style-table" data-testid="style-table">
            <thead>
              <tr>
                <th>Hạng mục</th>
                <th>Kết quả đo</th>
                <th>Gợi ý áp dụng</th>
              </tr>
            </thead>
            <tbody>
              {[...summaryRows(s.formula), ...(s.formula.kit ? kitSummaryRows(s.formula.kit) : [])].map(([k, v, tip]) => (
                <tr key={k}>
                  <td>{k}</td>
                  <td>{v}</td>
                  <td>{tip}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {s.formula.tips.length > 0 && (
            <>
              <div className="field-label" style={{ marginTop: 10 }}>
                Công thức tóm tắt
              </div>
              <ul className="style-tips" data-testid="style-tips">
                {s.formula.tips.map((t, i) => (
                  <li key={i}>{t}</li>
                ))}
              </ul>
            </>
          )}
          {s.cleanupNote && (
            <p className="hint" data-testid="style-cleanup-note">
              {s.cleanupNote}
            </p>
          )}
          <ApplyStyleBox formula={s.formula} />
        </div>
      )}
    </Modal>
  );
}

/**
 * 2.4 E (việc 0): the learnt style becomes the project's style for the tabs
 * AI short video / AI edit Video; the parts ticked here (or there) are applied
 * after their AI buttons. No "Nhịp cắt" any more.
 */
function ApplyStyleBox({ formula }: { formula: StyleFormula }) {
  const ls = useEditor((s) => s.doc.learnedStyle);
  const doc = useEditor((s) => s.doc);
  const hasVideo = !!doc.source && doc.tracks.some((t) => t.kind === 'video' && t.clips.length > 0);
  const inUse = ls?.formula.createdAt === formula.createdAt;
  const parts = pendingStyleParts(doc);
  return (
    <div className="apply-style" data-testid="style-apply-box">
      <div className="field-label row" style={{ marginBottom: 6 }}>
        <Wand2 size={13} /> Áp dụng phong cách vào video
      </div>
      {inUse ? (
        <>
          <p className="hint" style={{ marginTop: 0 }}>
            Đã chọn làm phong cách cho tab <b>AI short video</b> và <b>AI edit Video</b>: các mục tích dưới đây tự áp dụng sau khi bấm "Chuyển Short bằng AI" hoặc "Tối ưu video có thoại bằng AI". Không cắt theo nhịp của video mẫu.
          </p>
          <LearnedKitBox testPrefix="style-opt" fromDialog />
          <LearnedStyleOptions testPrefix="style-opt" />
          <div className="row" style={{ marginTop: 8 }}>
            <span className="hint grow" style={{ margin: 0 }}>
              Hoặc áp dụng ngay lên các đoạn đang có trên timeline (không cắt bỏ lời nói). Áp dụng lại sẽ thay phần đã thêm lần trước; Hoàn tác (Ctrl+Z) được.
            </span>
            <button className="btn primary" disabled={!hasVideo || !parts.length} onClick={applyLearnedStyleNow} data-testid="style-apply" title={hasVideo ? '' : 'Nạp video và có đoạn trên timeline trước'}>
              <Wand2 size={14} /> Áp dụng ngay
            </button>
          </div>
        </>
      ) : (
        <div className="row">
          <span className="hint grow" style={{ margin: 0 }}>
            Dự án đang dùng phong cách khác{ls ? ` ("${ls.formula.name}")` : ''}.
          </span>
          <button className="btn primary" onClick={() => setLearnedStyle(formula)} data-testid="style-use">
            Dùng phong cách này
          </button>
        </div>
      )}
    </div>
  );
}
