import { useEffect, useState } from 'react';
import { Download, FolderOpen, Redo2, Save, Settings, Undo2 } from 'lucide-react';
import { setDialog, useEditor } from '../state/store';
import { openProjectDialog, saveProject } from '../state/actions';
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
        <span>{APP_NAME}</span>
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
        <FolderOpen size={16} /> Mở dự án
      </button>
      <button className="btn ghost" onClick={() => void saveProject()} title="Lưu dự án (Ctrl+S)">
        <Save size={16} /> Lưu
      </button>
      <div className="sep" />
      <button
        className="btn ghost"
        disabled={!canUndo}
        onClick={() => useEditor.getState().undo()}
        title={canUndo ? `Hoàn tác: ${undoLabel} (Ctrl+Z)` : 'Hoàn tác (Ctrl+Z)'}
      >
        <Undo2 size={16} /> Hoàn tác
      </button>
      <button
        className="btn ghost"
        disabled={!canRedo}
        onClick={() => useEditor.getState().redo()}
        title={canRedo ? `Làm lại: ${redoLabel} (Ctrl+Y)` : 'Làm lại (Ctrl+Y)'}
      >
        <Redo2 size={16} /> Làm lại
      </button>
      <div className="spacer" />
      <button className="btn ghost" onClick={() => setDialog('settings', true)} title="Cài đặt API và tùy chọn">
        <Settings size={16} /> Cài đặt
      </button>
      <button className="btn primary" disabled={!canExport} onClick={() => setDialog('export', true)} data-testid="open-export">
        <Download size={16} /> Xuất video
      </button>
    </header>
  );
}
