// 2.4 (giai đoạn A) — smoke test of the packaged Electron app (Linux unpacked
// build) for the tool manager, with the machine's ffmpeg / ffprobe and the
// fake yt-dlp given by environment variables (no network):
//   1. Cài đặt → Công cụ shows the tools, versions, licences; app update check
//      against a local latest.yml (a newer version → top-bar button)
//   2. export with "Chuẩn hóa âm lượng −14 LUFS" + "Lọc ồn giọng nói"
//      → the file measures −14 LUFS ± 1 (ffmpeg ebur128)
//   3. an HEVC video as the main source → proxy dialog → H.264 proxy, played
//      and exported; reopening the project reuses the proxy without asking
//   4. YouTube download: best picture + best sound merged by FFmpeg into one
//      MP4 (fake yt-dlp runs the given ffmpeg); the old fallback still works
// Usage: npm run build:electron && npx electron-builder --linux dir && node tests/electron-smoke-24.cjs
const { _electron } = require('@playwright/test');
const { execFileSync } = require('child_process');
const http = require('http');
const path = require('path');
const fs = require('fs');
const os = require('os');

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? 'ĐẠT ' : 'LỖI '} ${name}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`);
}

function which(cmd) {
  try {
    return execFileSync('which', [cmd], { encoding: 'utf8' }).trim();
  } catch {
    return null;
  }
}

function probe(file) {
  const j = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name:format=duration', '-of', 'json', file], { encoding: 'utf8' }));
  return { streams: j.streams.map((s) => `${s.codec_type}:${s.codec_name}`), duration: Number(j.format.duration) };
}

function lufs(file) {
  const r = require('child_process').spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-map', '0:a:0', '-af', 'ebur128', '-f', 'null', '-'], { encoding: 'utf8' });
  const s = r.stderr.slice(r.stderr.lastIndexOf('Summary:'));
  const m = /I:\s*(-?\d+(?:\.\d+)?)\s*LUFS/.exec(s);
  return m ? Number(m[1]) : null;
}

/** latest.yml of a "newer" release, served locally (what GitHub Releases serves). */
function updateServer() {
  return new Promise((done) => {
    const srv = http.createServer((req, res) => {
      if (req.url.endsWith('/latest.yml')) {
        res.writeHead(200, { 'content-type': 'text/yaml' });
        res.end('version: 99.0.0\nfiles:\n  - url: VideoEditorPCGX-Setup-99.0.0.exe\n    sha512: x\n    size: 1\npath: VideoEditorPCGX-Setup-99.0.0.exe\nsha512: x\nreleaseDate: 2026-12-01T00:00:00.000Z\n');
      } else {
        res.writeHead(404);
        res.end();
      }
    });
    srv.listen(0, '127.0.0.1', () => done(srv));
  });
}

(async () => {
  const exe = path.resolve('release/linux-unpacked/video-editor-pcgx');
  const ffmpeg = which('ffmpeg');
  const ffprobe = which('ffprobe');
  if (!ffmpeg || !ffprobe) throw new Error('Cần ffmpeg và ffprobe trong PATH');
  fs.mkdirSync(path.resolve('test-results'), { recursive: true });
  const modeFile = path.resolve('test-results/fake-ytdlp-mode-24.txt');
  const argLog = path.resolve('test-results/fake-ytdlp-args-24.log');
  fs.writeFileSync(modeFile, 'ok');
  fs.rmSync(argLog, { force: true });
  const srv = await updateServer();
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'pcgx-smoke24-'));
  const app = await _electron.launch({
    executablePath: exe,
    args: ['--no-sandbox', '--password-store=basic', `--user-data-dir=${userData}`],
    env: {
      ...process.env,
      PCGX_FFMPEG: ffmpeg,
      PCGX_FFPROBE: ffprobe,
      PCGX_YTDLP: path.resolve('tests/fake-yt-dlp.cjs'),
      FAKE_YTDLP_MODE_FILE: modeFile,
      FAKE_YTDLP_LOG: argLog,
      PCGX_NO_AUTO_UPDATE: '1',
      PCGX_UPDATE_URL: `http://127.0.0.1:${srv.address().port}/`,
    },
  });
  const win = await app.firstWindow();
  win.on('console', (m) => {
    if (m.type() === 'error') console.log('renderer error:', m.text().slice(0, 200));
  });
  await win.waitForLoadState('domcontentloaded');
  await win.waitForTimeout(800);
  const skip = win.getByRole('button', { name: 'Bỏ qua' });
  if (await skip.isVisible().catch(() => false)) await skip.click();

  // ---- 1. tools + app update ----
  const st = await win.evaluate(() => window.pcgx.toolsStatus());
  const tool = (n) => st.tools.find((t) => t.name === n);
  check('Công cụ: ffmpeg tìm thấy (biến môi trường), đọc được phiên bản', tool('ffmpeg').origin === 'env' && !!tool('ffmpeg').version, tool('ffmpeg').version);
  check('Công cụ: ffprobe tìm thấy', tool('ffprobe').origin === 'env' && !!tool('ffprobe').version, tool('ffprobe').version);
  check('Công cụ: yt-dlp (giả lập) phiên bản 2099.01.01', tool('yt-dlp').version === '2099.01.01');
  check('Bản Linux chưa đóng gói công cụ → edition "lite"', st.edition === 'lite', st.edition);
  const up = await win.evaluate(() => window.pcgx.updateCheck());
  check('Cập nhật: thấy bản 99.0.0 từ latest.yml; bản này không tự cài (chỉ báo)', up.state === 'available' && up.version === '99.0.0' && up.canInstall === false, up);
  await win.getByTestId('update-badge').waitFor({ timeout: 5000 });
  check('Thanh trên cùng hiện nút "Có bản 99.0.0"', (await win.getByTestId('update-badge').textContent()).includes('99.0.0'));
  await win.getByTestId('update-badge').click();
  await win.getByTestId('tools-section').waitFor();
  await win.getByTestId('tool-row-yt-dlp').waitFor({ timeout: 10000 });
  await win.getByTestId('tools-section').scrollIntoViewIfNeeded();
  check('Cài đặt → Công cụ: 3 dòng, có phiên bản', (await win.locator('[data-testid^=tool-row-]').count()) === 3 && (await win.getByTestId('tool-version-yt-dlp').textContent()) === '2099.01.01');
  check('Cài đặt → Cập nhật ứng dụng: nút "Mở trang tải" (bản không tự cài)', (await win.getByTestId('update-download').textContent()).includes('Mở trang tải'));
  await win.getByTestId('update-section').scrollIntoViewIfNeeded();
  await win.screenshot({ path: 'test-results/v24-electron-tools.png' });
  await win.keyboard.press('Escape');

  // ---- 2. export with loudness normalisation + voice noise reduction ----
  await win.setInputFiles('[data-testid=file-input]', path.resolve('tests/fixtures/sample_3min.mp4'));
  await win.waitForFunction(() => window.__pcgx?.editor.getState().sourceStatus === 'ready', null, { timeout: 60000 });
  await win.evaluate(() => window.__pcgx.engine.seek(5));
  await win.locator('body').click({ position: { x: 5, y: 5 } });
  await win.keyboard.press('s');
  await win.evaluate(() => {
    const ed = window.__pcgx.editor;
    ed.setState({ selection: { kind: 'video', ids: [ed.getState().doc.tracks[0].clips[1].id] } });
  });
  await win.keyboard.press('Delete');
  const outLoud = path.resolve('test-results/v24-electron-loudnorm.mp4');
  fs.rmSync(outLoud, { force: true });
  await app.evaluate(({ dialog }, p) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: p });
  }, outLoud);
  await win.evaluate(() => window.__pcgx.actions.resetLastExport());
  await win.getByTestId('open-export').click();
  await win.getByTestId('res-720').click();
  await win.getByTestId('opt-loudnorm').check();
  await win.getByTestId('opt-denoise').check();
  await win.screenshot({ path: 'test-results/v24-electron-export-dialog.png' });
  // 2.4 E: no "Đã xuất video xong" dialog in this smoke (checked in electron-smoke-audio)
  await win.evaluate(() => window.__pcgx.settings.getState().update({ askAfterExport: false }));
  await win.getByTestId('start-export').click();
  await win.waitForFunction(() => window.__pcgx.actions.lastExport !== null, null, { timeout: 240000 });
  const ex = await win.evaluate(() => window.__pcgx.actions.lastExport);
  const measured = lufs(outLoud);
  check('Xuất + chuẩn hóa −14 LUFS + lọc ồn: app báo số đo trước/sau', ex.loudness && Math.abs(ex.loudness.after + 14) < 1 && ex.denoised === true, { loudness: ex.loudness, denoised: ex.denoised });
  check('File xuất đo lại bằng ebur128 ≈ −14 LUFS', measured !== null && Math.abs(measured + 14) < 1, measured);
  const pl = probe(outLoud);
  check('File xuất còn hình H.264 + tiếng AAC, đúng thời lượng', pl.streams.includes('video:h264') && pl.streams.includes('audio:aac') && Math.abs(pl.duration - 5) < 0.3, pl);

  // ---- 3. HEVC main source → H.264 proxy ----
  const hevc = path.resolve('tests/fixtures/sample_hevc.mp4');
  await win.setInputFiles('[data-testid=file-input]', hevc);
  const dlg = win.getByTestId('proxy-dialog');
  const asked = await dlg.waitFor({ timeout: 30000 }).then(() => true).catch(() => false);
  check('HEVC: app không giải mã được → hỏi tạo bản proxy', asked);
  if (asked) {
    await win.screenshot({ path: 'test-results/v24-electron-proxy-dialog.png' });
    await dlg.getByRole('button', { name: 'Tạo bản proxy' }).click();
    await win.waitForFunction(() => window.__pcgx.editor.getState().sourceStatus === 'ready', null, { timeout: 120000 });
    const src = await win.evaluate(() => {
      const s = window.__pcgx.editor.getState();
      return { name: s.doc.source.name, path: s.doc.source.path, proxyPath: s.doc.source.proxyPath, codec: s.doc.source.videoCodec, w: s.doc.source.width, dur: s.doc.source.duration, ref: s.sourceRef.kind };
    });
    const pp = src.proxyPath && fs.existsSync(src.proxyPath) ? probe(src.proxyPath) : null;
    check('HEVC: nạp qua proxy H.264, dự án vẫn ghi file gốc', src.path === hevc && !!pp && pp.streams.includes('video:h264') && /hev|hvc/.test(src.codec) && src.name === 'sample_hevc.mp4', { ...src, proxy: pp });
    check('Bảng thông tin nguồn ghi "đang dùng bản proxy H.264"', await win.getByTestId('source-proxy').isVisible().catch(() => false));
    const outHevc = path.resolve('test-results/v24-electron-hevc.mp4');
    fs.rmSync(outHevc, { force: true });
    await app.evaluate(({ dialog }, p) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: p });
    }, outHevc);
    await win.evaluate(() => window.__pcgx.actions.resetLastExport());
    // 2.4 E: no "Đã xuất video xong" dialog in this smoke (checked in electron-smoke-audio)
  await win.evaluate(() => window.__pcgx.settings.getState().update({ askAfterExport: false }));
  await win.evaluate(() => window.__pcgx.actions.exportVideo());
    await win.waitForFunction(() => window.__pcgx.actions.lastExport !== null, null, { timeout: 120000 });
    const ph = probe(outHevc);
    check('HEVC: xuất được (đọc từ proxy)', ph.streams.includes('video:h264') && Math.abs(ph.duration - 3) < 0.3, ph);
    // reopen: the proxy is reused without asking again
    const t0 = Date.now();
    const ok = await win.evaluate(() => window.__pcgx.actions.reconnectSourceAutomatically());
    const again = await win.getByTestId('proxy-dialog').isVisible().catch(() => false);
    const p2 = await win.evaluate(() => window.__pcgx.editor.getState().doc.source.proxyPath);
    check('Mở lại dự án: dùng lại proxy, không hỏi lại', ok && !again && p2 === src.proxyPath, { ok, again, ms: Date.now() - t0 });
  }

  // ---- 4. YouTube: best picture + sound merged by FFmpeg ----
  fs.writeFileSync(argLog, '');
  fs.writeFileSync(modeFile, 'ok');
  const dl = await win.evaluate(() => window.pcgx.styleDownload('https://youtu.be/abcdefghijk'));
  const calls = () =>
    fs
      .readFileSync(argLog, 'utf8')
      .trim()
      .split('\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l))
      .filter((c) => c.args.includes('-f'));
  const c1 = calls();
  const merged = dl.ok && dl.merged ? probe(dl.path) : null;
  check(
    'YouTube: một lần tải "bv*+ba/b" với --merge-output-format mp4 và ffmpeg của app',
    c1.length === 1 && c1[0].args[c1[0].args.indexOf('-f') + 1] === 'bv*+ba/b' && c1[0].args.includes('--merge-output-format') && c1[0].args[c1[0].args.indexOf('--ffmpeg-location') + 1] === ffmpeg,
    c1.map((c) => c.args[c.args.indexOf('-f') + 1]),
  );
  check('YouTube: file ghép có cả hình và tiếng', !!merged && merged.streams.includes('video:h264') && merged.streams.includes('audio:aac'), merged);
  if (dl.ok) await win.evaluate((d) => window.pcgx.styleCleanup(d), dl.dir);
  fs.writeFileSync(argLog, '');
  fs.writeFileSync(modeFile, 'nomerge');
  const dl2 = await win.evaluate(() => window.pcgx.styleDownload('https://youtu.be/abcdefghijk'));
  const c2 = calls().map((c) => c.args[c.args.indexOf('-f') + 1].split('/')[0]);
  check('YouTube: không ghép được → quay về cách cũ (1 file hình + tiếng)', dl2.ok && !dl2.merged && c2[0] === 'bv*+ba' && c2[1].startsWith('b['), c2);
  if (dl2.ok) await win.evaluate((d) => window.pcgx.styleCleanup(d), dl2.dir);
  fs.writeFileSync(modeFile, 'ok');

  await app.close();
  srv.close();
  fs.rmSync(userData, { recursive: true, force: true });
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} mục đạt`);
  fs.writeFileSync('test-results/electron-smoke-24.json', JSON.stringify(results, null, 1));
  process.exit(failed.length ? 1 : 0);
})().catch((e) => {
  console.error('FAIL', e);
  process.exit(1);
});
