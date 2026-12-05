// 2.4 (giai đoạn B) — smoke test of the graphics layer in the packaged
// Electron app (Linux unpacked build):
//   1. the two sample scenes ("quá đẳng cấp" yellow box, "tạo giao diện editor
//      / không tốn token" serif blur-in) + one subtitle in the "Đánh dấu vàng"
//      preset are exported at 1080×1920 through the offscreen capture window
//   2. export = preview: frames of the exported file against screenshots of
//      the preview (canvas + graphics iframe) at the same times, compared in
//      the area the graphics cover (found from an export without graphics)
//   3. speed: the same project exported without graphics, time compared
// Usage: npm run build:electron && npx electron-builder --linux dir &&
//        xvfb-run -a -s "-screen 0 2000x2600x24" node tests/electron-smoke-gfx.cjs
// (the screen must hold a window whose preview is 1080×1920)
// Writes test-results/v24b-*.png and test-results/v24b-gfx.json.
const { _electron } = require('@playwright/test');
const { execFileSync } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');

const OUT = path.resolve('test-results');
const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? 'ĐẠT ' : 'LỖI '} ${name}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`);
}

function probe(file) {
  const j = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name,width,height:format=duration', '-of', 'json', file], { encoding: 'utf8' }));
  const v = j.streams.find((s) => s.codec_type === 'video');
  return { streams: j.streams.map((s) => `${s.codec_type}:${s.codec_name}`), duration: Number(j.format.duration), width: v?.width, height: v?.height };
}

/** Frame n of a video, scaled to w×h, as RGB bytes. */
function frameRgb(file, n, w, h) {
  return execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', file, '-vf', `select=eq(n\\,${n}),scale=${w}:${h}:flags=area`, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 256 * 1024 * 1024 });
}

function pngRgb(file, w, h) {
  return execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', file, '-vf', `scale=${w}:${h}:flags=area`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 64 * 1024 * 1024 });
}

function savePng(rgb, w, h, file) {
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${w}x${h}`, '-i', '-', file], { input: rgb });
}

/**
 * Compare preview and export where the graphics are: mask = pixels where the
 * export with graphics differs from the export without (> 40 on a channel).
 */
function compare(prev, withG, without, w, h, dx = 0, dy = 0) {
  let n = 0;
  let sum = 0;
  let bad = 0;
  let x0 = w;
  let y0 = h;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 3;
      const g = Math.max(Math.abs(withG[i] - without[i]), Math.abs(withG[i + 1] - without[i + 1]), Math.abs(withG[i + 2] - without[i + 2]));
      if (g <= 40) continue;
      const px = Math.min(w - 1, Math.max(0, x + dx));
      const py = Math.min(h - 1, Math.max(0, y + dy));
      const j = (py * w + px) * 3;
      n++;
      const d = (Math.abs(prev[j] - withG[i]) + Math.abs(prev[j + 1] - withG[i + 1]) + Math.abs(prev[j + 2] - withG[i + 2])) / 3;
      sum += d;
      if (d > 48) bad++;
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
  return { pixels: n, meanDiff: n ? +(sum / n).toFixed(2) : 0, badPct: n ? +((100 * bad) / n).toFixed(2) : 0, box: n ? [x0, y0, x1, y1] : null };
}

async function exportTo(app, win, file) {
  fs.rmSync(file, { force: true });
  await app.evaluate(({ dialog }, p) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: p });
  }, file);
  await win.evaluate(() => window.__pcgx.actions.resetLastExport());
  const t0 = Date.now();
  // 2.4 E: no "Đã xuất video xong" dialog in this smoke (checked in electron-smoke-audio)
  await win.evaluate(() => window.__pcgx.settings.getState().update({ askAfterExport: false }));
  await win.evaluate(() => window.__pcgx.actions.exportVideo());
  await win.waitForFunction(() => window.__pcgx.actions.lastExport !== null, null, { timeout: 600000 });
  const ex = await win.evaluate(() => window.__pcgx.actions.lastExport);
  return { ...ex, wallMs: Date.now() - t0 };
}

