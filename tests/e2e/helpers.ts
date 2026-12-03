import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import type { Page } from '@playwright/test';

export const FIXTURE = resolve('tests/fixtures/sample_3min.mp4');
export const HEVC_FIXTURE = resolve('tests/fixtures/sample_hevc.mp4');
export const OUT_DIR = resolve('test-results/e2e-out');

/** Replace the native save dialog with a file in the Origin Private File System. */
export async function mockSavePicker(page: Page): Promise<void> {
  await page.addInitScript(() => {
    (window as any).showSaveFilePicker = async (opts: any) => {
      const root = await navigator.storage.getDirectory();
      const h = await root.getFileHandle(opts?.suggestedName || 'out.bin', { create: true });
      (window as any).__lastSaveHandle = h;
      return h;
    };
  });
}

export async function loadFixture(page: Page, file = FIXTURE): Promise<void> {
  // the file input lives in the Video tab of the left panel
  if (!(await page.locator('[data-testid=file-input]').count())) await page.getByTestId('tab-video').click();
  await page.setInputFiles('[data-testid=file-input]', file);
  await page.waitForFunction(() => (window as any).__pcgx?.editor.getState().sourceStatus === 'ready', null, { timeout: 60_000 });
}

/** 2.2.5: analysis no longer starts on import — press "Chạy phân tích video" and wait. */
export async function runAnalysis(page: Page, timeout = 12 * 60 * 1000): Promise<void> {
  if (!(await page.locator('[data-testid=run-analysis]').count())) await page.getByTestId('tab-video').click();
  await page.getByTestId('run-analysis').click();
  await page.waitForFunction(() => (window as any).__pcgx.editor.getState().analysis?.done?.video === true, null, { timeout });
}

export function state<T>(page: Page, fn: string): Promise<T> {
  return page.evaluate(`(() => { const s = window.__pcgx.editor.getState(); return (${fn})(s); })()`) as Promise<T>;
}

/** Copy the last file written via the mocked save picker to disk. */
export async function pullSavedFile(page: Page, name: string): Promise<string> {
  const b64: string = await page.evaluate(async () => {
    const h = (window as any).__lastSaveHandle as FileSystemFileHandle;
    const f = await h.getFile();
    const buf = new Uint8Array(await f.arrayBuffer());
    let s = '';
    for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    return btoa(s);
  });
  const out = resolve(OUT_DIR, name);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, Buffer.from(b64, 'base64'));
  return out;
}

export interface Probe {
  duration: number;
  width: number;
  height: number;
  hasAudio: boolean;
}

export function ffprobe(file: string): Probe {
  const json = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type,width,height', '-of', 'json', file]).toString();
  const j = JSON.parse(json);
  const v = j.streams.find((s: any) => s.codec_type === 'video');
  return {
    duration: Number(j.format.duration),
    width: v?.width ?? 0,
    height: v?.height ?? 0,
    hasAudio: j.streams.some((s: any) => s.codec_type === 'audio'),
  };
}
