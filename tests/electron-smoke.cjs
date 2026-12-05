// Smoke test of the packaged Electron app (Linux unpacked build):
// launches it, loads the sample video through the file input, checks the
// app:// origin, the media:// range server and safeStorage, then exports.
// Usage: npx electron-builder --linux dir && node tests/electron-smoke.cjs
const { _electron } = require('@playwright/test');
const path = require('path');
const fs = require('fs');

(async () => {
  const exe = path.resolve('release/linux-unpacked/video-editor-pcgx');
  // 2.3.6: a fake yt-dlp (copies a fixture) for "AI học phong cách"
  // 2.3.8: the fake reads its mode from a file and logs its arguments
  fs.mkdirSync(path.resolve('test-results'), { recursive: true });
  const modeFile = path.resolve('test-results/fake-ytdlp-mode.txt');
  const argLog = path.resolve('test-results/fake-ytdlp-args.log');
  fs.writeFileSync(modeFile, 'ok');
  fs.rmSync(argLog, { force: true });
  const app = await _electron.launch({
    executablePath: exe,
    args: ['--no-sandbox', '--password-store=basic'],
    env: { ...process.env, ELECTRON_ENABLE_LOGGING: '1', PCGX_YTDLP: path.resolve('tests/fake-yt-dlp.cjs'), FAKE_YTDLP_MODE_FILE: modeFile, FAKE_YTDLP_LOG: argLog },
  });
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
  // (a cached analysis from an earlier run shows "Đã phân tích" instead of the button)
  if (await win.locator('[data-testid=run-analysis]').count()) await win.click('[data-testid=run-analysis]');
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
  // 2.4 E: no "Đã xuất video xong" dialog in this smoke (checked in electron-smoke-audio)
  await win.evaluate(() => window.__pcgx.settings.getState().update({ askAfterExport: false }));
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
  // 2.3.6: "AI học phong cách" — download to a temp folder (fake yt-dlp), analyse, delete
  out.styleIpc = await win.evaluate(async () => {
    const tool = await window.pcgx.styleTool();
    let bad = '';
    try {
      await window.pcgx.styleDownload('https://example.com/video');
    } catch (e) {
      bad = String(e.message || e);
    }
    return { tool: tool && tool.version, rejectsOtherSites: /YouTube/.test(bad) };
  });
  // 2.4 E (việc 0): "AI học phong cách" is in the tab AI edit Video
  await win.getByTestId('tab-edit').click();
  await win.locator('[data-testid=style-section-edit] summary').click();
  await win.getByTestId('style-learn-edit').click();
  await win.getByTestId('style-url').fill('https://www.youtube.com/watch?v=abcdefghijk');
  await win.getByTestId('style-name').fill('Mẫu Electron');
  await win.getByTestId('style-run-url').click();
  await win.getByTestId('style-result').waitFor({ timeout: 180000 });
  out.style = await win.evaluate(() => {
    const rows = Array.from(document.querySelectorAll('[data-testid=style-table] tbody tr')).map((r) => r.textContent);
    return { rows: rows.length, zoom: rows.find((r) => r.startsWith('Zoom')), note: document.querySelector('[data-testid=style-cleanup-note]')?.textContent };
  });
  out.styleTmpLeft = fs.readdirSync(require('os').tmpdir()).filter((d) => d.startsWith('pcgx-style-')).length;
  await win.screenshot({ path: 'test-results/electron-style.png' });
  // 2.3.8: the app's Electron runs as Node.js for yt-dlp, UTF-8 output, file found by listing the folder
  const calls = fs.readFileSync(argLog, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((c) => c.args.includes('-f'));
  out.ytdlpArgs = { jsRuntime: calls.some((c) => c.args.some((a) => /^node:/.test(a)) && c.runAsNode === '1'), utf8: calls.every((c) => c.args.includes('--encoding')), viaFolder: calls.every((c) => c.args.includes('-P')) };
  // 2.3.8: no single-file format → picture and sound downloaded apart, both analysed
  fs.writeFileSync(modeFile, 'split');
  fs.writeFileSync(argLog, '');
  await win.getByTestId('style-again').click();
  await win.getByTestId('style-url').fill('https://youtu.be/abcdefghijk');
  await win.getByTestId('style-run-url').click();
  await win.getByTestId('style-result').waitFor({ timeout: 180000 });
  const splitCalls = fs.readFileSync(argLog, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((c) => c.args.includes('-f'));
  out.styleSplit = {
    formats: splitCalls.map((c) => c.args[c.args.indexOf('-f') + 1].split('/')[0]),
    music: await win.evaluate(() => document.querySelector('[data-testid=style-table]')?.textContent?.includes('Nhạc nền')),
    tmpLeft: fs.readdirSync(require('os').tmpdir()).filter((d) => d.startsWith('pcgx-style-')).length,
  };
  // 2.3.8: a YouTube refusal is explained in Vietnamese, with the log and "update yt-dlp and retry"
  fs.writeFileSync(modeFile, 'bot');
  await win.getByTestId('style-again').click();
  await win.getByTestId('style-url').fill('https://youtu.be/abcdefghijk');
  await win.getByTestId('style-run-url').click();
  await win.getByTestId('style-error').waitFor({ timeout: 60000 });
  out.styleBot = await win.evaluate(() => ({
    text: document.querySelector('[data-testid=style-error]')?.textContent?.slice(0, 120),
    detail: !!document.querySelector('[data-testid=style-error-detail]')?.textContent?.includes('not a bot'),
    retry: !!document.querySelector('[data-testid=style-update-retry]'),
  }));
  fs.writeFileSync(modeFile, 'ok');
  await win.keyboard.press('Escape');
  await win.screenshot({ path: 'test-results/electron.png' });
  console.log(JSON.stringify(out, null, 1));
  await app.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
