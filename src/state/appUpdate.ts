// 2.4 — app update state in the renderer (desktop only). The main process
// checks GitHub Releases 15 s after start; when a newer version exists the
// top bar shows a small button that opens Cài đặt → Cập nhật ứng dụng.
import { create } from 'zustand';
import { electron, type AppUpdateState } from '../platform/electron';

export const useAppUpdate = create<{ s: AppUpdateState | null }>(() => ({ s: null }));

let started = false;

export function watchAppUpdate(): void {
  const el = electron();
  if (!el || started || typeof el.updateState !== 'function') return;
  started = true;
  el.onUpdateState((s) => useAppUpdate.setState({ s }));
  void el.updateState().then((s) => useAppUpdate.setState({ s }));
}

export function setUpdateState(s: AppUpdateState): void {
  useAppUpdate.setState({ s });
}
