// 2.4 (giai đoạn C) — smoke test of the templates, canvas layouts and style
// kits in the packaged Electron app (Linux unpacked build). Three ~15 s scenes
// rebuilt only with built-in templates, one per style kit (fixture video,
// never a user's video):
//   A "Đen – Vàng": big title over the blurred video, feature cards (blur +
//     darken), punch-in on emphasised words + chip, price count-up, subtitles
//     "Đánh dấu vàng", blur → sharp transition at the cut;
//   B "Kem – Cam Serif": cream full-screen background + multi-style serif
//     title, split screen + bar chart, quote card over the blurred video,
//     grid background + percent ring, serif subtitles;
//   C "Trắng – Xanh y tế" (2.4 C, after the user's test): notice, figures,
//     percent ring, checklist, subtitles "Chữ đuổi", dissolve at the cut.
// For each scene:
//   1. export at 1080×1920 with graphics (offscreen capture), and without
//      (graphics lane hidden) as a mask and a speed baseline;
//   2. export = preview: frames of the file against screenshots of the
//      preview (canvas + graphics iframe) at 1:1 where the graphics/layouts
//      change the picture;
//   3. speed: fps with / without graphics, frames reused (layer unchanged),
//      and scene A again with reuse turned off.
// Usage: npm run build:electron && npx electron-builder --linux dir &&
//        xvfb-run -a -s "-screen 0 2000x2600x24" node tests/electron-smoke-gfxc.cjs
// Writes test-results/v24c-*.png and test-results/v24c-gfx.json.
const { _electron } = require('@playwright/test');
const { execFileSync } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');

