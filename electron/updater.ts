// 2.4 — app updates from GitHub Releases.
// - Installer build (NSIS, per user): electron-updater downloads the new
//   installer and runs it when the user presses "Cài đặt và khởi động lại"
//   (or when the app quits).
// - Portable build: it cannot replace itself; the app only reads the version
//   of the latest release (latest.yml) and offers the download page.
// Tests: PCGX_UPDATE_URL = a folder serving latest.yml (+ the installer);
// PCGX_UPDATE_AUTOTEST=1 checks, downloads and installs silently on start.
import { app, net, shell, type BrowserWindow } from 'electron';
import { autoUpdater } from 'electron-updater';
import { compareAppVersions, parseLatestYml } from './toolsCore';

export const RELEASES = { owner: 'thachhoang90', repo: 'VideoEditorPCGX_SPEC' };
const RELEASE_PAGE = `https://github.com/${RELEASES.owner}/${RELEASES.repo}/releases/latest`;

export interface UpdateState {
  state: 'idle' | 'checking' | 'none' | 'available' | 'downloading' | 'ready' | 'error' | 'unsupported';
  version?: string;
  current: string;
  canInstall: boolean;
  pct?: number;
  message?: string;
  url?: string;
}

let getWin: () => BrowserWindow | null = () => null;
let state: UpdateState = { state: 'idle', current: '0.0.0', canInstall: false };

export function isPortable(): boolean {
  return !!process.env.PORTABLE_EXECUTABLE_FILE;
}

/** The installer build on Windows can update itself; everything else only tells. */
function installable(): boolean {
  return process.platform === 'win32' && app.isPackaged && !isPortable();
}

function set(patch: Partial<UpdateState>): UpdateState {
  state = { ...state, ...patch };
  getWin()?.webContents.send('update:state', state);
  return state;
}

export function updateState(): UpdateState {
  return state;
}

export function initUpdater(win: () => BrowserWindow | null): void {
  getWin = win;
  state = { state: 'idle', current: app.getVersion(), canInstall: installable(), url: RELEASE_PAGE };
  if (state.canInstall) {
    autoUpdater.autoDownload = false;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.logger = null;
    if (process.env.PCGX_UPDATE_URL) autoUpdater.setFeedURL({ provider: 'generic', url: process.env.PCGX_UPDATE_URL });
    autoUpdater.on('checking-for-update', () => set({ state: 'checking', message: undefined }));
    autoUpdater.on('update-available', (i) => set({ state: 'available', version: i.version }));
    autoUpdater.on('update-not-available', () => set({ state: 'none' }));
    autoUpdater.on('download-progress', (p) => set({ state: 'downloading', pct: Math.max(0, Math.min(1, p.percent / 100)) }));
    autoUpdater.on('update-downloaded', (i) => set({ state: 'ready', version: i.version, pct: 1 }));
    autoUpdater.on('error', (e) => set({ state: 'error', message: explain(e) }));
  }
  if (process.env.PCGX_UPDATE_AUTOTEST === '1' && state.canInstall) {
    // CI: install the newer build served at PCGX_UPDATE_URL without asking
    void (async () => {
      const r = await autoUpdater.checkForUpdates().catch(() => null);
      if (!r?.isUpdateAvailable) return app.exit(3);
      await autoUpdater.downloadUpdate();
      autoUpdater.quitAndInstall(true, false);
    })();
    return;
  }
  if (!process.env.PCGX_NO_AUTO_UPDATE && app.isPackaged) setTimeout(() => void checkUpdate(true), 15_000);
}

function explain(e: unknown): string {
  const m = (e as Error)?.message ?? String(e);
  if (/ENOTFOUND|ECONNREFUSED|ETIMEDOUT|net::ERR_/i.test(m)) return 'Không kết nối được tới GitHub để kiểm tra bản mới.';
  if (/No published versions/i.test(m)) return 'Chưa có bản phát hành nào trên GitHub.';
  // Releases up to 2.3.8 carry only the portable .exe, without latest.yml.
  if (/404|Cannot find latest/i.test(m)) return 'Bản phát hành mới nhất trên GitHub chưa có file cập nhật (latest.yml): bản phát hành trước 2.4 không dùng để tự cập nhật được.';
  return `Không kiểm tra được bản mới: ${m.split('\n')[0].slice(0, 160)}`;
}

/** Version of the latest release, from its latest.yml (portable build, Linux, tests). */
async function latestVersion(): Promise<string | null> {
  const base = (process.env.PCGX_UPDATE_URL || `https://github.com/${RELEASES.owner}/${RELEASES.repo}/releases/latest/download`).replace(/\/$/, '');
  const res = await net.fetch(`${base}/latest.yml`);
  if (res.status === 404) throw new Error('404');
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return parseLatestYml(await res.text());
}

/** Check now. quiet = start-up check: errors stay in the state, nothing pops up. */
export async function checkUpdate(quiet = false): Promise<UpdateState> {
  if (state.state === 'downloading' || state.state === 'ready') return state;
  if (state.canInstall) {
    set({ state: 'checking', message: undefined });
    try {
      await autoUpdater.checkForUpdates();
    } catch (e) {
      set({ state: 'error', message: explain(e) });
    }
    return state;
  }
  if (!app.isPackaged && !process.env.PCGX_UPDATE_URL) return set({ state: 'unsupported', message: 'Bản chạy thử (chưa đóng gói) không kiểm tra cập nhật.' });
  set({ state: 'checking', message: undefined });
  try {
    const v = await latestVersion();
    if (v && compareAppVersions(v, state.current) > 0) return set({ state: 'available', version: v, url: RELEASE_PAGE });
    return set({ state: 'none', version: v ?? undefined });
  } catch (e) {
    return set({ state: quiet ? 'idle' : 'error', message: explain(e) });
  }
}

export async function downloadUpdate(): Promise<UpdateState> {
  if (!state.canInstall) {
    await shell.openExternal(state.url ?? RELEASE_PAGE);
    return state;
  }
  set({ state: 'downloading', pct: 0 });
  try {
    await autoUpdater.downloadUpdate();
  } catch (e) {
    set({ state: 'error', message: explain(e) });
  }
  return state;
}

export function installUpdate(): void {
  if (state.canInstall && state.state === 'ready') autoUpdater.quitAndInstall(false, true);
}
