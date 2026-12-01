import { useEffect, useState } from 'react';
import { TopBar } from './TopBar';
import { LeftPanel } from './LeftPanel';
import { PreviewPanel } from './PreviewPanel';
import { RightPanel } from './RightPanel';
import { Timeline } from './timeline/Timeline';
import { Overlays } from './Overlays';
import { ExportDialog } from './ExportDialog';
import { SettingsDialog } from './SettingsDialog';
import { RestoreDialog } from './RestoreDialog';
import { useShortcuts } from './useShortcuts';
import { useEditor } from '../state/store';
import { importVideo } from '../state/actions';
import { startAutosave } from '../storage/autosave';
import { useSettings } from '../storage/settings';
import { browserSupport } from '../platform/browser';
import { installTestHooks } from '../platform/testHooks';

export function App() {
  const dialogs = useEditor((s) => s.dialogs);
  const [dragOver, setDragOver] = useState(false);
  const [support] = useState(browserSupport);
  useShortcuts();

  useEffect(() => {
    void useSettings.getState().loadKeys();
    installTestHooks();
    return startAutosave();
  }, []);

  useEffect(() => {
    const onDragOver = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes('Files')) {
        e.preventDefault();
        setDragOver(true);
      }
    };
    const onLeave = (e: DragEvent) => {
      if (!e.relatedTarget) setDragOver(false);
    };
    const onDrop = (e: DragEvent) => {
      e.preventDefault();
      setDragOver(false);
      const f = e.dataTransfer?.files?.[0];
      if (!f) return;
      const st = useEditor.getState();
      const relink = st.sourceStatus === 'missing' && !!st.doc.source;
      void importVideo({ kind: 'file', file: f }, { relink });
    };
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, []);

  return (
    <>
      {!support.ok && <div className="banner">{support.message}</div>}
      <div className="app" style={!support.ok ? { height: 'calc(100% - 29px)' } : undefined}>
        <TopBar />
        <LeftPanel />
        <PreviewPanel />
        <RightPanel />
        <Timeline />
      </div>
      <Overlays />
      {dialogs.export && <ExportDialog />}
      {dialogs.settings && <SettingsDialog />}
      <RestoreDialog />
      {dragOver && <div className="drag-overlay">Thả video vào đây để nạp</div>}
    </>
  );
}