const OUT = path.resolve('test-results');
const FPS = 30;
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
function frameRgb(file, n, w, h) {
  return execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', file, '-vf', `select=eq(n\\,${n}),scale=${w}:${h}:flags=area`, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 256 * 1024 * 1024 });
}
function pngRgb(file, w, h) {
  return execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', file, '-vf', `scale=${w}:${h}:flags=area`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 64 * 1024 * 1024 });
}
function savePng(rgb, w, h, file) {
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${w}x${h}`, '-i', '-', file], { input: rgb });
}

/** Preview vs export where the graphics / layouts change the picture (mask: export with vs without graphics). */
function compare(prev, withG, without, w, h, dx = 0, dy = 0) {
  let n = 0;
  let sum = 0;
  let bad = 0;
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
    }
  return { pixels: n, meanDiff: n ? +(sum / n).toFixed(2) : 0, badPct: n ? +((100 * bad) / n).toFixed(2) : 0 };
}

const SCENES = [
  {
    id: 'den-vang',
    name: 'Đen – Vàng',
    kit: 'den-vang',
    graphics: [
      { tpl: 'tieu-de-lon', preset: 'co-dong-phu', start: 0.2, dur: 3.1, params: { kicker: 'MẸO DỰNG VIDEO', title: 'Cắt video\n[c=accent]nhanh gấp 3[/c]', sub: 'Không cần tua từng giây', bgBlur: 14, bgDim: 0.4 } },
      { tpl: 'the-tinh-nang', start: 3.4, dur: 4.0 },
      { tpl: 'phong-to', start: 7.6, dur: 3.5 },
      { tpl: 'chip', preset: 'mot-chip', start: 7.8, dur: 3.2, params: { chips: 'zap | Nhanh gấp 3', y: 18 } },
      { tpl: 'gia-dem', start: 11.3, dur: 3.7 },
    ],
    cues: [
      { start: 7.6, end: 9.4, text: 'Bấm một nút là xong', emph: [2, 3] },
      { start: 9.4, end: 11.1, text: 'tiết kiệm cả tiếng đồng hồ', emph: [3, 4] },
    ],
    frames: [
      { n: 45, what: 'tiêu đề lớn trên video làm mờ + tối', tpl: 'tieu-de-lon', layout: 'blur' },
      { n: 168, what: 'thẻ tính năng, nền mờ', tpl: 'the-tinh-nang', layout: 'blur' },
      { n: 252, what: 'phóng to theo từ nhấn + chip + phụ đề Đánh dấu vàng', tpl: 'chip', layout: 'punch' },
      { n: 306, what: 'chip + phụ đề dòng 2', tpl: 'chip' },
      { n: 408, what: 'giá đếm nhảy đủ', tpl: 'gia-dem' },
    ],
  },
  {
    id: 'kem-cam',
    name: 'Kem – Cam Serif',
    kit: 'kem-cam-serif',
    graphics: [
      { tpl: 'nen-toan-man-hinh', start: 0, dur: 3.9 },
      { tpl: 'tieu-de-nhieu-kieu', start: 0.2, dur: 3.7 },
      { tpl: 'chia-doi', start: 4.0, dur: 4.1 },
      { tpl: 'bieu-do-cot', start: 4.2, dur: 3.9, params: { y: 27, scale: 0.82 } },
      { tpl: 'the-trich-dan', start: 8.4, dur: 3.6 },
      { tpl: 'nen-toan-man-hinh', preset: 'luoi', start: 12.2, dur: 2.8 },
      { tpl: 'vong-phan-tram', start: 12.3, dur: 2.7 },
    ],
    cues: [
      { start: 4.3, end: 6.0, text: 'Tương tác tăng gần một nửa', emph: [3, 4] },
      { start: 6.0, end: 7.9, text: 'chỉ sau một tuần đăng đều', emph: [5, 6] },
    ],
    frames: [
      { n: 60, what: 'nền kem toàn màn hình + tiêu đề nhiều kiểu chữ', tpl: 'tieu-de-nhieu-kieu', layout: 'fullscreen' },
      { n: 168, what: 'chia đôi + biểu đồ cột + phụ đề serif', tpl: 'bieu-do-cot', layout: 'split' },
      { n: 300, what: 'thẻ trích dẫn trên video làm mờ', tpl: 'the-trich-dan', layout: 'blur' },
      { n: 420, what: 'nền lưới + vòng phần trăm', tpl: 'vong-phan-tram', layout: 'fullscreen' },
    ],
  },
  {
    // 2.4 C (sau thử nghiệm): bộ mới + phụ đề "Chữ đuổi"
    id: 'y-te',
    name: 'Trắng – Xanh y tế',
    kit: 'trang-xanh-y-te',
    transition: 'dissolve',
    graphics: [
      { tpl: 'thong-bao', start: 0.3, dur: 3.5, params: { y: 18 } },
      { tpl: 'so-lieu', start: 4.0, dur: 3.8, params: { y: 22 } },
      { tpl: 'vong-phan-tram', start: 8.2, dur: 3.4, params: { y: 30 } },
      { tpl: 'checklist', start: 11.8, dur: 3.2, params: { y: 28 } },
    ],
    cues: [
      { start: 0.5, end: 3.6, text: 'Trẻ sốt cao trên ba ngày cần đi khám' },
      { start: 4.2, end: 7.6, text: 'Uống đủ nước và theo dõi nhiệt độ mỗi bốn giờ' },
      { start: 8.4, end: 11.4, text: 'Phần lớn ca sốt ở trẻ do vi rút' },
    ],
    frames: [
      { n: 60, what: 'thông báo + phụ đề chữ đuổi (giữa câu)', tpl: 'thong-bao', sub: 'follow' },
      { n: 170, what: 'số liệu + chữ đuổi chuyển dòng', tpl: 'so-lieu', sub: 'follow' },
      { n: 320, what: 'vòng phần trăm (chữ có bóng) + chữ đuổi', tpl: 'vong-phan-tram', sub: 'follow' },
      { n: 420, what: 'danh sách kiểm', tpl: 'checklist' },
    ],
  },
];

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
  await win.waitForFunction(() => window.__pcgx.actions.lastExport !== null, null, { timeout: 900000 });
  const ex = await win.evaluate(() => window.__pcgx.actions.lastExport);
  return { ...ex, wallMs: Date.now() - t0 };
}

/** Put a scene on the timeline: kit, graphics, subtitles (graphics lane shown, subtitles burned in). */
async function buildScene(win, sc) {
  await win.evaluate((s) => {
    const ed = window.__pcgx.editor;
    ed.getState().commit('test', (d) => ({
      ...d,
      exportSettings: { ...d.exportSettings, resolution: '1080', burnSubtitles: true },
      tracks: d.tracks.map((t) => (t.kind === 'graphic' ? { ...t, hidden: false, clips: [] } : t.kind === 'subtitle' ? { ...t, clips: [] } : t)),
    }));
    window.__pcgx.kits.applyStyleKit(s.kit);
    const g = window.__pcgx.graphics;
    for (const it of s.graphics) {
      const c = g.addGraphicAt(it.tpl, it.preset, it.start);
      g.setGraphicTiming(c.id, { duration: it.dur });
      if (it.params) g.setGraphicParams([c.id], it.params, 'test');
    }
    ed.getState().commit('test', (d) => ({
      ...d,
      tracks: d.tracks.map((t) => (t.kind === 'subtitle' ? { ...t, clips: s.cues.map((c, i) => ({ id: `cue_${s.id}_${i}`, ...c })) } : t)),
    }));
    ed.setState({ selection: null });
  }, sc);
  const n = sc.graphics.length + sc.cues.length;
  await win.waitForFunction((k) => window.__pcgx.graphicsPreview.ready && window.__pcgx.graphicsPreview.sceneItems === k, n, { timeout: 30000 });
  return win.evaluate(() => {
    const d = window.__pcgx.editor.getState().doc;
    const sub = d.tracks.find((t) => t.kind === 'subtitle');
    return { kit: d.styleKit, preset: sub?.style.preset, graphics: d.tracks.find((t) => t.kind === 'graphic').clips.length, cut: d.tracks[0].clips[1]?.transitionIn ?? null };
  });
}

async function shot(win, layer, t, file) {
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
  await win.waitForTimeout(200);
  await layer.screenshot({ path: file });
}

(async () => {
  const exe = path.resolve('release/linux-unpacked/video-editor-pcgx');
  fs.mkdirSync(OUT, { recursive: true });
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'pcgx-smoke-gfxc-'));
  const app = await _electron.launch({
    executablePath: exe,
    args: ['--no-sandbox', '--password-store=basic', `--user-data-dir=${userData}`],
    env: { ...process.env, PCGX_NO_AUTO_UPDATE: '1' },
  });
  const report = { machine: { cpus: os.cpus().length, cpu: os.cpus()[0]?.model, platform: process.platform }, scenes: {} };
  const win = await app.firstWindow();
  const errors = [];
  win.on('console', (m) => {
    // MediaPipe (face model in a worker) prints its TFLite start-up line as an error
    if (m.type() === 'error' && !/^INFO: Created TensorFlow Lite/.test(m.text())) errors.push(m.text().slice(0, 300));
  });
  await win.waitForLoadState('domcontentloaded');
  await win.waitForTimeout(800);
  const skip = win.getByRole('button', { name: 'Bỏ qua' });
  if (await skip.isVisible().catch(() => false)) await skip.click();
  report.machine.gpu = await app.evaluate(({ app: a }) => a.getGPUFeatureStatus().gpu_compositing);
  const problems = await win.evaluate(() => window.__pcgx.graphics && document.querySelector('[data-testid=tpl-problems]')?.textContent);
  check('Không có mẫu đồ họa lỗi', !problems, problems ?? undefined);

  // ---- fixture: first 15 s, one cut at 7.5 s, 9:16 ----
  await win.setInputFiles('[data-testid=file-input]', path.resolve('tests/fixtures/sample_3min.mp4'));
  await win.waitForFunction(() => window.__pcgx?.editor.getState().sourceStatus === 'ready', null, { timeout: 60000 });
  // 2.4 C: "Tránh mặt" — the face model loads and runs in the packaged app (the fixture has no person)
  await win.waitForTimeout(500);
  // MediaPipe reads every picture through WebGL; a test VM without a GPU has none (Chromium no longer
  // falls back to SwiftShader on its own). Then the app must say why, and a second launch with
  // --enable-unsafe-swiftshader runs the real detector from app://.
  const faces = await win.evaluate(() => window.__pcgx.faces());
  const faceErr = await win.evaluate(() => window.__pcgx.faceProbe.error);
  report.machine.webgl = await win.evaluate(() => {
    const c = new OffscreenCanvas(1, 1);
    return !!(c.getContext('webgl2') ?? c.getContext('webgl'));
  });
  if (report.machine.webgl) check('Nhận diện mặt (Tránh mặt) chạy được trong app đóng gói', Array.isArray(faces), faces);
  else check('Máy không có WebGL: Tránh mặt báo rõ lý do "no-webgl"', faces === null && faceErr === 'no-webgl', { faces, faceErr });
  for (const [t, del] of [
    [15, true],
    [7.5, false],
  ]) {
    await win.evaluate((x) => window.__pcgx.engine.seek(x), t);
    await win.locator('body').click({ position: { x: 5, y: 5 } });
    await win.keyboard.press('s');
    if (del) {
      await win.evaluate(() => {
        const ed = window.__pcgx.editor;
        ed.setState({ selection: { kind: 'video', ids: [ed.getState().doc.tracks[0].clips[1].id] } });
      });
      await win.keyboard.press('Delete');
    }
  }
  await win.getByTestId('aspect-9:16').click().catch(() => {});

  // ---- preview box exactly 1080×1920 ----
  await win.evaluate(() => window.__pcgx.layout.setState({ leftW: 220, rightW: 240, timelineH: 180 }));
  const layer = win.getByTestId('graphics-layer');
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1900, 2300));
  await win.waitForTimeout(600);
  for (let i = 0; i < 6; i++) {
    const b = await layer.boundingBox();
    if (b && Math.round(b.width) === 1080 && Math.round(b.height) === 1920) break;
    await app.evaluate(({ BrowserWindow }, dh) => {
      const w = BrowserWindow.getAllWindows()[0];
      const [cw, ch] = w.getContentSize();
      w.setContentSize(cw, ch + dh);
    }, 1920 - Math.round(b?.height ?? 1920));
    await win.waitForTimeout(500);
  }
  const box = await layer.boundingBox();
  const pw = Math.round(box.width);
  const ph = Math.round(box.height);
  check('Khung xem trước đúng 1080×1920 (so 1:1 với file xuất)', pw === 1080 && ph === 1920, [pw, ph]);
  const compared = { templates: new Set(), layouts: new Set(), subs: new Set() };

  for (const sc of SCENES) {
    const rep = (report.scenes[sc.id] = { name: sc.name });
    const info = await buildScene(win, sc);
    const trans = sc.transition ?? 'blur';
    check(`${sc.name}: bộ phong cách, ${sc.graphics.length} đồ họa, phụ đề, chuyển cảnh "${trans}" ở điểm cắt`, info.kit === sc.kit && info.graphics === sc.graphics.length && info.cut?.kind === trans && info.cut?.auto === 'kit', info);
    for (const f of sc.frames) {
      f.preview = path.join(OUT, `v24c-${sc.id}-preview-${f.n}.png`);
      await shot(win, layer, f.n / FPS, f.preview);
    }
    const layoutFrames = await win.evaluate(() => window.__pcgx.engine.layoutStats().frames);
    if (sc.frames.some((f) => f.layout)) check(`${sc.name}: xem trước có vẽ bố cục canvas`, layoutFrames > 0, layoutFrames);

    // export with graphics, then the same without (mask + speed baseline)
    const outG = path.join(OUT, `v24c-${sc.id}.mp4`);
    const exG = await exportTo(app, win, outG);
    const pG = probe(outG);
    check(`${sc.name}: xuất H.264 1080×1920, 15 giây`, pG.width === 1080 && pG.height === 1920 && Math.abs(pG.duration - 15) < 0.3 && pG.streams.includes('video:h264'), pG);
    const hasLayout = sc.frames.some((f) => f.layout);
    check(`${sc.name}: lớp đồ họa${hasLayout ? ' và bố cục' : ''} được vẽ khi xuất`, exG.graphics?.frames > 200 && (!hasLayout || exG.layout?.frames > 60), { graphics: exG.graphics, layout: exG.layout });
    await win.evaluate(() => {
      window.__pcgx.editor.getState().commit('test', (d) => ({ ...d, tracks: d.tracks.map((t) => (t.kind === 'graphic' ? { ...t, hidden: true } : t)), exportSettings: { ...d.exportSettings, burnSubtitles: false } }));
    });
    const outN = path.join(OUT, `v24c-${sc.id}-nogfx.mp4`);
    const exN = await exportTo(app, win, outN);
    check(`${sc.name}: xuất đối chứng không gọi lớp đồ họa, không vẽ bố cục`, !exN.graphics && !(exN.layout?.frames > 0), { graphics: exN.graphics, layout: exN.layout });
    const total = Math.round(15 * FPS);
    rep.speed = {
      frames: total,
      graphicsFrames: exG.graphics?.frames ?? 0,
      reused: exG.graphics?.reused ?? 0,
      layoutFrames: exG.layout?.frames ?? 0,
      captureMsPerFrame: exG.graphics?.frames ? +(exG.graphics.captureMs / exG.graphics.frames).toFixed(1) : null,
      fpsWith: +(total / (exG.encodeMs / 1000)).toFixed(1),
      fpsWithout: +(total / (exN.encodeMs / 1000)).toFixed(1),
      encodeMsWith: exG.encodeMs,
      encodeMsWithout: exN.encodeMs,
    };
    check(`${sc.name}: đo tốc độ xuất`, exG.encodeMs > 0 && exN.encodeMs > 0, rep.speed);

    // export = preview
    rep.compare = [];
    const strip = [];
    for (const f of sc.frames) {
      const withG = frameRgb(outG, f.n, pw, ph);
      const without = frameRgb(outN, f.n, pw, ph);
      const prev = pngRgb(f.preview, pw, ph);
      const c = compare(prev, withG, without, pw, ph);
      let best = { dx: 0, dy: 0, meanDiff: c.meanDiff };
      for (let dy = -2; dy <= 2; dy += 2)
        for (let dx = -2; dx <= 2; dx += 2) {
          if (!dx && !dy) continue;
          const m = compare(prev, withG, without, pw, ph, dx, dy).meanDiff;
          if (m < best.meanDiff - 0.05) best = { dx, dy, meanDiff: m };
        }
      rep.compare.push({ frame: f.n, t: +(f.n / FPS).toFixed(3), what: f.what, ...c, bestShift: [best.dx, best.dy] });
      const both = Buffer.alloc(pw * 2 * ph * 3);
      for (let y = 0; y < ph; y++) {
        prev.copy(both, y * pw * 2 * 3, y * pw * 3, (y + 1) * pw * 3);
        withG.copy(both, (y * pw * 2 + pw) * 3, y * pw * 3, (y + 1) * pw * 3);
      }
      savePng(both, pw * 2, ph, path.join(OUT, `v24c-${sc.id}-compare-${f.n}.png`));
      const ok = c.pixels > 500 && c.meanDiff < 8 && c.badPct < 3 && best.dx === 0 && best.dy === 0;
      check(`${sc.name} khung ${f.n} (${f.what}): xem trước = xuất, không lệch`, ok, { pixels: c.pixels, meanDiff: c.meanDiff, badPct: c.badPct, shift: [best.dx, best.dy] });
      if (ok) {
        if (f.sub) compared.subs.add(f.sub);
        compared.templates.add(f.tpl);
        if (f.layout) compared.layouts.add(f.layout);
      }
      strip.push(frameRgb(outG, f.n, 360, 640));
    }
    // strip of the exported frames for the report
    const sw = 360 * strip.length;
    const sbuf = Buffer.alloc(sw * 640 * 3);
    strip.forEach((img, k) => {
      for (let y = 0; y < 640; y++) img.copy(sbuf, (y * sw + k * 360) * 3, y * 360 * 3, (y + 1) * 360 * 3);
    });
    savePng(sbuf, sw, 640, path.join(OUT, `v24c-${sc.id}-strip.png`));
    // back to the scene (graphics shown) for the next one
    await win.evaluate(() => {
      window.__pcgx.editor.getState().commit('test', (d) => ({ ...d, tracks: d.tracks.map((t) => (t.kind === 'graphic' ? { ...t, hidden: false } : t)) }));
    });
  }
  check('So 1:1 đạt với ít nhất 6 mẫu và 3 bố cục', compared.templates.size >= 6 && compared.layouts.size >= 3, { templates: [...compared.templates], layouts: [...compared.layouts] });
  check('So 1:1 đạt với phụ đề "Chữ đuổi"', compared.subs.has('follow'), [...compared.subs]);

  // ---- scene A again without frame reuse (what reusing saves) ----
  await buildScene(win, SCENES[0]);
  await app.evaluate(() => {
    process.env.PCGX_GFX_NO_REUSE = '1';
  });
  const exR = await exportTo(app, win, path.join(OUT, 'v24c-den-vang-noreuse.mp4'));
  await app.evaluate(() => {
    delete process.env.PCGX_GFX_NO_REUSE;
  });
  const sp = report.scenes['den-vang'].speed;
  report.noReuse = { encodeMs: exR.encodeMs, fps: +(450 / (exR.encodeMs / 1000)).toFixed(1), reused: exR.graphics?.reused ?? 0, captureMsPerFrame: exR.graphics?.frames ? +(exR.graphics.captureMs / exR.graphics.frames).toFixed(1) : null };
  report.noReuse.gainPct = +((100 * (exR.encodeMs - sp.encodeMsWith)) / exR.encodeMs).toFixed(1);
  check('Dùng lại khung khi lớp đồ họa không đổi: có khung dùng lại, tắt đi thì không có', sp.reused > 0 && report.noReuse.reused === 0, { withReuse: { fps: sp.fpsWith, reused: sp.reused }, without: report.noReuse });

  check('Không có lỗi console trong renderer', errors.length === 0, errors.slice(0, 5));
  await app.close();
  if (!report.machine.webgl) {
    const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'pcgx-smoke-face-'));
    const app2 = await _electron.launch({
      executablePath: exe,
      args: ['--enable-unsafe-swiftshader', '--no-sandbox', '--password-store=basic', `--user-data-dir=${ud}`],
      env: { ...process.env, PCGX_NO_AUTO_UPDATE: '1' },
    });
    const w2 = await app2.firstWindow();
    await w2.waitForLoadState('domcontentloaded');
    await w2.waitForTimeout(800);
    const skip2 = w2.getByRole('button', { name: 'Bỏ qua' });
    if (await skip2.isVisible().catch(() => false)) await skip2.click();
    await w2.setInputFiles('[data-testid=file-input]', path.resolve('tests/fixtures/sample_3min.mp4'));
    await w2.waitForFunction(() => window.__pcgx?.editor.getState().sourceStatus === 'ready', null, { timeout: 60000 });
    await w2.waitForTimeout(500);
    const f2 = await w2.evaluate(() => window.__pcgx.faces());
    const e2 = await w2.evaluate(() => window.__pcgx.faceProbe.error);
    check('Nhận diện mặt (Tránh mặt) chạy được trong app đóng gói (lần chạy thứ hai, WebGL phần mềm SwiftShader)', Array.isArray(f2), { faces: f2, error: e2 });
    await app2.close();
  }
  report.results = results;
  fs.writeFileSync(path.join(OUT, 'v24c-gfx.json'), JSON.stringify(report, null, 2));
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} đạt`);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
