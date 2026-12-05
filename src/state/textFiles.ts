// Save a text file (review script .txt, .srt): the Windows app asks where with
// its own dialog; the browser uses the save picker when it has one, otherwise
// a download.
import { electron } from '../platform/electron';

export interface TextFileKind {
  /** Shown in the save dialog ("Phụ đề SRT"). */
  label: string;
  ext: 'txt' | 'srt';
  mime: string;
}

export const TXT: TextFileKind = { label: 'Văn bản', ext: 'txt', mime: 'text/plain' };
export const SRT: TextFileKind = { label: 'Phụ đề SRT', ext: 'srt', mime: 'application/x-subrip' };

/** A file name from a project / video name (no characters Windows refuses). */
export function safeFileName(s: string, fallback = 'du-an'): string {
  return s.replace(/\.[^.]{1,5}$/, '').replace(/[\\/:*?"<>|]/g, '_').trim() || fallback;
}

/** true when the file was written, false when the user closed the dialog. */
export async function saveTextFile(name: string, text: string, kind: TextFileKind): Promise<boolean> {
  const el = electron();
  if (el) {
    const p = await el.showSaveDialog({ defaultPath: name, filters: [{ name: kind.label, extensions: [kind.ext] }] });
    if (!p) return false;
    await el.writeTextFile(p, text);
    return true;
  }
  const w = window as unknown as { showSaveFilePicker?: (o: unknown) => Promise<FileSystemFileHandle> };
  if (typeof w.showSaveFilePicker === 'function') {
    try {
      const h = await w.showSaveFilePicker({ suggestedName: name, types: [{ description: kind.label, accept: { [kind.mime]: [`.${kind.ext}`] } }] });
      const wr = await h.createWritable();
      await wr.write(text);
      await wr.close();
      return true;
    } catch (e) {
      if ((e as DOMException)?.name === 'AbortError') return false;
      throw e;
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: `${kind.mime};charset=utf-8` }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  return true;
}
