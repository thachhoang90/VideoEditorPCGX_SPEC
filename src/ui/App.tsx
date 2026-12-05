import { useEffect, useRef, useState } from 'react';
import { TopBar } from './TopBar';
import { LeftPanel } from './LeftPanel';
import { PreviewPanel } from './PreviewPanel';
import { RightPanel } from './RightPanel';
import { Timeline } from './timeline/Timeline';
import { Overlays } from './Overlays';
import { ExportDialog } from './ExportDialog';
import { SettingsDialog } from './SettingsDialog';
import { watchAppUpdate } from '../state/appUpdate';
import { RestoreDialog } from './RestoreDialog';
import { ConsentDialog } from './ConsentDialog';
import { ChoiceDialog } from './ChoiceDialog';
import { StyleLearnDialog } from './StyleLearnDialog';
import { CutTextDialog } from './CutTextDialog';
import { ReviewDialog } from './ReviewDialog';
import { mockMode } from '../ai/mock';
import { useShortcuts } from './useShortcuts';
import { useEditor } from '../state/store';
import { importVideo } from '../state/actions';
import { importAssets } from '../state/assetActions';
import { isAudioFile, isImageFile } from '../media/assets';
import { startAutosave } from '../storage/autosave';
import { useSettings } from '../storage/settings';
import { browserSupport } from '../platform/browser';
import { installTestHooks } from '../platform/testHooks';
import { watchDucking } from '../state/audioActions';
import { watchMissingSounds } from '../state/soundActions';
import { PanelResizers, useFittedLayout } from './PanelResizers';
import { installAudioFxSync } from '../state/audioFxActions';

export function App() {
  const dialogs = useEditor((s) => s.dialogs);
  const [dragOver, setDragOver] = useState(false);
  const [support] = useState(browserSupport);
  const appRef = useRef<HTMLDivElement>(null);
  const sizes = useFittedLayout(appRef);
  useShortcuts();

  useEffect(() => {
    void useSettings.getState().loadKeys();
    installTestHooks();
    watchAppUpdate();
    installAudioFxSync();
    const stopDuck = watchDucking();
    const stopSounds = watchMissingSounds();
    const stopSave = startAutosave();
    return () => {
      stopDuck();
      stopSounds();
      stopSave();
    };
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
      const files = Array.from(e.dataTransfer?.files ?? []);
      if (!files.length) return;
      const media = files.filter((f) => isAudioFile(f) || isImageFile(f));
      if (media.length) void importAssets(media);
      const video = files.find((f) => !isAudioFile(f) && !isImageFile(f));
      if (!video) return;
      const st = useEditor.getState();
      const relink = st.sourceStatus === 'missing' && !!st.doc.source;
      void importVideo({ kind: 'file', file: video }, { relink });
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
      {mockMode() && <div className="banner info">Chế độ kiểm thử: AI dùng provider giả lập (?mockAI), không gửi dữ liệu ra ngoài.</div>}
      <div
        className="app"
        ref={appRef}
        style={
          {
            ...(!support.ok || mockMode() ? { height: `calc(100% - ${29 * ((support.ok ? 0 : 1) + (mockMode() ? 1 : 0))}px)` } : {}),
            '--left-w': `${sizes.leftW}px`,
            '--right-w': `${sizes.rightW}px`,
            '--timeline-h': `${sizes.timelineH}px`,
          } as React.CSSProperties
        }
      >
        <TopBar />
        <LeftPanel />
        <PreviewPanel />
        <RightPanel />
        <Timeline />
        <PanelResizers appRef={appRef} sizes={sizes} />
      </div>
      <Overlays />
      {dialogs.export && <ExportDialog />}
      {dialogs.settings && <SettingsDialog />}
      <RestoreDialog />
      <ConsentDialog />
      <StyleLearnDialog />
      <CutTextDialog />
      <ReviewDialog />
      <ChoiceDialog />
      {dragOver && <div className="drag-overlay">Thả video, âm thanh hoặc ảnh vào đây</div>}
    </>
  );
}
