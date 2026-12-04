// 2.4 (giai đoạn A): "Video phủ" — a screen recording in a macOS window frame
// over the talking-head video, sliding in with keyframes; the preview and the
// exported file must show the same picture. Also: the lane with rows, the
// properties tab, drag on the preview (auto keyframe), phone frame + 3D tilt,
// export options that need the desktop app.
import { expect, test, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ffprobe, loadFixture, mockSavePicker, OUT_DIR, pullSavedFile, state } from './helpers';

const SCREEN = resolve('tests/fixtures/screen_rec.mp4');
const LOGO = resolve('tests/fixtures/logo.png');

const overlays = (page: Page) => state<any[]>(page, "s => s.doc.tracks.find(t => t.kind === 'overlay').clips");

async function keepFirstSeconds(page: Page, t: number) {
  await page.evaluate((x) => (window as any).__pcgx.engine.seek(x), t);
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('s');
  await page.evaluate(() => {
    const ed = (window as any).__pcgx.editor;
    ed.setState({ selection: { kind: 'video', ids: [ed.getState().doc.tracks[0].clips[1].id] } });
  });
  await page.keyboard.press('Delete');
  expect(await state<number>(page, 's => s.doc.tracks[0].clips.length')).toBe(1);
}

/** Seek, wait until the main video and every overlay video show the exact frame, then read the preview canvas. */
async function previewFrame(page: Page, t: number, name: string): Promise<{ file: string; w: number; h: number }> {
  await page.evaluate((x) => (window as any).__pcgx.engine.seek(x), t);
  await page.waitForFunction(
    () => {
      const e = (window as any).__pcgx.engine;
      return e.overlaysSettled() && !e.video.seeking && e.video.readyState >= 2;
    },
    null,
    { timeout: 20_000 },
  );
  const r = await page.evaluate(
    () =>
      new Promise<{ url: string; w: number; h: number }>((done) => {
        const e = (window as any).__pcgx.engine;
        e.requestDraw();
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            const c = document.querySelector('[data-testid=preview-canvas]') as HTMLCanvasElement;
            done({ url: c.toDataURL('image/png'), w: c.width, h: c.height });
          }),
        );
      }),
  );
  const file = resolve(OUT_DIR, name);
  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(file, Buffer.from(r.url.split(',')[1], 'base64'));
  return { file, w: r.w, h: r.h };
}

function rgb(args: string[]): Buffer {
  return execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', ...args, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 64 * 1024 * 1024 });
}

/** Frame n of a video, scaled to w × h. */
function videoFrame(file: string, n: number, w: number, h: number): Buffer {
  return rgb(['-i', file, '-vf', `select=eq(n\\,${n}),scale=${w}:${h}:flags=area`, '-frames:v', '1']);
}

function pngPixels(file: string): Buffer {
  return rgb(['-i', file, '-frames:v', '1']);
}

/** Mean absolute difference per channel (0..255). */
function mad(a: Buffer, b: Buffer): number {
  expect(a.length).toBe(b.length);
  let s = 0;
  for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]);
  return s / a.length;
}

