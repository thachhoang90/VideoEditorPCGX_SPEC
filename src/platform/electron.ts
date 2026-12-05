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

/** 2.4: command line tools the desktop app uses. */
export type ToolName = 'ffmpeg' | 'ffprobe' | 'yt-dlp';

export interface ToolInfo {
  name: ToolName;
  /** null = not found. */
  path: string | null;
  version: string | null;
  /** Where it was found: $PCGX_* (tests), shipped with the app, the app's data folder, or the system PATH. */
  origin: 'env' | 'bundled' | 'data' | 'system' | null;
  license: string;
  /** Where its source code / licence is published. */
  sourceUrl: string;
}

export interface ToolsStatus {
  tools: ToolInfo[];
  /** Folder where the app keeps its own tools (yt-dlp updates, a user-supplied ffmpeg). */
  dataDir: string;
  /** "full" = installer with FFmpeg / yt-dlp; "lite" = portable without them. */
  edition: 'full' | 'lite';
  appVersion: string;
}

export type ToolJobResult<T> = ({ ok: true } & T) | { ok: false; code: 'NO_FFMPEG' | 'FAILED' | 'CANCELLED'; message: string; detail?: string };

export interface ToolsProgress {
  job: 'proxy' | 'audio' | 'ytdlp';
  pct: number;
  stage?: string;
}

/** 2.4: app self-update (installer build: download + install; portable: only tells). */
export interface AppUpdateState {
  state: 'idle' | 'checking' | 'none' | 'available' | 'downloading' | 'ready' | 'error' | 'unsupported';
  version?: string;
  current: string;
  /** Installer build only: the update can be downloaded and installed by the app. */
  canInstall: boolean;
  pct?: number;
  message?: string;
  url?: string;
}

/** A frame of the graphics layer: the non-transparent box, BGRA premultiplied. */
export interface GfxFrame {
  x: number;
  y: number;
  w: number;
  h: number;
  data: Uint8Array;
}

export interface GfxStats {
  frames: number;
  empty: number;
  /** 2.4 C: frames answered "same" (graphics unchanged). */
  reused?: number;
  retries: number;
  ms: number;
  scale: number;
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
  /** 2.4: tools (Cài đặt → Công cụ). */
  toolsStatus(): Promise<ToolsStatus>;
  toolsCheckYtdlp(): Promise<{ current: string | null; latest: string | null; error?: string }>;
  toolsUpdateYtdlp(): Promise<{ ok: boolean; version: string | null; message: string }>;
  toolsOpenFolder(): Promise<void>;
  toolsCancel(): Promise<void>;
  onToolsProgress(cb: (p: ToolsProgress) => void): void;
  /** H.264 proxy of a video the app cannot decode (kept in the data folder, reused). */
  makeProxy(input: string): Promise<ToolJobResult<{ path: string; reused: boolean }>>;
  /** Exported file: loudness normalisation (−14 LUFS, 2 passes) and / or voice noise reduction, in place. */
  audioPost(file: string, opts: { loudnorm: boolean; denoise: boolean; audioBitrate: number }): Promise<ToolJobResult<{ before?: number; after?: number; truePeak?: number }>>;
  /** 2.4 E: copy of the video with its sound processed (tab Âm thanh), reused when it exists. */
  audioFxCopy?(file: string, opts: { loudnorm: boolean; denoise: boolean }): Promise<ToolJobResult<{ path: string; reused: boolean; before?: number; after?: number; truePeak?: number }>>;
  /** 2.4 E: open the folder of a file with the file selected (after an export). */
  showItemInFolder?(file: string): Promise<void>;
  updateState(): Promise<AppUpdateState>;
  updateCheck(): Promise<AppUpdateState>;
  updateDownload(): Promise<AppUpdateState>;
  updateInstall(): Promise<void>;
  onUpdateState(cb: (s: AppUpdateState) => void): void;
  openExternal(url: string): Promise<void>;
  /** 2.4 B: graphics layer of the export (offscreen window in the main process). */
  gfxOpen?(args: { html: string; scene: unknown; fonts: unknown; width: number; height: number }): Promise<{ id: number; scale: number }>;
  gfxFrame?(id: number, t: number): Promise<GfxFrame | null | { same: true }>;
  gfxClose?(id: number): Promise<GfxStats | null>;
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
