// 2.3.8: window for "Tóm tắt kịch bản cắt" and "Phụ đề sau cắt". Read-only
// until "Sửa nội dung"; "Cập nhật" asks whether to apply the change to the
// video (cut again + rebuild subtitles), "Chưa, sửa tiếp" keeps the window.
import { useState } from 'react';
import { ClipboardCopy, Download, FileText, Captions, Pencil, RotateCcw, Check } from 'lucide-react';
import { Modal } from './Modal';
import { applyCutScript, applySrtText, closeCutText, useCutEdit } from '../state/cutEditActions';
import { askChoice, useChoice } from '../state/choice';
import { toast, useEditor } from '../state/store';
import { electron } from '../platform/electron';

export function CutTextDialog() {
  const open = useCutEdit((s) => s.open);
  const original = useCutEdit((s) => s.original);
  if (!open) return null;
  // a fresh window (and text) every time it opens
  return <CutTextWindow key={`${open}:${original.length}:${original.slice(0, 40)}`} open={open} original={original} />;
}

function CutTextWindow({ open, original }: { open: 'script' | 'srt'; original: string }) {
  const name = useEditor((s) => (s.doc.source?.name ?? s.doc.name).replace(/\.[^.]+$/, ''));
  const [text, setText] = useState(original);
  const [editing, setEditing] = useState(false);
  const script = open === 'script';
  const changed = text !== original;

  const close = async () => {
    if (useChoice.getState().pending) return; // Esc closes the question first
    if (changed) {
      const c = await askChoice({
        title: 'Bỏ nội dung đã sửa?',
        message: 'Nội dung đã sửa chưa được áp dụng vào video.',
        options: [
          { id: 'stay', label: 'Ở lại sửa tiếp' },
          { id: 'drop', label: 'Bỏ thay đổi và đóng', kind: 'danger' },
        ],
        cancelId: 'stay',
        testId: 'cut-discard-dialog',
      });
      if (c !== 'drop') return;
    }
    closeCutText();
  };

  const update = async () => {
    if (!changed) {
      toast('info', 'Nội dung chưa thay đổi.');
      return;
    }
    const c = await askChoice({
      title: 'Đã cập nhật nội dung',
      message: 'Bạn có muốn áp dụng cập nhật vào video đang dựng không?',
      detail: script
        ? 'App sẽ cắt lại các cảnh theo kịch bản đã sửa và tạo lại phụ đề. Có thể Hoàn tác (Ctrl+Z).'
        : 'Khối phụ đề bị xóa (hoặc từ bị xóa trong khối) sẽ được cắt luôn khỏi video; sửa chữ hoặc thời gian chỉ đổi phụ đề. Có thể Hoàn tác (Ctrl+Z).',
      options: [
        { id: 'no', label: 'Chưa, sửa tiếp' },
        { id: 'yes', label: 'Đồng ý áp dụng', kind: 'primary' },
      ],
      cancelId: 'no',
      testId: 'cut-apply-dialog',
    });
    if (c !== 'yes') return;
    const r = script ? applyCutScript(text) : applySrtText(text);
    if (r === 'applied') closeCutText();
    else if (r === 'unchanged') toast('info', 'Không có thay đổi nào cần áp dụng.');
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      toast('success', 'Đã sao chép nội dung.');
    } catch {
      toast('error', 'Không sao chép được (trình duyệt chặn bộ nhớ tạm).');
    }
  };

  const download = async () => {
    const fname = script ? `${name}_kich-ban-cat.txt` : `${name}_phu-de.srt`;
    const body = script ? text : text.replace(/\n/g, '\r\n');
    const el = electron();
    try {
      if (el) {
        const p = await el.showSaveDialog({ defaultPath: fname, filters: [{ name: script ? 'Văn bản' : 'Phụ đề SRT', extensions: [script ? 'txt' : 'srt'] }] });
        if (!p) return;
        await el.writeTextFile(p, body);
      } else {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([`﻿${body}`], { type: 'text/plain;charset=utf-8' }));
        a.download = fname;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
      }
      toast('success', `Đã lưu "${fname}".`);
    } catch (e) {
      toast('error', `Không lưu được file: ${(e as Error).message}`);
    }
  };

  const lines = text.split('\n').length;
  return (
    <Modal
      title={
        <span className="row">
          {script ? <FileText size={18} color="var(--accent)" /> : <Captions size={18} color="var(--accent)" />}
          {script ? 'Tóm tắt kịch bản cắt' : 'Phụ đề sau cắt (SRT)'}
        </span>
      }
      onClose={() => void close()}
      width={860}
      testId={script ? 'script-dialog' : 'srt-dialog'}
      footer={
        <>
          <button className="btn" onClick={() => void close()} data-testid="cut-close">
            Đóng
          </button>
          {changed && (
            <button className="btn" onClick={() => setText(original)} data-testid="cut-revert">
              <RotateCcw size={14} /> Hoàn lại bản gốc
            </button>
          )}
          <button className="btn primary" disabled={!editing || !changed} onClick={() => void update()} data-testid="cut-update">
            <Check size={14} /> Cập nhật
          </button>
        </>
      }
    >
      <div className="row wrap" style={{ marginBottom: 8 }}>
        <button className={`btn small ${editing ? 'primary' : ''}`} onClick={() => setEditing(!editing)} data-testid="cut-edit">
          <Pencil size={13} /> {editing ? 'Đang sửa' : 'Sửa nội dung'}
        </button>
        <button className="btn small" onClick={() => void copy()}>
          <ClipboardCopy size={13} /> Sao chép
        </button>
        <button className="btn small" onClick={() => void download()} data-testid="cut-download">
          <Download size={13} /> Tải {script ? '.txt' : '.srt'}
        </button>
        <span className="grow" />
        <span className="small muted">{lines} dòng{changed ? ' · đã sửa' : ''}</span>
      </div>
      {script ? (
        <p className="hint" style={{ marginTop: 0 }}>
          Xóa dòng lời (hoặc vài từ) để cắt bỏ; sửa mốc <b>Nguồn</b> để nới / thu một đoạn; xóa dòng <b>- Cắt …</b> để giữ lại chỗ đó; đổi <b>[CẮT BỎ</b> thành <b>[GIỮ</b> để lấy lại cả đoạn. Sửa chữ (không xóa) chỉ sửa phụ đề.
        </p>
      ) : (
        <p className="hint" style={{ marginTop: 0 }}>
          Xóa cả khối phụ đề để cắt câu đó khỏi video; xóa vài từ trong khối để cắt các từ đó (khi có bản chép lời); sửa chữ hoặc thời gian chỉ đổi phụ đề. Giữ nguyên số thứ tự của từng khối.
        </p>
      )}
      <textarea
        className={`cut-text ${editing ? 'editing' : ''}`}
        value={text}
        readOnly={!editing}
        spellCheck={false}
        onChange={(e) => setText(e.target.value)}
        data-testid="cut-text"
      />
    </Modal>
  );
}
