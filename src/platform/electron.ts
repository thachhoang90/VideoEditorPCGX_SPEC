// Bridge to the Electron preload API (window.pcgx). Undefined on the web.

export interface ElectronHttpRequest {
  id: string;
  url: string;
  method: string;
  headers: Record<string, string>;
  body?: string | ArrayBuffer | { multipart: Array<{ name: string; value?: string; file?: { name: string; type: string; data: ArrayBuffer } }> };
}

export interface ElectronHttpResponse {
  status: number;
  statusText: string;
  headers: Record<string, string>;
  body: string;
}

export interface PcgxBridge {
  isElectron: true;
  platform: string;
  getPathForFile(file: File): string;
  showSaveDialog(opts: { defaultPath?: string; filters?: Array<{ name: string; extensions: string[] }> }): Promise<string | null>;
  showOpenDialog(opts: { filters?: Array<{ name: string; extensions: string[] }> }): Promise<string | null>;
  openWrite(path: string): Promise<number>;
  write(fd: number, position: number, data: Uint8Array): Promise<void>;
  closeWrite(fd: number): Promise<void>;
  abortWrite(fd: number, path: string): Promise<void>;
  readTextFile(path: string): Promise<string>;
  writeTextFile(path: string, text: string): Promise<void>;
  statFile(path: string): Promise<{ size: number; mtimeMs: number } | null>;
  /** Register a local media file and get a media:// URL that supports Range. */
  registerMedia(path: string): Promise<string>;
  secretGet(name: string): Promise<string>;
  secretSet(name: string, value: string): Promise<void>;
  http(req: ElectronHttpRequest): Promise<ElectronHttpResponse>;
  httpAbort(id: string): Promise<void>;
  onBeforeClose(cb: () => Promise<void> | void): void;
  /** "AI học phong cách" (2.3.6): yt-dlp helpers. */
  styleTool(): Promise<{ path: string; version: string; bundled?: boolean } | null>;
  styleInstallTool(): Promise<{ path: string; version: string }>;
  /** 2.3.8: update the app's yt-dlp (or download it again). */
  styleUpdateTool(): Promise<{ path: string; version: string }>;
  styleDownload(
    url: string,
  ): Promise<
    | { ok: true; dir: string; path: string; audioPath?: string; title: string; notes?: string[] }
    | { ok: false; code: 'NO_TOOL' | 'FAILED' | 'CANCELLED'; message: string; detail?: string; canUpdate?: boolean }
  >;
  styleCancel(): Promise<void>;
  styleCleanup(dir: string): Promise<boolean>;
  onStyleProgress(cb: (p: { pct: number }) => void): void;
}

declare global {
  interface Window {
    pcgx?: PcgxBridge;
  }
}

export function electron(): PcgxBridge | undefined {
  return typeof window !== 'undefined' ? window.pcgx : undefined;
}

export const isElectron = (): boolean => !!electron();
