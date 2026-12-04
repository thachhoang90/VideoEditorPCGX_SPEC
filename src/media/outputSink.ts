// Where exported bytes go. Positional writes (MP4 header patched at the end).
import { electron } from '../platform/electron';
import type { SourceRef } from './source';

export interface OutputSink {
  name: string;
  write(position: number, data: Uint8Array): Promise<void>;
  close(): Promise<void>;
  abort(): Promise<void>;
  /** After close(): a reference to the written file for verification. */
  readBack(): Promise<SourceRef | null>;
  /** Human readable location. */
  location: string;
  /** Desktop app: absolute path of the file (2.4: FFmpeg post-processing). */
  path?: string;
}

export class SaveCancelled extends Error {
  constructor() {
    super('Đã hủy chọn nơi lưu');
  }
}

interface PickerWindow {
  showSaveFilePicker?: (opts: unknown) => Promise<FileSystemFileHandle>;
}

/** Ask the user where to save, and open a sink there. Must be called from a user gesture. */
export async function pickOutputSink(defaultName: string): Promise<OutputSink> {
  const el = electron();
  if (el) {
    const path = await el.showSaveDialog({ defaultPath: defaultName, filters: [{ name: 'Video MP4', extensions: ['mp4'] }] });
    if (!path) throw new SaveCancelled();
    return electronSink(path);
  }
  const w = window as unknown as PickerWindow;
  if (typeof w.showSaveFilePicker === 'function') {
    let handle: FileSystemFileHandle;
    try {
      handle = await w.showSaveFilePicker({
        suggestedName: defaultName,
        types: [{ description: 'Video MP4', accept: { 'video/mp4': ['.mp4'] } }],
      });
    } catch (e) {
      if ((e as DOMException)?.name === 'AbortError') throw new SaveCancelled();
      throw e;
    }
    return fileHandleSink(handle);
  }
  return opfsDownloadSink(defaultName);
}

export async function fileHandleSink(handle: FileSystemFileHandle): Promise<OutputSink> {
  const writable = await handle.createWritable();
  return {
    name: handle.name,
    location: handle.name,
    write: (position, data) => writable.write({ type: 'write', position, data: data as unknown as BufferSource }),
    close: () => writable.close(),
    abort: async () => {
      await writable.abort().catch(() => {});
      // Chrome creates the (empty) file when the picker returns: remove it too.
      await (handle as unknown as { remove?: () => Promise<void> }).remove?.().catch(() => {});
    },
    readBack: async () => ({ kind: 'file', file: await handle.getFile() }),
  };
}

/** Fallback for browsers without showSaveFilePicker: write to OPFS, then download. */
async function opfsDownloadSink(name: string): Promise<OutputSink> {
  const root = await navigator.storage.getDirectory();
  const tmpName = `export-${Date.now()}.mp4`;
  const handle = await root.getFileHandle(tmpName, { create: true });
  const inner = await fileHandleSink(handle);
  return {
    ...inner,
    name,
    location: `Thư mục Tải về (${name})`,
    close: async () => {
      await inner.close();
      const file = await handle.getFile();
      const url = URL.createObjectURL(file);
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => {
        URL.revokeObjectURL(url);
        void root.removeEntry(tmpName).catch(() => {});
      }, 60_000);
    },
    abort: async () => {
      await inner.abort();
      await root.removeEntry(tmpName).catch(() => {});
    },
  };
}

async function electronSink(path: string): Promise<OutputSink> {
  const el = electron()!;
  const fd = await el.openWrite(path);
  const name = path.split(/[\\/]/).pop() ?? path;
  return {
    name,
    location: path,
    path,
    write: (position, data) => el.write(fd, position, data),
    close: () => el.closeWrite(fd),
    abort: () => el.abortWrite(fd, path),
    readBack: async () => {
      const st = await el.statFile(path);
      if (!st) return null;
      const url = await el.registerMedia(path);
      return { kind: 'url', url, name, size: st.size };
    },
  };
}