test.describe('2.4 — Video phủ', () => {
  test.setTimeout(8 * 60 * 1000);
  test.beforeEach(async ({ page }) => {
    await mockSavePicker(page);
  });

  test('quay màn hình trong khung cửa sổ macOS trượt vào bằng keyframe: xem trước khớp file xuất', async ({ page }) => {
    await page.goto('/?norestore');
    await loadFixture(page);
    await keepFirstSeconds(page, 6);

    // the "Video phụ" library of the Video tab
    await page.setInputFiles('[data-testid=video-input]', SCREEN);
    const lib = page.getByTestId('video-library');
    await expect(lib.getByTestId('asset')).toHaveCount(1);
    await expect(lib.getByTestId('asset')).toContainText('1280×800');
    expect(await state<any>(page, "s => s.doc.assets.find(a => a.kind === 'video')")).toMatchObject({ width: 1280, height: 800, hasAudio: true });
    await page.evaluate(() => (window as any).__pcgx.engine.seek(1));
    await lib.getByTestId('asset-add').click();
    let ov = await overlays(page);
    expect(ov).toHaveLength(1);
    expect(ov[0].start).toBeCloseTo(1, 3);
    await expect(page.getByTestId('overlay-item')).toHaveCount(1);
    await expect(page.getByTestId('overlay-editor')).toBeVisible();

    // macOS window, a title, slide in from below (0.5 s)
    await page.getByTestId('ov-frame-mac').click();
    await page.getByTestId('ov-frame-title').fill('Bản ghi màn hình');
    await page.getByTestId('ov-frame-title').press('Enter');
    await page.getByTestId('ov-enter').click();
    ov = await overlays(page);
    expect(ov[0].frame).toBe('mac');
    expect(ov[0].frameTitle).toBe('Bản ghi màn hình');
    expect(ov[0].keyframes.map((k: any) => k.t)).toEqual([0, 0.5]);
    expect(ov[0].keyframes[0].y).toBeGreaterThan(ov[0].keyframes[1].y + 0.5);
    await expect(page.locator('[data-testid=overlay-item] .ov-kf')).toHaveCount(2);

    // preview at two frames: in the middle of the slide (frame 36 = 1.2 s) and at rest (frame 90 = 3 s)
    const p1 = await previewFrame(page, 1.2, 'v24-preview-1.2.png');
    const p2 = await previewFrame(page, 3.0, 'v24-preview-3.0.png');
    await page.screenshot({ path: 'test-results/v24-overlay-mac.png' });

    // export 720p
    await page.evaluate(() => ((window as any).__pcgx.actions.lastExport = null));
    await page.getByTestId('open-export').click();
    await page.getByTestId('res-720').click();
    await page.getByTestId('start-export').click();
    await page.waitForFunction(() => (window as any).__pcgx.actions.lastExport !== null, null, { timeout: 180_000 });
    const ex = await page.evaluate(() => (window as any).__pcgx.actions.lastExport);
    console.log('overlay export', JSON.stringify(ex.overlays));
    expect(ex.overlays.drawn).toBeGreaterThan(100);
    expect(ex.overlays.missing).toBe(0);
    const file = await pullSavedFile(page, 'v24-overlay.mp4');
    const pr = ffprobe(file);
    expect(Math.abs(pr.duration - 6)).toBeLessThan(0.25);
    expect(pr.hasAudio).toBe(true);

    const e1 = videoFrame(file, 36, p1.w, p1.h);
    const e2 = videoFrame(file, 90, p2.w, p2.h);
    const a1 = pngPixels(p1.file);
    const a2 = pngPixels(p2.file);
    const same1 = mad(a1, e1);
    const same2 = mad(a2, e2);
    const cross = mad(a1, e2);
    console.log('preview vs export MAD', { same1, same2, cross, size: `${p1.w}x${p1.h}` });
    expect(same1).toBeLessThan(6);
    expect(same2).toBeLessThan(6);
    // the two moments really differ (the card moved): the match above is meaningful
    expect(cross).toBeGreaterThan(same1 * 3);
  });

  test('làn nhiều hàng, kéo trên khung xem trước tạo keyframe, khung điện thoại + nghiêng 3D, ảnh vào làn Video phủ', async ({ page }) => {
    await page.goto('/?norestore');
    await loadFixture(page);
    await page.setInputFiles('[data-testid=video-input]', SCREEN);
    const lib = page.getByTestId('video-library');
    await expect(lib.getByTestId('asset')).toHaveCount(1);
    // two overlays at the same time: the second one goes to row 2
    await page.evaluate(() => (window as any).__pcgx.engine.seek(2));
    await lib.getByTestId('asset-add').click();
    await lib.getByTestId('asset-add').click();
    let ov = await overlays(page);
    expect(ov.map((c) => c.row).sort()).toEqual([0, 1]);
    await expect(page.locator('[data-testid=overlay-item][data-row="1"]')).toHaveCount(1);

    // phone frame + tilt on the selected one (row 2, on top)
    await page.getByTestId('ov-frame-phone').click();
    await page.getByRole('button', { name: 'Quay sang trái' }).click();
    ov = await overlays(page);
    const top = ov.find((c) => c.row === 1);
    expect(top.frame).toBe('phone');
    expect(top.tiltY).toBe(18);

    // drag on the preview: no keyframes → the static position changes
    await page.evaluate(() => (window as any).__pcgx.engine.seek(3));
    const box = page.locator('[data-testid=ov-box].selected');
    await expect(box).toHaveCount(1);
    const b = (await box.boundingBox())!;
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width / 2 - 40, b.y + b.height / 2 + 30, { steps: 6 });
    await page.mouse.up();
    ov = await overlays(page);
    const moved = ov.find((c) => c.id === top.id);
    expect(moved.keyframes).toHaveLength(0);
    expect(moved.x).toBeLessThan(top.x - 0.05);
    // with a keyframe: a drag at another time adds a second keyframe (motion)
    await page.getByTestId('ov-kf-toggle').click();
    await page.evaluate(() => (window as any).__pcgx.engine.seek(5));
    const b2 = (await page.locator('[data-testid=ov-box].selected').boundingBox())!;
    await page.mouse.move(b2.x + b2.width / 2, b2.y + b2.height / 2);
    await page.mouse.down();
    await page.mouse.move(b2.x + b2.width / 2 + 50, b2.y + b2.height / 2, { steps: 6 });
    await page.mouse.up();
    ov = await overlays(page);
    const kf = ov.find((c) => c.id === top.id).keyframes;
    expect(kf.map((k: any) => Math.round(k.t * 10) / 10)).toEqual([1, 3]);
    expect(kf[1].x).toBeGreaterThan(kf[0].x + 0.05);
    await page.waitForFunction(() => (window as any).__pcgx.engine.overlaysSettled());
    expect(await page.evaluate(() => (window as any).__pcgx.engine.overlayStats().tilted)).toBeGreaterThan(0);
    await page.screenshot({ path: 'test-results/v24-overlay-phone-tilt.png' });

    // undo goes back one step at a time
    await page.keyboard.press('Control+z');
    expect((await overlays(page)).find((c) => c.id === top.id).keyframes).toHaveLength(1);

    // a picture can go to the "Video phủ" lane too (frame, keyframes)
    await page.getByTestId('tab-image').click();
    await page.setInputFiles('[data-testid=image-input]', LOGO);
    await page.getByTestId('asset-add-overlay').click();
    ov = await overlays(page);
    expect(ov).toHaveLength(3);
    expect(await state<string>(page, `s => s.doc.assets.find(a => a.id === '${ov.find((c) => c.row === 2)?.assetId ?? ov[2].assetId}').kind`)).toBe('image');

    // the project file keeps everything (schema v5)
    const json = await page.evaluate(() => (window as any).__pcgx.editor.getState().doc);
    expect(json.tracks.map((t: any) => t.kind)).toEqual(['video', 'audio', 'music', 'sfx', 'overlay', 'image', 'graphic', 'subtitle']);
  });

  test('chuẩn hóa âm lượng và lọc ồn chỉ có ở bản desktop: bản web nói rõ', async ({ page }) => {
    await page.goto('/?norestore');
    await loadFixture(page);
    await page.getByTestId('open-export').click();
    await expect(page.getByTestId('opt-loudnorm')).toBeDisabled();
    await expect(page.getByTestId('opt-denoise')).toBeDisabled();
    await expect(page.getByTestId('export-desktop-note')).toContainText('ứng dụng desktop');
    await page.screenshot({ path: 'test-results/v24-export-dialog-web.png' });
  });
});
