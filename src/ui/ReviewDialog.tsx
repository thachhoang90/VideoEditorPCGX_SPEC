// 2.4.x "Kịch bản duyệt" (AI edit Video, Bước 1 → Bước 2) and "Rà từ đệm còn
// sót" (before the cut: marks in the review; after: cuts on the timeline).
import { useEffect, useRef, useState } from 'react';
import { ClipboardCheck, ClipboardCopy, Download, FolderOpen, Captions, RotateCcw, Scissors, SearchCheck, Play } from 'lucide-react';
import { Modal } from './Modal';
import {
  applyReviewStep2,
  closeReview,
  closeScan,
  cutTimelineHits,
  downloadReviewText,
  exportReviewSrt,
  markReviewHits,
  openReviewFile,
  previewHit,
  rescan,
  scanReview,
  setReviewText,
  useReviewUi,
} from '../state/reviewActions';
import { sourceToTimeline } from '../state/cleanupActions';
import { askChoice, useChoice } from '../state/choice';
import { toast, useEditor } from '../state/store';
import { fmtT } from '../core/cutScript';
import { formatTime } from '../core/format';
import type { FillerHit } from '../core/reviewScript';

export function ReviewDialog() {
  const open = useReviewUi((s) => s.open);
  const stamp = useReviewUi((s) => s.stamp);
  const has = useEditor((s) => !!s.review);
  return (
    <>
      {open && has && <ReviewWindow key={stamp} />}
      <FillerScanDialog />
    </>
  );
}

function ReviewWindow() {
  const draft = useEditor((s) => s.review)!;
  const [text, setText] = useState(draft.text);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const timer = useRef<number | null>(null);
  const changed = text !== draft.original;

  // keep the text with the project while typing (autosave, project file)
  const edit = (t: string) => {
    setText(t);
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setReviewText(t), 400);
  };
  const flush = () => {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = null;
    setReviewText(text);
  };
  useEffect(() => () => {
    if (timer.current) window.clearTimeout(timer.current);
  }, []);

  const close = () => {
    if (useChoice.getState().pending || useReviewUi.getState().scan) return; // Esc closes the question / the scan first
    flush();
    closeReview();
  };

  const apply = async () => {
    flush();
    setBusy(true);
    try {
      await applyReviewStep2(text);
    } finally {
      setBusy(false);
    }
  };

  const restore = async () => {
    const c = await askChoice({
      title: 'Khôi phục bản AI đề xuất?',
      message: 'Mọi chỗ đã sửa trong Kịch bản duyệt sẽ mất, văn bản trở về đúng như Bước 1 đề xuất.',
      options: [
        { id: 'stay', label: 'Giữ bản đang sửa' },
        { id: 'restore', label: 'Khôi phục', kind: 'danger' },
      ],
      cancelId: 'stay',
      testId: 'review-restore-dialog',
    });
    if (c === 'restore') edit(draft.original);
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      toast('success', 'Đã sao chép Kịch bản duyệt.');
    } catch {
      toast('error', 'Không sao chép được (trình duyệt chặn bộ nhớ tạm).');
    }
  };

  const lines = text.split('\n').length;
  const when = new Date(draft.createdAt).toLocaleString('vi-VN');
  return (
    <Modal
      title={
        <span className="row">
          <ClipboardCheck size={18} color="var(--accent)" /> Kịch bản duyệt
        </span>
      }
      onClose={close}
      width={900}
      testId="review-dialog"
      footer={
        <>
          <button className="btn" onClick={close} data-testid="review-close" title="Đóng cửa sổ; bản đang sửa được giữ trong dự án">
            Đóng (giữ bản đang sửa)
          </button>
          {changed && (
            <button className="btn" onClick={() => void restore()} data-testid="review-restore">
              <RotateCcw size={14} /> Khôi phục bản AI đề xuất
            </button>
          )}
          <button className="btn primary" disabled={busy} onClick={() => void apply()} data-testid="review-apply">
            <Scissors size={14} /> Bước 2: Duyệt và cắt
          </button>
        </>
      }
    >
      <div className="small muted" style={{ marginBottom: 6 }} data-testid="review-status">
        Bước 1 lúc {when} · {draft.source}
        {draft.appliedAt ? ` · đã cắt theo bản duyệt lúc ${new Date(draft.appliedAt).toLocaleTimeString('vi-VN')}` : ' · timeline chưa cắt'}
      </div>
      <div className="row wrap" style={{ marginBottom: 8 }}>
        <button className="btn small" onClick={() => (flush(), scanReview(text))} data-testid="review-scan" title="Tìm từ đệm (ừm, ờ, à…) và tiếng nói không có chữ còn trong lời giữ lại">
          <SearchCheck size={13} /> Rà từ đệm còn sót
        </button>
        <button className="btn small" onClick={() => void downloadReviewText(text)} data-testid="review-download">
          <Download size={13} /> Tải .txt
        </button>
        <button className="btn small" onClick={() => fileRef.current?.click()} data-testid="review-open-file" title="Mở lại Kịch bản duyệt đã tải về (có thể đã sửa ở Notepad, Word…)">
          <FolderOpen size={13} /> Mở .txt…
        </button>
        <button className="btn small" onClick={() => (flush(), void exportReviewSrt(text))} data-testid="review-srt" title="Phụ đề của lời giữ lại, tính theo giờ của video quay gốc (chưa cắt)">
          <Captions size={13} /> Xuất SRT bản duyệt (giờ video gốc)
        </button>
        <button className="btn small" onClick={() => void copy()}>
          <ClipboardCopy size={13} /> Sao chép
        </button>
        <span className="grow" />
        <span className="small muted">
          {lines} dòng{changed ? ' · đã sửa' : ''}
        </span>
        <input
          ref={fileRef}
          type="file"
          accept=".txt,text/plain"
          style={{ display: 'none' }}
          data-testid="review-file-input"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) void openReviewFile(f);
          }}
        />
      </div>
      <p className="hint" style={{ marginTop: 0 }}>
        Chữ thường là lời giữ lại. <b>[-…-]</b> là chỗ AI đề xuất cắt: bỏ dấu <b>[- -]</b> để giữ; xóa chữ để cắt thêm; sửa chữ (không xóa) chỉ sửa phụ đề. <b>{'{ừm? 0,3s}'}</b> là tiếng nói không có chữ: xóa để cắt. Đổi <b>[CẮT BỎ</b> thành <b>[GIỮ</b> để lấy lại cả khối. Timeline chỉ đổi khi bấm <b>Bước 2</b>.
      </p>
      <textarea className="cut-text editing review-text" value={text} spellCheck={false} onChange={(e) => edit(e.target.value)} data-testid="review-text" />
    </Modal>
  );
}