(async () => {
  const exe = path.resolve('release/linux-unpacked/video-editor-pcgx');
  fs.mkdirSync(OUT, { recursive: true });
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'pcgx-smoke-gfx-'));
  const app = await _electron.launch({
    executablePath: exe,
    args: ['--no-sandbox', '--password-store=basic', `--user-data-dir=${userData}`],
    env: { ...process.env, PCGX_NO_AUTO_UPDATE: '1' },
  });
  const report = { machine: { cpus: os.cpus().length, cpu: os.cpus()[0]?.model, platform: process.platform } };
  const win = await app.firstWindow();
  const errors = [];
  win.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 300));
  });
  await win.waitForLoadState('domcontentloaded');
  await win.waitForTimeout(800);
  const skip = win.getByRole('button', { name: 'Bỏ qua' });
  if (await skip.isVisible().catch(() => false)) await skip.click();
  report.machine.gpu = await app.evaluate(({ app: a }) => a.getGPUFeatureStatus().gpu_compositing);

  // ---- project: first 8 s, 9:16, 1080p, two graphics + one subtitle ----
  await win.setInputFiles('[data-testid=file-input]', path.resolve('tests/fixtures/sample_3min.mp4'));
  await win.waitForFunction(() => window.__pcgx?.editor.getState().sourceStatus === 'ready', null, { timeout: 60000 });
  await win.evaluate(() => window.__pcgx.engine.seek(8));
  await win.locator('body').click({ position: { x: 5, y: 5 } });
  await win.keyboard.press('s');
  await win.evaluate(() => {
    const ed = window.__pcgx.editor;
    ed.setState({ selection: { kind: 'video', ids: [ed.getState().doc.tracks[0].clips[1].id] } });
  });
  await win.keyboard.press('Delete');
  await win.getByTestId('aspect-9:16').click().catch(() => {});
  await win.evaluate(() => {
    const ed = window.__pcgx.editor;
    ed.getState().commit('test', (d) => ({ ...d, exportSettings: { ...d.exportSettings, resolution: '1080', burnSubtitles: true } }));
    const g = window.__pcgx.graphics;
    g.addGraphicAt('chu', 'hop-vang', 0.5);
    g.addGraphicAt('chu', 'serif-nhan', 3.6);
    ed.getState().commit('test', (d) => ({
      ...d,
      tracks: d.tracks.map((t) =>
        t.kind === 'subtitle'
          ? { ...t, style: { ...t.style, preset: 'highlight' }, clips: [{ id: 'cue_t1', start: 6.2, end: 7.9, text: 'Phụ đề có từ nhấn mạnh', emph: [3, 4] }] }
          : t,
      ),
    }));
    ed.setState({ selection: null });
  });
  const doc = await win.evaluate(() => {
    const d = window.__pcgx.editor.getState().doc;
    return { aspect: d.aspect, graphics: d.tracks.find((t) => t.kind === 'graphic').clips.map((c) => ({ start: c.start, duration: c.duration, row: c.row })) };
  });
  check('Dự án thử: 2 mục trên làn Đồ họa + 1 phụ đề kiểu "Đánh dấu vàng"', doc.graphics.length === 2, doc);
  await win.waitForFunction(() => window.__pcgx.graphicsPreview.ready && window.__pcgx.graphicsPreview.sceneItems === 3, null, { timeout: 20000 });

  // ---- preview at 1:1: the preview box is made exactly 1080×1920 (window
  // size + panel sizes), so preview and export draw the text at the same size
  await win.evaluate(() => window.__pcgx.layout.setState({ leftW: 220, rightW: 240, timelineH: 180 }));
  const layer0 = win.getByTestId('graphics-layer');
  // wide enough that the height decides the size, then the height made exact
  await app.evaluate(({ BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows()[0];
    w.setContentSize(1900, 2300);
  });
  await win.waitForTimeout(600);
  for (let i = 0; i < 6; i++) {
    const b = await layer0.boundingBox();
    if (Math.round(b.width) === 1080 && Math.round(b.height) === 1920) break;
    await app.evaluate(({ BrowserWindow }, dh) => {
      const w = BrowserWindow.getAllWindows()[0];
      const [cw, ch] = w.getContentSize();
      w.setContentSize(cw, ch + dh);
    }, 1920 - Math.round(b.height));
    await win.waitForTimeout(500);
  }
  // ---- preview screenshots at chosen frames ----
  const fps = 30;
  const frames = [{ n: 36, what: 'hộp vàng đang hiện (pop + quét)' }, { n: 75, what: 'hộp vàng đủ' }, { n: 120, what: 'serif: dòng 1 hiện, dòng 2 đang mờ → nét' }, { n: 165, what: 'serif đủ hai tầng' }, { n: 222, what: 'phụ đề "Đánh dấu vàng"' }];
  const layer = win.getByTestId('graphics-layer');
  const box = await layer.boundingBox();
  const pw = Math.round(box.width);
  const ph = Math.round(box.height);
  report.previewBox = [pw, ph];
  check('Khung xem trước đúng 1080×1920 (so 1:1 với file xuất)', pw === 1080 && ph === 1920, [pw, ph]);
  for (const f of frames) {
    const t = f.n / fps;
    await win.evaluate((x) => window.__pcgx.engine.seek(x), t);
    await win.waitForFunction(
      (x) => {
        const e = window.__pcgx.engine;
        const g = window.__pcgx.graphicsPreview;
        return Math.abs(g.t - x) < 1e-6 && !e.video.seeking && e.video.readyState >= 2;
      },
      t,
      { timeout: 20000 },
    );
    await win.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    await win.waitForTimeout(150);
    f.preview = path.join(OUT, `v24b-preview-${f.n}.png`);
    await layer.screenshot({ path: f.preview });
  }
  await win.screenshot({ path: path.join(OUT, 'v24b-electron-app.png') });

  // ---- export with graphics ----
  const outG = path.join(OUT, 'v24b-gfx.mp4');
  const exG = await exportTo(app, win, outG);
  const pG = probe(outG);
  check('Xuất có đồ họa: H.264 1080×1920, 8 giây', pG.width === 1080 && pG.height === 1920 && Math.abs(pG.duration - 8) < 0.3 && pG.streams.includes('video:h264'), pG);
  check('Lớp đồ họa: số khung chụp khớp đoạn có đồ họa', exG.graphics && exG.graphics.frames >= 150, exG.graphics);
  report.withGraphics = { encodeMs: exG.encodeMs, wallMs: exG.wallMs, graphics: exG.graphics };

  // ---- the same without graphics (baseline + mask) ----
  await win.evaluate(() => {
    window.__pcgx.editor.getState().commit('test', (d) => ({ ...d, tracks: d.tracks.map((t) => (t.kind === 'graphic' ? { ...t, hidden: true } : t)), exportSettings: { ...d.exportSettings, burnSubtitles: false } }));
  });
  const outN = path.join(OUT, 'v24b-nogfx.mp4');
  const exN = await exportTo(app, win, outN);
  check('Xuất không đồ họa (đối chứng) không gọi lớp đồ họa', !exN.graphics, exN.graphics);
  report.withoutGraphics = { encodeMs: exN.encodeMs, wallMs: exN.wallMs };
  const gfxFrames = exG.graphics?.frames ?? 0;
  const extra = exG.encodeMs - exN.encodeMs;
  report.speed = {
    totalFrames: 240,
    graphicsFrames: gfxFrames,
    extraMsPerGraphicsFrame: gfxFrames ? +(extra / gfxFrames).toFixed(1) : null,
    captureMsPerFrame: gfxFrames ? +(exG.graphics.captureMs / gfxFrames).toFixed(1) : null,
    fpsWith: +(240 / (exG.encodeMs / 1000)).toFixed(1),
    fpsWithout: +(240 / (exN.encodeMs / 1000)).toFixed(1),
  };
  check('Đo tốc độ xuất có / không đồ họa', exG.encodeMs > 0 && exN.encodeMs > 0, report.speed);

  // ---- export = preview in the graphics area ----
  report.compare = [];
  for (const f of frames) {
    const withG = frameRgb(outG, f.n, pw, ph);
    const without = frameRgb(outN, f.n, pw, ph);
    const prev = pngRgb(f.preview, pw, ph);
    const c = compare(prev, withG, without, pw, ph);
    // no shift: the best match within ±2 px is at 0
    let best = { dx: 0, dy: 0, meanDiff: c.meanDiff };
    for (let dy = -2; dy <= 2; dy++)
      for (let dx = -2; dx <= 2; dx++) {
        const m = compare(prev, withG, without, pw, ph, dx, dy).meanDiff;
        if (m < best.meanDiff - 0.05) best = { dx, dy, meanDiff: m };
      }
    report.compare.push({ frame: f.n, t: +(f.n / fps).toFixed(3), what: f.what, ...c, bestShift: [best.dx, best.dy] });
    // side by side for the report: preview | export
    const both = Buffer.alloc(pw * 2 * ph * 3);
    for (let y = 0; y < ph; y++) {
      prev.copy(both, y * pw * 2 * 3, y * pw * 3, (y + 1) * pw * 3);
      withG.copy(both, (y * pw * 2 + pw) * 3, y * pw * 3, (y + 1) * pw * 3);
    }
    savePng(both, pw * 2, ph, path.join(OUT, `v24b-compare-${f.n}.png`));
    check(
      `Khung ${f.n} (${f.what}): xem trước = xuất trong vùng đồ họa, không lệch vị trí`,
      c.pixels > 500 && c.meanDiff < 8 && c.badPct < 3 && best.dx === 0 && best.dy === 0,
      { pixels: c.pixels, meanDiff: c.meanDiff, badPct: c.badPct, shift: [best.dx, best.dy] },
    );
  }
  // full-size frames of the export for the report
  for (const n of [75, 165, 222]) savePng(frameRgb(outG, n, 540, 960), 540, 960, path.join(OUT, `v24b-export-${n}.png`));

  check('Không có lỗi console trong renderer', errors.length === 0, errors.slice(0, 5));
  report.results = results;
  fs.writeFileSync(path.join(OUT, 'v24b-gfx.json'), JSON.stringify(report, null, 2));
  await app.close();
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} đạt`);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
