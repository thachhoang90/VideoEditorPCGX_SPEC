// Preload: exposes a minimal, typed bridge as window.pcgx (see src/platform/electron.ts).
import { contextBridge, ipcRenderer, webUtils } from 'electron';

const invoke = (channel: string, ...args: unknown[]) => ipcRenderer.invoke(channel, ...args);

contextBridge.exposeInMainWorld('pcgx', {
  isElectron: true,
  platform: process.platform,
  getPathForFile: (file: File) => webUtils.getPathForFile(file),
  showSaveDialog: (opts: unknown) => invoke('dialog:save', opts),
  showOpenDialog: (opts: unknown) => invoke('dialog:open', opts),
  openWrite: (p: string) => invoke('file:openWrite', p),
  write: (fd: number, position: number, data: Uint8Array) => invoke('file:write', fd, position, data),
  closeWrite: (fd: number) => invoke('file:closeWrite', fd),
  abortWrite: (fd: number, p: string) => invoke('file:abortWrite', fd, p),
  readTextFile: (p: string) => invoke('file:readText', p),
  writeTextFile: (p: string, text: string) => invoke('file:writeText', p, text),
  statFile: (p: string) => invoke('file:stat', p),
  registerMedia: (p: string) => invoke('media:register', p),
  secretGet: (name: string) => invoke('secret:get', name),
  secretSet: (name: string, value: string) => invoke('secret:set', name, value),
  http: (req: unknown) => invoke('http:request', req),
  httpAbort: (id: string) => invoke('http:abort', id),
  styleTool: () => invoke('style:tool'),
  styleInstallTool: () => invoke('style:installTool'),
  styleUpdateTool: () => invoke('style:updateTool'),
  styleDownload: (url: string) => invoke('style:download', url),
  styleCancel: () => invoke('style:cancel'),
  styleCleanup: (dir: string) => invoke('style:cleanup', dir),
  onStyleProgress: (cb: (p: { pct: number }) => void) => {
    ipcRenderer.removeAllListeners('style:progress');
    ipcRenderer.on('style:progress', (_e, p) => cb(p));
  },
  onBeforeClose: (cb: () => Promise<void> | void) => {
    ipcRenderer.removeAllListeners('app:before-close');
    ipcRenderer.on('app:before-close', async () => {
      try {
        await cb();
      } finally {
        ipcRenderer.send('app:close-ready');
      }
    });
  },
});