const KIND_LABEL = (h: FillerHit) => (h.kind === 'voice' ? 'tiếng không có chữ' : h.strength === 'hard' ? 'từ đệm' : 'có thể là từ đệm');

function FillerScanDialog() {
  const scan = useReviewUi((s) => s.scan);
  if (!scan) return null;
  return <ScanWindow key={`${scan.when}:${scan.minDur}:${scan.hits.length}:${scan.hits[0]?.start ?? ''}`} />;
}

function ScanWindow() {
  const scan = useReviewUi((s) => s.scan)!;
  const doc = useEditor((s) => s.doc);
  const before = scan.when === 'before';
  // hard fillers and speech without words are ticked; à / ạ / thì may be real words
  const [picked, setPicked] = useState<boolean[]>(() => scan.hits.map((h) => h.kind === 'voice' || h.strength === 'hard'));
  const [minDur, setMinDur] = useState(scan.minDur);
  const [busy, setBusy] = useState(false);
  const n = picked.filter(Boolean).length;
  const at = (t: number) => sourceToTimeline(useEditor.getState().doc, t);

  const close = () => {
    if (useChoice.getState().pending) return;
    closeScan();
  };
  const apply = async () => {
    const hits = scan.hits.filter((_, i) => picked[i]);
    if (!hits.length) return;
    setBusy(true);
    try {
      if (before) markReviewHits(useEditor.getState().review?.text ?? '', hits);
      else await cutTimelineHits(hits);
    } finally {
      setBusy(false);
    }
  };
  const again = async () => {
    setBusy(true);
    try {
      await rescan(minDur, useEditor.getState().review?.text ?? '');
    } finally {
      setBusy(false);
    }
  };
  const all = picked.length > 0 && picked.every(Boolean);
  return (
    <Modal
      title={
        <span className="row">
          <SearchCheck size={18} color="var(--accent)" /> Rà từ đệm còn sót {before ? '(trước khi cắt)' : '(sau khi cắt)'}
        </span>
      }
      onClose={close}
      width={720}
      testId="scan-dialog"
      footer={
        <>
          <button className="btn" onClick={close} data-testid="scan-close">
            Đóng
          </button>
          {scan.hits.length > 0 && (
            <button className="btn" onClick={() => setPicked(scan.hits.map(() => !all))} data-testid="scan-all">
              {all ? 'Bỏ chọn tất cả' : 'Chọn tất cả'}
            </button>
          )}
          <button className="btn primary" disabled={!n || busy} onClick={() => void apply()} data-testid="scan-apply">
            <Scissors size={14} /> {before ? `Đánh dấu cắt ${n} chỗ trong bản duyệt` : `Cắt ${n} chỗ`}
          </button>
        </>
      }
    >
      <p className="hint" style={{ marginTop: 0 }}>
        {before
          ? 'Từ đệm và tiếng nói không có chữ còn nằm trong lời giữ lại của Kịch bản duyệt. Nghe thử, tích chỗ muốn cắt: app đánh dấu [-…-] trong bản duyệt, cắt thật ở Bước 2.'
          : 'Từ đệm và tiếng nói không có chữ còn trên timeline. Nghe thử, tích chỗ muốn cắt: app cắt ngay, phụ đề theo lời còn lại (một lần Hoàn tác).'}{' '}
        "Có thể là từ đệm" (à, ạ, thì…) thường là chữ thật nên không tích sẵn.
      </p>
      <label className="row wrap small" style={{ marginBottom: 8 }}>
        Tìm tiếng nói không có chữ dài từ
        <input type="number" min={0.05} max={1} step={0.05} style={{ width: 60, height: 24 }} value={minDur} onChange={(e) => setMinDur(Math.min(1, Math.max(0.05, Number(e.target.value) || 0.15)))} data-testid="scan-mindur" />
        giây
        <button className="btn small" disabled={busy || Math.abs(minDur - scan.minDur) < 1e-6} onClick={() => void again()} data-testid="scan-again">
          Tìm lại
        </button>
      </label>
      {scan.hits.length === 0 ? (
        <p className="small" data-testid="scan-empty">
          Không còn từ đệm hay tiếng nói không có chữ nào{before ? ' trong lời giữ lại' : ' trên timeline'}.
        </p>
      ) : (
        <div className="scan-rows">
          {scan.hits.map((h, i) => {
            const tl = at(h.start);
            return (
              <div key={`${h.kind}${h.start}`} className={`scan-row k-${h.kind} s-${h.strength}`} data-testid="scan-row" data-kind={h.kind} data-text={h.text}>
                <input type="checkbox" checked={picked[i]} onChange={(e) => setPicked(picked.map((p, k) => (k === i ? e.target.checked : p)))} data-testid="scan-check" aria-label={`Cắt ${h.text}`} />
                <span className="t">{before ? `Nguồn ${fmtT(h.start)}` : tl !== null ? formatTime(tl) : fmtT(h.start)}</span>
                <span className="tag">{KIND_LABEL(h)}</span>
                <span className="ctx">{h.context}</span>
                <button
                  className="btn small ghost"
                  title="Nghe thử (1 giây trước, 0,6 giây sau)"
                  data-testid="scan-play"
                  disabled={tl === null}
                  onClick={() => {
                    if (!previewHit(h, at)) toast('info', 'Chỗ này không còn trên timeline.');
                  }}
                >
                  <Play size={12} /> Nghe
                </button>
              </div>
            );
          })}
        </div>
      )}
      {doc.source && !before && <p className="hint" style={{ marginBottom: 0 }}>Giờ hiển thị là giờ trên timeline.</p>}
    </Modal>
  );
}
