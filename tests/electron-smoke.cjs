// Smoke test of the packaged Electron app (Linux unpacked build):
// launches it, loads the sample video through the file input, checks the
// app:// origin, the media:// range server and safeStorage, then exports.
// Usage: npx electron-builder --linux dir && node tests/electron-smoke.cjs
const { _electron } = require('@playwright/test');
const path = require('path');
const fs = require('fs');

(async () => {
  const exe = path.resolve('release/linux-unpacked/video-editor-pcgx');
  const app = await _electron.launch({ executablePath: exe, args: ['--no-sandbox', '--password-store=basic'], env: { ...process.env, ELECTRON_ENABLE_LOGGING: '1' } });
  const win = await app.firstWindow();
  win.on('console', (m) => { if (m.type() === 'error') console.log('renderer error:', m.text().slice(0, 200)); });
  await win.waitForLoadState('domcontentloaded');
  const out = { url: win.url(), title: await win.title() };
  out.isElectron = await win.evaluate(() => !!window.pcgx?.isElectron);
  // a session autosaved by an earlier run may offer to be restored: skip it
  await win.waitForTimeout(800);
  const skip = win.getByRole('button', { name: 'Bỏ qua' });
  if (await skip.isVisible().catch(() => false)) await skip.click();
  const fixture = path.resolve('tests/fixtures/sample_3min.mp4');
  await win.setInputFiles('[data-testid=file-input]', fixture);
  await win.waitForFunction(() => window.__pcgx?.editor.getState().sourceStatus === 'ready', null, { timeout: 60000 });
  out.sourcePath = await win.evaluate(() => window.__pcgx.editor.getState().doc.source.path);
  // media:// protocol with Range
  out.media = await win.evaluate(async (p) => {
    const url = await window.pcgx.registerMedia(p);
    const r = await fetch(url, { headers: { Range: 'bytes=0-1023' } });
    const buf = await r.arrayBuffer();
    return { url: url.slice(0, 16), status: r.status, bytes: buf.byteLength, range: r.headers.get('content-range') };
  }, fixture);
  // safeStorage round trip
  out.secret = await win.evaluate(async () => { await window.pcgx.secretSet('test', 'abc123'); const v = await window.pcgx.secretGet('test'); await window.pcgx.secretSet('test', ''); return v === 'abc123'; });
  // reopen source by absolute path (what "Mở dự án" does in Electron)
  out.reconnect = await win.evaluate(async () => {
    const ok = await window.__pcgx.actions.reconnectSourceAutomatically();
    return { ok, kind: window.__pcgx.editor.getState().sourceRef?.kind };
  });
  // 2.2.5: the analysis starts from the "Chạy phân tích video" button (worker + MediaPipe from app://)
  out.autoAnalysis = await win.evaluate(() => !!window.__pcgx.editor.getState().analysis);
  await win.click('[data-testid=run-analysis]');
  await win.waitForFunction(() => window.__pcgx.editor.getState().analysis?.done?.video, null, { timeout: 300000, polling: 2000 });
  out.analysis = await win.evaluate(() => ({ scenes: window.__pcgx.editor.getState().analysis.scenes.length, detector: window.__pcgx.analysis.lastAnalysisStats?.detector }));
  // export through the IPC file writer (save dialog replaced by a fixed path)
  const outFile = path.resolve('test-results/electron-export.mp4');
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  await app.evaluate(({ dialog }, p) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: p }); }, outFile);
  await win.evaluate(() => { window.__pcgx.engine.seek(4); });
  await win.keyboard.press('s');
  await win.evaluate(() => { const ed = window.__pcgx.editor; ed.setState({ selection: { kind: 'video', ids: [ed.getState().doc.tracks[0].clips[1].id] } }); });
  await win.keyboard.press('Delete');
  await win.evaluate(() => window.__pcgx.actions.exportVideo());
  await win.waitForFunction(() => window.__pcgx.actions.lastExport !== null, null, { timeout: 120000 });
  out.export = await win.evaluate(() => window.__pcgx.actions.lastExport);
  // 1.2.3: audio asset keeps its absolute path and can be restored through media://
  await win.getByTestId('tab-audio').click();
  await win.setInputFiles('[data-testid=audio-input]', path.resolve('tests/fixtures/music.mp3'));
  await win.waitForFunction(() => window.__pcgx.editor.getState().doc.assets.length === 1, null, { timeout: 60000 });
  out.asset = await win.evaluate(async () => {
    const a = window.__pcgx.editor.getState().doc.assets[0];
    return { name: a.name, hasPath: !!a.path, duration: Math.round(a.duration) };
  });
  await win.screenshot({ path: 'test-results/electron.png' });
  console.log(JSON.stringify(out, null, 1));
  await app.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
