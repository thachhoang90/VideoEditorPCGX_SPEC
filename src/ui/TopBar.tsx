import { useEffect, useState } from 'react';
import { ArrowUpCircle, Captions, Download, FilePlus2, FolderOpen, GraduationCap, Redo2, Save, Settings, Undo2 } from 'lucide-react';
import { openStyleLearn } from '../state/styleActions';
import { HelpButton } from './HelpDialog';
import { autoSubtitles, subtitlesAvailable } from '../state/subtitleActions';
import { useSettings } from '../storage/settings';
import { hideTip, showTip } from './tooltip';
import { setDialog, useEditor } from '../state/store';
import { useAppUpdate } from '../state/appUpdate';
import { createNewProject, openProjectDialog, saveProject } from '../state/actions';
import { mainClips } from '../core/timeline';
import { APP_NAME } from '../config/app';

export function TopBar() {
  const name = useEditor((s) => s.doc.name);
  const canUndo = useEditor((s) => s.history.past.length > 0);
  const canRedo = useEditor((s) => s.history.future.length > 0);
  const dirty = useEditor((s) => s.dirty);
  const canExport = useEditor((s) => s.sourceStatus === 'ready' && mainClips(s.doc).length > 0);
  const undoLabel = useEditor((s) => s.history.past[s.history.past.length - 1]?.label);
  const redoLabel = useEditor((s) => s.history.future[0]?.label);
  const [draft, setDraft] = useState(name);
  useEffect(() => setDraft(name), [name]);

  const commitName = () => {
    const v = draft.trim() || 'Dự án';
    if (v !== name) useEditor.getState().commit('Đổi tên dự án', (d) => ({ ...d, name: v }));
    else setDraft(name);
  };

  return (
    <header className="topbar">
      <div className="brand">
        <img src={`${import.meta.env.BASE_URL}favicon.svg`} width={24} height={24} alt="" />
        <span className="tb-brand" title={`Phiên bản ${__APP_VERSION__}`}>
          {APP_NAME}
        </span>
      </div>
      <input
        className="name"
        aria-label="Tên dự án"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commitName}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          if (e.key === 'Escape') {
            setDraft(name);
            (e.target as HTMLInputElement).blur();
          }
        }}
        title="Sửa tên dự án"
      />
      {dirty && <span className="muted small" title="Có thay đổi chưa lưu ra file">●</span>}
      <div className="sep" />
      <button className="btn ghost" onClick={() => void openProjectDialog()} title="Mở file .timeline.json">
        <FolderOpen size={16} /> <span className="tb-label2">Mở dự án</span>
      </button>
      <button className="btn ghost" onClick={() => void saveProject()} title="Lưu dự án (Ctrl+S)">
        <Save size={16} /> Lưu
      </button>
      <button className="btn ghost" onClick={() => void createNewProject()} title="Đóng dự án hiện tại và bắt đầu phiên làm việc mới (hỏi lưu nếu có thay đổi)" aria-label="Dự án mới" data-testid="new-project">
        <FilePlus2 size={16} /> <span className="tb-label3">Dự án mới</span>
      </button>
      <div className="sep" />
      <button
        className="btn ghost"
        disabled={!canUndo}
        onClick={() => useEditor.getState().undo()}
        title={canUndo ? `Hoàn tác: ${undoLabel} (Ctrl+Z)` : 'Hoàn tác (Ctrl+Z)'}
      >
        <Undo2 size={16} /> <span className="tb-label">Hoàn tác</span>
      </button>
      <button
        className="btn ghost"
        disabled={!canRedo}
        onClick={() => useEditor.getState().redo()}
        title={canRedo ? `Làm lại: ${redoLabel} (Ctrl+Y)` : 'Làm lại (Ctrl+Y)'}
      >
        <Redo2 size={16} /> <span className="tb-label">Làm lại</span>
      </button>
      <div className="spacer" />
      <SubtitleButton />
      <button className="btn ghost accent-text" onClick={openStyleLearn} title="Học công thức dựng (nhịp cắt, hook, phụ đề, zoom, B-roll, nhạc) từ một video YouTube hoặc file mẫu" aria-label="AI học phong cách" data-testid="style-learn">
        <GraduationCap size={16} /> <span className="tb-long">AI học phong cách</span>
        <span className="tb-short">Học phong cách</span>
      </button>
      <HelpButton />
      <UpdateBadge />
      {/* 2.4 C: fixed accessible names — the labels hide on narrow windows (below 1320 / 1200 px) */}
      <button className="btn ghost" onClick={() => setDialog('settings', true)} title="Cài đặt API, công cụ, cập nhật ứng dụng" aria-label="Cài đặt">
        <Settings size={16} /> <span className="tb-label3">Cài đặt</span>
      </button>
      <button className="btn primary" disabled={!canExport} onClick={() => setDialog('export', true)} data-testid="open-export">
        <Download size={16} /> Xuất video
      </button>
    </header>
  );
}

/** 2.4: a newer version was found (start-up check, desktop only). */
function UpdateBadge() {
  const s = useAppUpdate((x) => x.s);
  if (!s || (s.state !== 'available' && s.state !== 'ready' && s.state !== 'downloading')) return null;
  const text = s.state === 'ready' ? `Cài bản ${s.version ?? 'mới'}` : s.state === 'downloading' ? `Đang tải ${Math.round((s.pct ?? 0) * 100)}%` : `Có bản ${s.version ?? 'mới'}`;
  return (
    <button className="btn ghost update-badge" onClick={() => setDialog('settings', true)} title="Mở Cài đặt → Cập nhật ứng dụng" data-testid="update-badge">
      <ArrowUpCircle size={16} /> {text}
    </button>
  );
}

function SubtitleButton() {
  const ready = useEditor((s) => s.sourceStatus === 'ready' && mainClips(s.doc).length > 0);
  const busy = useEditor((s) => s.tasks.some((t) => t.label === 'Tạo phụ đề tự động AI'));
  useSettings((s) => s.keys);
  const avail = subtitlesAvailable();
  const hint = !avail.ok ? avail.reason! : !ready ? 'Nạp video trước.' : 'Gửi âm thanh của phần đã dựng tới ElevenLabs để tạo phụ đề có mốc thời gian, đặt vào làn Phụ đề.';
  return (
    <span onMouseMove={(e) => showTip(e, hint)} onMouseLeave={hideTip} onClick={() => !avail.ok && setDialog('settings', true)}>
      <button className="btn ghost accent-text" disabled={!ready || !avail.ok || busy} onClick={() => void autoSubtitles()} data-testid="auto-subtitles" style={!ready || !avail.ok ? { pointerEvents: 'none' } : undefined} aria-label="Tạo phụ đề tự động AI">
        <Captions size={16} /> <span className="tb-long">Tạo phụ đề tự động AI</span>
        <span className="tb-short">Phụ đề AI</span>
      </button>
    </span>
  );
}
