// Autosave the current session to IndexedDB every 30 s (when changed) and when
// the app is closed or hidden. On start the app offers to restore it.
import { AUTOSAVE_INTERVAL_MS } from '../config/app';
import { serializeProject } from '../core/project';
import { mainClips } from '../core/timeline';
import { useEditor } from '../state/store';
import { electron } from '../platform/electron';
import { idbDelete, idbGet, idbSet } from './idb';

const KEY = 'last';

export interface SavedSession {
  savedAt: string;
  name: string;
  json: string;
  sourceName?: string;
  clipCount: number;
}

let lastSavedRevision = -1;

export async function saveSessionNow(): Promise<void> {
  const { doc, analysis, transcript, review, revision } = useEditor.getState();
  if (!doc.source && mainClips(doc).length === 0) return;
  if (revision === lastSavedRevision) return;
  const json = serializeProject(doc, analysis, transcript, review);
  const session: SavedSession = {
    savedAt: new Date().toISOString(),
    name: doc.name,
    json,
    sourceName: doc.source?.name,
    clipCount: mainClips(doc).length,
  };
  await idbSet('sessions', KEY, session);
  lastSavedRevision = revision;
}

export function loadSession(): Promise<SavedSession | undefined> {
  return idbGet<SavedSession>('sessions', KEY);
}

export function clearSession(): Promise<void> {
  return idbDelete('sessions', KEY);
}

/** Mark the current state as already saved (e.g. right after a restore). */
export function markSessionClean(): void {
  lastSavedRevision = useEditor.getState().revision;
}

export function startAutosave(): () => void {
  const timer = window.setInterval(() => void saveSessionNow().catch(() => {}), AUTOSAVE_INTERVAL_MS);
  const onHide = () => {
    if (document.visibilityState === 'hidden') void saveSessionNow().catch(() => {});
  };
  const onUnload = () => void saveSessionNow().catch(() => {});
  document.addEventListener('visibilitychange', onHide);
  window.addEventListener('pagehide', onUnload);
  window.addEventListener('beforeunload', onUnload);
  electron()?.onBeforeClose(() => saveSessionNow().catch(() => {}));
  return () => {
    clearInterval(timer);
    document.removeEventListener('visibilitychange', onHide);
    window.removeEventListener('pagehide', onUnload);
    window.removeEventListener('beforeunload', onUnload);
  };
}
