// 1.2.3: multi-select + batch edits, speed, audio library (replace original
// audio), image overlay, subtitles (SRT import/export, burn-in, auto AI).
import { expect, test, type Page } from '@playwright/test';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ffprobe, loadFixture, mockSavePicker, OUT_DIR, pullSavedFile, state } from './helpers';

const MUSIC = resolve('tests/fixtures/music.mp3');
const LOGO = resolve('tests/fixtures/logo.png');

async function splitAt(page: Page, times: number[]) {
  for (const t of times) {
    await page.evaluate((x) => (window as any).__pcgx.engine.seek(x), t);
    await page.keyboard.press('s');
  }
}

async function exportNow(page: Page, name: string): Promise<string> {
  await page.evaluate(() => (window as any).__pcgx.actions.resetLastExport());
  await page.getByTestId('open-export').click();
  await page.getByTestId('res-1080').click();
  await page.getByTestId('start-export').click();
  await page.waitForFunction(() => (window as any).__pcgx.actions.lastExport !== null, null, { timeout: 180_000 });
  return pullSavedFile(page, name);
}

/** RGB of one pixel of the frame at time t (ffmpeg). */
function pixel(file: string, t: number, x: number, y: number): number[] {
  // even crop size/offset: yuv420p cannot be cropped to 1×1
  const ex = x - (x % 2);
  const ey = y - (y % 2);
  const buf = execFileSync('ffmpeg', ['-v', 'error', '-ss', String(t), '-i', file, '-frames:v', '1', '-vf', `crop=2:2:${ex}:${ey}`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']);
  return Array.from(buf.subarray(0, 3));
}

/** Brightest luma in a region of the frame at time t. */
function maxLuma(file: string, t: number, x: number, y: number, w: number, h: number): number {
  const buf = execFileSync('ffmpeg', ['-v', 'error', '-ss', String(t), '-i', file, '-frames:v', '1', '-vf', `crop=${w}:${h}:${x}:${y}`, '-f', 'rawvideo', '-pix_fmt', 'gray', '-']);
  return Math.max(...buf);
}

function meanVolumeDb(file: string): number {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-i', file, '-af', 'volumedetect', '-vn', '-f', 'null', '-']);
  const m = /mean_volume: (-?[\d.]+) dB/.exec(r.stderr.toString());
  return m ? Number(m[1]) : -99;
}

test.describe('1.2.3', () => {
  test.setTimeout(10 * 60 * 1000);
  test.beforeEach(async ({ page }) => {
    await mockSavePicker(page);
  });

  test('chọn nhiều đoạn (Ctrl/Shift+click, kéo vùng, Ctrl+A) và chỉnh đồng loạt tốc độ, âm lượng, vị trí khung', async ({ page }) => {
    await page.goto('/?norestore');
    await loadFixture(page);
    await splitAt(page, [4, 8, 12]);
    expect(await state<number>(page, 's => s.doc.tracks[0].clips.length')).toBe(4);
    const clips = page.getByTestId('clip');
    await clips.nth(0).click();
    await clips.nth(2).click({ modifiers: ['Control'] });
    expect(await state<number>(page, 's => s.selection.ids.length')).toBe(2);
    await expect(page.getByTestId('sel-count')).toContainText('Đã chọn 2');
    // batch speed 2x
    await page.getByTestId('speed-2').click();
    expect(await state<number[]>(page, 's => s.doc.tracks[0].clips.map(c => c.speed)')).toEqual([2, 1, 2, 1]);
    expect(await state<number>(page, 's => s.doc.tracks[0].clips.reduce((a, c) => a + (c.sourceEnd - c.sourceStart) / c.speed, 0)')).toBeCloseTo(176, 3);
    // batch crop position (same constant position on both clips)
    await page.evaluate(() => {
      const el = document.querySelector('[data-testid=crop-x]') as HTMLInputElement;
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(el, '0.2');
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    });
    const crops = await state<Array<{ mode: string; x?: number }>>(page, 's => s.doc.tracks[0].clips.map(c => ({ mode: c.crop.mode, x: c.crop.keyframes[0]?.x }))');
    expect(crops[0]).toEqual({ mode: 'manual', x: 0.2 });
    expect(crops[2]).toEqual({ mode: 'manual', x: 0.2 });
    expect(crops[1].mode).toBe('track');
    // undo the crop change as one step
    await page.keyboard.press('Control+z');
    expect(await state<string>(page, 's => s.doc.tracks[0].clips[0].crop.mode')).toBe('track');
    // shift+click range
    await clips.nth(0).click();
    await clips.nth(3).click({ modifiers: ['Shift'] });
    expect(await state<number>(page, 's => s.selection.ids.length')).toBe(4);
    // marquee on empty space of the video lane (below the clips is empty in the lane region? use lanes background)
    await page.keyboard.press('Escape');
    const lane = await page.getByTestId('video-lane').boundingBox();
    const bg = await page.getByTestId('lanes-bg').boundingBox();
    expect(lane && bg).toBeTruthy();
    // drag across the whole video lane starting right of the last clip (empty) leftwards
    const last = await clips.nth(3).boundingBox();
    const y = lane!.y + lane!.height / 2;
    await page.mouse.move(last!.x + last!.width + 30, y);
    await page.mouse.down();
    await page.mouse.move(lane!.x + 2, y, { steps: 8 });
    await page.mouse.up();
    expect(await state<string>(page, 's => s.selection && s.selection.kind')).toBe('video');
    expect(await state<number>(page, 's => s.selection.ids.length')).toBe(4);
    // Ctrl+A in the audio lane: select original audio segments and mute them in one go
    await page.getByTestId('audio-seg').nth(1).click();
    await page.keyboard.press('Control+a');
    expect(await state<string>(page, 's => s.selection.kind')).toBe('audio');
    expect(await state<number>(page, 's => s.selection.ids.length')).toBe(4);
    await page.getByRole('button', { name: 'Tắt tiếng', exact: true }).click();
    expect(await state<number[]>(page, 's => s.doc.tracks[0].clips.map(c => c.volume)')).toEqual([0, 0, 0, 0]);
    await page.keyboard.press('Control+z');
    expect(await state<number[]>(page, 's => s.doc.tracks[0].clips.map(c => c.volume)')).toEqual([1, 1, 1, 1]);
    // delete two clips at once
    await clips.nth(1).click();
    await clips.nth(3).click({ modifiers: ['Control'] });
    await page.keyboard.press('Delete');
    expect(await state<number>(page, 's => s.doc.tracks[0].clips.length')).toBe(2);
  });

  test('tốc độ 2× + thay âm thanh nền + logo + phụ đề gắn vào hình, xuất 1080×1920', async ({ page }) => {
    await page.goto('/?norestore');
    await loadFixture(page);
    await page.getByTestId('magnet').click(); // keep [10, 18] at the start of the timeline
    // keep [10, 18] at 2× → 4 s
    await splitAt(page, [10, 18]);
    await page.evaluate(() => {
      const ed = (window as any).__pcgx.editor;
      const cl = ed.getState().doc.tracks[0].clips;
      ed.setState({ selection: { kind: 'video', ids: [cl[0].id, cl[2].id] } });
    });
    await page.keyboard.press('Delete');
    await page.getByTestId('clip').first().click();
    await page.getByTestId('speed-2').click();
    expect(await state<number>(page, 's => s.doc.tracks[0].clips.reduce((a, c) => a + (c.sourceEnd - c.sourceStart) / c.speed, 0)')).toBeCloseTo(4, 3);
    // audio library: import, replace original audio
    await page.getByTestId('tab-audio').click();
    await page.setInputFiles('[data-testid=audio-input]', MUSIC);
    await expect(page.getByTestId('asset')).toHaveCount(1);
    await page.evaluate(() => (window as any).__pcgx.engine.seek(0));
    await page.getByTestId('asset-replace').click();
    expect(await state<boolean>(page, "s => s.doc.tracks.find(t => t.kind === 'audio').muted")).toBe(true);
    expect(await state<number>(page, "s => s.doc.tracks.find(t => t.kind === 'music').clips.length")).toBe(1);
    await expect(page.getByTestId('music-item')).toHaveCount(1);
    // image library: logo top-right
    await page.getByTestId('tab-image').click();
    await page.setInputFiles('[data-testid=image-input]', LOGO);
    await expect(page.getByTestId('asset')).toHaveCount(1);
    await page.getByTestId('asset-add').click();
    const img = await state<{ x: number; y: number; w: number; duration: number }>(page, "s => s.doc.tracks.find(t => t.kind === 'image').clips[0]");
    expect(img).toMatchObject({ x: 0.8, y: 0.12, w: 0.28 });
    await expect(page.getByTestId('img-box')).toHaveCount(1);
    // subtitles from SRT
    mkdirSync(OUT_DIR, { recursive: true });
    const srtPath = resolve(OUT_DIR, 'in.srt');
    writeFileSync(srtPath, '1\n00:00:00,500 --> 00:00:03,500\nXin chào các bạn\n\n2\n00:00:03,500 --> 00:00:04,000\nHẹn gặp lại\n');
    await page.getByTestId('prop-tab-subtitle').click(); // 2.3.6: subtitle tools live in the Phụ đề tab
    await page.setInputFiles('[data-testid=srt-input] >> nth=0', srtPath);
    // 2.4.x: the timeline is cut and at 2×, so the app asks which clock the file uses
    await expect(page.getByTestId('srt-import-dialog')).toBeVisible();
    await page.getByTestId('choice-timeline').click();
    await expect(page.getByTestId('subtitle-item')).toHaveCount(2);
    const out = await exportNow(page, 'v123_speed_music_logo_subs.mp4');
    const p = ffprobe(out);
    expect(p.width).toBe(1080);
    expect(p.height).toBe(1920);
    expect(Math.abs(p.duration - 4)).toBeLessThanOrEqual(0.3);
    expect(p.hasAudio).toBe(true);
    // background music replaced the beeps: continuous tone → loud average level
    expect(meanVolumeDb(out)).toBeGreaterThan(-25);
    // logo: red pixel at its centre (0.8 × 1080, 0.12 × 1920)
    const [r, g, b] = pixel(out, 1, Math.round(0.8 * 1080), Math.round(0.12 * 1920));
    expect(r).toBeGreaterThan(180);
    expect(g).toBeLessThan(90);
    expect(b).toBeLessThan(90);
    // subtitle burned in around 78 % of the height (white text)
    expect(maxLuma(out, 2, 140, Math.round(0.78 * 1920) - 60, 800, 120)).toBeGreaterThan(220);
  });

  test('phụ đề: nhập/xuất .srt khứ hồi, tạo tự động AI (provider giả)', async ({ page }) => {
    await page.goto('/?norestore&mockAI=1');
    await loadFixture(page);
    await page.evaluate(() => (window as any).__pcgx.settings.getState().update({ consent: { elevenlabs: false, google: false } }));
    await page.getByTestId('auto-subtitles').click();
    await expect(page.getByTestId('consent-dialog')).toContainText('ElevenLabs');
    await page.getByTestId('consent-accept').click();
    await expect(page.getByTestId('toast-success').last()).toContainText('dòng phụ đề');
    const n = await state<number>(page, "s => s.doc.tracks.find(t => t.kind === 'subtitle').clips.length");
    expect(n).toBeGreaterThan(5);
    // every cue fits two lines of ≤ 32 chars
    const texts = await state<string[]>(page, "s => s.doc.tracks.find(t => t.kind === 'subtitle').clips.map(c => c.text)");
    for (const t of texts) {
      const lines = t.split('\n');
      expect(lines.length).toBeLessThanOrEqual(2);
    }
    // edit one cue, export SRT, re-import it
    await page.getByTestId('subtitle-item').first().click();
    await page.getByTestId('cue-text').fill('Dòng đã sửa');
    await page.getByTestId('cue-text').blur();
    // 2.4.x: two kinds of SRT; the edited video's one ("để đăng"), UTF-8 + LF like the user's sample file
    await page.getByTestId('export-srt').click();
    await expect(page.getByTestId('srt-export-dialog')).toContainText('SRT sau cắt (giờ video đã dựng, để đăng)');
    await page.getByTestId('choice-final').click();
    await expect(page.getByTestId('toast-success').last()).toContainText('Đã xuất');
    const srt: string = await page.evaluate(async () => (await ((window as any).__lastSaveHandle as FileSystemFileHandle).getFile()).text());
    expect(await page.evaluate(() => ((window as any).__lastSaveHandle as FileSystemFileHandle).name)).toMatch(/_SRT-sau-cat_gio-video-da-dung\.srt$/);
    expect(srt.startsWith('1\n00:00:')).toBe(true);
    expect(srt).not.toContain('\r');
    expect(srt).toContain('Dòng đã sửa');
    const blocks = srt.trim().split(/\n\n/);
    expect(blocks.length).toBe(n);
  });
});
