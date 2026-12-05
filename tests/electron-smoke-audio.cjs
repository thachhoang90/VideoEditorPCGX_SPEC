// 2.4 (giai đoạn D) — smoke test of the packaged Electron app (Linux unpacked
// build) for sound, measured with the machine's ffmpeg:
//   1. a plain export (12 s, original audio only) — speed reference
//   2. the same timeline + music (ducked under the voice by default) + sound
//      effects: music under the voice lower by the set depth ± 1,5 dB, the
//      effects are in the file at their place; export speed compared with 1.
//   3. the same with "Chuẩn hóa âm lượng −14 LUFS" + "Lọc ồn giọng nói":
//      −14 ± 1 LUFS (app and ffmpeg ebur128), true peak ≤ −1 dBTP, the ducking
//      still there after the loudness step.
// "Voice" = the 880 Hz beep of the sample video (1,5 s on / 1,5 s off),
// "music" = tests/fixtures/music.mp3 (330 + 495 Hz).
// Usage: npm run build:electron && npx electron-builder --linux dir && xvfb-run -a node tests/electron-smoke-audio.cjs
const { _electron } = require('@playwright/test');
const { execFileSync, spawnSync } = require('child_process');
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

const RATE = 48000;

/** Mono samples of the file's sound ((L + R) / 2: same level as one channel). */
function decodeMono(file) {
  const buf = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-vn', '-af', 'pan=mono|c0=0.5*c0+0.5*c1', '-ar', String(RATE), '-f', 'f32le', '-'], { maxBuffer: 1 << 30 });
  return new Float32Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
}

/** Amplitude (dBFS) of the tone at f Hz in [t0, t1) (Hann-windowed Goertzel). */
function toneDb(x, f, t0, t1) {
  const i0 = Math.round(t0 * RATE);
  const n = Math.round(t1 * RATE) - i0;
  const k = (2 * Math.PI * f) / RATE;
  const c = 2 * Math.cos(k);
  let s1 = 0;
  let s2 = 0;
  let wsum = 0;
  for (let i = 0; i < n; i++) {
    const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1));
    wsum += w;
    const s0 = x[i0 + i] * w + c * s1 - s2;
    s2 = s1;
    s1 = s0;
  }
  const re = s1 - s2 * Math.cos(k);
  const im = s2 * Math.sin(k);
  return 20 * Math.log10(Math.max(1e-9, (2 * Math.sqrt(re * re + im * im)) / wsum));
}

function rmsDb(x, t0, t1) {
  const i0 = Math.round(t0 * RATE);
  const i1 = Math.round(t1 * RATE);
  let s = 0;
  for (let i = i0; i < i1; i++) s += x[i] * x[i];
  return 10 * Math.log10(Math.max(1e-12, s / Math.max(1, i1 - i0)));
}

/** Integrated loudness (LUFS) and true peak (dBTP) by ffmpeg ebur128. */
function loudness(file) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-vn', '-af', 'ebur128=peak=true:framelog=quiet', '-f', 'null', '-'], { encoding: 'utf8' });
  const log = r.stderr.slice(r.stderr.lastIndexOf('Summary:'));
  return { I: Number(/I:\s*(-?\d+(?:\.\d+)?)\s*LUFS/.exec(log)?.[1]), TP: Number(/Peak:\s*(-?\d+(?:\.\d+)?)\s*dBFS/.exec(log)?.[1]) };
}

/**
 * Music level under the voice minus without it (dB): 330 Hz amplitude in the
 * middle of the beeps vs in the middle of the pauses (after the release).
 */
function duckDepth(x) {
  const under = [];
  const free = [];
  for (let k = 1; k < 4; k++) {
    under.push(toneDb(x, 330, 3 * k + 0.4, 3 * k + 1.2));
    free.push(toneDb(x, 330, 3 * k + 2.45, 3 * k + 2.95));
  }
  const avg = (a) => a.reduce((s, v) => s + v, 0) / a.length;
  return { under: avg(under), free: avg(free), depth: avg(under) - avg(free) };
}

(async () => {
  const exe = path.resolve('release/linux-unpacked/video-editor-pcgx');
  const ffmpeg = which('ffmpeg');
  const ffprobe = which('ffprobe');
  if (!ffmpeg || !ffprobe) throw new Error('Cần ffmpeg và ffprobe trong PATH');
  fs.mkdirSync(path.resolve('test-results'), { recursive: true });
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'pcgx-smoke-audio-'));
  const app = await _electron.launch({
    executablePath: exe,
    args: ['--no-sandbox', '--password-store=basic', `--user-data-dir=${userData}`],
    env: { ...process.env, PCGX_FFMPEG: ffmpeg, PCGX_FFPROBE: ffprobe, PCGX_NO_AUTO_UPDATE: '1' },
  });
  const consoleErrors = [];
  const win = await app.firstWindow();
  win.on('console', (m) => {
    if (m.type() === 'error') {
      consoleErrors.push(m.text().slice(0, 200));
      console.log('renderer error:', m.text().slice(0, 200));
    }
  });
  await win.waitForLoadState('domcontentloaded');
  await win.waitForTimeout(800);
  const skip = win.getByRole('button', { name: 'Bỏ qua' });
  if (await skip.isVisible().catch(() => false)) await skip.click();

  const exportTo = async (name, opts) => {
    const out = path.resolve(`test-results/${name}`);
    fs.rmSync(out, { force: true });
    await app.evaluate(({ dialog }, p) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: p });
    }, out);
    await win.evaluate(() => window.__pcgx.actions.resetLastExport());
    // 2.4 E: the "Đã xuất video xong" dialog is checked on the first export only
    await win.evaluate((a) => window.__pcgx.settings.getState().update({ askAfterExport: a }), !!opts.ask);
    await win.getByTestId('open-export').click();
    await win.getByTestId('res-720').click();
    await win.getByTestId('opt-loudnorm').setChecked(!!opts.loudnorm);
    await win.getByTestId('opt-denoise').setChecked(!!opts.denoise);
    const t0 = Date.now();
    await win.getByTestId('start-export').click();
    await win.waitForFunction(() => window.__pcgx.actions.lastExport !== null, null, { timeout: 240000 });
    const ex = await win.evaluate(() => window.__pcgx.actions.lastExport);
    const wallMs = Date.now() - t0;
    let dialog = null;
    if (opts.ask) {
      await win.getByTestId('export-done').waitFor({ timeout: 20000 });
      dialog = { text: await win.getByTestId('export-done').innerText(), open: await win.getByTestId('choice-open').isVisible() };
      await win.getByTestId('choice-back').click();
      await win.getByTestId('export-done').waitFor({ state: 'detached', timeout: 5000 });
    }
    return { out, ex, wallMs, dialog };
  };

  // ---- 1. plain export: 12 s of the sample video, its own sound only ----
  await win.setInputFiles('[data-testid=file-input]', path.resolve('tests/fixtures/sample_3min.mp4'));
  await win.waitForFunction(() => window.__pcgx?.editor.getState().sourceStatus === 'ready', null, { timeout: 60000 });
  // 2.4 E: new projects keep the video's ratio; this smoke measures the 9:16 output of stage D
  await win.getByTestId('aspect-9:16').click();
  await win.evaluate(() => {
    const ed = window.__pcgx.editor;
    ed.getState().commit('test', (d) => ({ ...d, tracks: d.tracks.map((t) => (t.kind === 'video' ? { ...t, clips: [{ ...t.clips[0], sourceStart: 0, sourceEnd: 12, start: 0 }] } : t)) }));
  });
  const sourceUrl0 = await win.evaluate(() => window.__pcgx.editor.getState().sourceRef.url);
  const plain = await exportTo('v24d-electron-plain.mp4', { ask: true });
  check('2.4 E: xuất xong hiện hộp thoại "Mở thư mục chứa file" / "Về màn hình dựng" (có đường dẫn file)', !!plain.dialog && plain.dialog.open && plain.dialog.text.includes('v24d-electron-plain.mp4'), plain.dialog);
  check('Xuất thường (12 giây, chỉ tiếng gốc): có tiếng AAC, đúng thời lượng', plain.ex.hasAudio && Math.abs(plain.ex.duration - 12) < 0.3, { duration: plain.ex.duration, encodeMs: plain.ex.encodeMs });

  // ---- 2. + music (ducked) + sound effects ----
  await win.getByTestId('tab-audio').click();
  await win.setInputFiles('[data-testid=audio-input]', path.resolve('tests/fixtures/music.mp3'));
  await win.getByTestId('library-audio').getByTestId('asset').first().waitFor({ timeout: 20000 });
  await win.evaluate(() => window.__pcgx.engine.seek(0));
  await win.getByTestId('library-audio').getByTestId('asset-add').click();
  await win.getByTestId('music-item').waitFor({ timeout: 10000 });
  const ducked = await win.evaluate(() => window.__pcgx.editor.getState().doc.tracks.find((t) => t.kind === 'music').clips[0].duck === true);
  check('Nhạc thêm vào: hạ nhạc khi có giọng bật sẵn', ducked);
  await win.waitForFunction(() => {
    const d = window.__pcgx.audio.currentDuck();
    return !!d && d.pending.length === 0;
  }, null, { timeout: 60000 });
  // sound effects in the pauses of the voice (beep off at 1,5–3, 4,5–6, 7,5–9 s)
  const SFX = [
    { kind: 'whoosh', t: 2.0, len: 0.6 },
    { kind: 'pop', t: 5.0, len: 0.12 },
    { kind: 'ding', t: 8.0, len: 0.5 },
  ];
  await win.evaluate((list) => {
    const ed = window.__pcgx.editor;
    const sfx = window.__pcgx.sfx;
    ed.getState().commit('test sfx', (d) => sfx.addSfxClips(d, list.map((x) => sfx.makeSfxClip(sfx.genSound(x.kind, { seed: 2 }), x.t, { volume: 1 }))));
  }, SFX);
  await win.screenshot({ path: 'test-results/v24d-electron-audio.png' });
  const mixed = await exportTo('v24d-electron-mix.mp4', {});
  const xp = decodeMono(plain.out);
  const xm = decodeMono(mixed.out);
  const d1 = duckDepth(xm);
  check('Nhạc dưới giọng thấp hơn khi không có giọng −12 dB ± 1,5 (đo tần 330 Hz)', Math.abs(d1.depth + 12) <= 1.5, { under: +d1.under.toFixed(2), free: +d1.free.toFixed(2), depth: +d1.depth.toFixed(2) });
  const sfxGain = SFX.map((s) => {
    const len = Math.min(s.len, 0.3);
    return +(rmsDb(xm, s.t, s.t + len) - rmsDb(xp, s.t, s.t + len)).toFixed(1);
  });
  check('Tiếng hiệu ứng có trong file, đúng chỗ (to hơn bản thường ở 2,0 / 5,0 / 8,0 s)', sfxGain.every((g) => g > 6), sfxGain);
  const slower = mixed.ex.encodeMs / plain.ex.encodeMs - 1;
  check('Tốc độ xuất: thêm nhạc + hạ nhạc + tiếng hiệu ứng chậm hơn không quá 25 %', slower < 0.25, { plainMs: plain.ex.encodeMs, mixMs: mixed.ex.encodeMs, slowerPct: Math.round(slower * 100), fps: { plain: +((12 * 30) / (plain.ex.encodeMs / 1000)).toFixed(1), mix: +((12 * 30) / (mixed.ex.encodeMs / 1000)).toFixed(1) } });

  // ---- 3. + loudness −14 LUFS + voice noise reduction (FFmpeg after the encoder) ----
  const loud = await exportTo('v24d-electron-loud.mp4', { loudnorm: true, denoise: true });
  const L = loudness(loud.out);
  check('App báo: chuẩn hóa về −14 LUFS ± 1, đỉnh thật ≤ −1 dBTP, đã lọc ồn', loud.ex.loudness && Math.abs(loud.ex.loudness.after + 14) <= 1 && loud.ex.loudness.truePeak <= -1 && loud.ex.denoised === true, { loudness: loud.ex.loudness, denoised: loud.ex.denoised });
  check('ffmpeg ebur128 đo lại: −14 LUFS ± 1, đỉnh thật ≤ −1 dBTP', Math.abs(L.I + 14) <= 1 && L.TP <= -1, L);
  const d2 = duckDepth(decodeMono(loud.out));
  check('Sau chuẩn hóa vẫn hạ nhạc dưới giọng −12 dB ± 1,5', Math.abs(d2.depth + 12) <= 1.5, { depth: +d2.depth.toFixed(2) });
  check('Thời gian bước FFmpeg (đo + chuẩn hóa + kiểm tra)', true, { totalMs: loud.wallMs, encodeMs: loud.ex.encodeMs, ffmpegMs: loud.wallMs - loud.ex.encodeMs });

  // ---- 4. 2.4 E: tab Âm thanh → process the video's own sound before exporting (preview = export) ----
  const sample = path.resolve('tests/fixtures/sample_3min.mp4');
  const sampleSize = fs.statSync(sample).size;
  await win.getByTestId('tab-audio').click();
  await win.getByTestId('fx-loudnorm').click();
  await win.waitForFunction(() => !!window.__pcgx.editor.getState().doc.source.audioFx, null, { timeout: 240000 });
  await win.waitForFunction((u0) => window.__pcgx.editor.getState().sourceRef.url !== u0, sourceUrl0, { timeout: 20000 });
  const fx1 = await win.evaluate(() => window.__pcgx.editor.getState().doc.source.audioFx);
  const Lfx = loudness(fx1.path);
  check('Chuẩn hóa ở tab Âm thanh: bản sao −14 LUFS ± 1 trong thư mục dữ liệu, file gốc giữ nguyên, trình xem đọc bản sao', fx1.loudnorm && !fx1.denoise && /\.lufs14\.mp4$/.test(fx1.path) && Math.abs(Lfx.I + 14) <= 1 && fs.statSync(sample).size === sampleSize, { fx: fx1, ebur128: Lfx });
  const status1 = await win.getByTestId('fx-status').innerText();
  check('Tab Âm thanh báo đang nghe bản đã chuẩn hóa (trước → sau)', /chuẩn hóa/.test(status1) && /LUFS/.test(status1), status1);
  // export with the same 12 s, music and sound effects muted, no FFmpeg step at the export: the gain is in the file
  await win.evaluate(() => window.__pcgx.editor.getState().commit('test tắt nhạc', (d) => ({ ...d, tracks: d.tracks.map((t) => (t.kind === 'music' || t.kind === 'sfx' ? { ...t, muted: true } : t)) })));
  const fxOut = await exportTo('v24e-electron-fx.mp4', {});
  const gain = rmsDb(decodeMono(fxOut.out), 0.2, 1.3) - rmsDb(xp, 0.2, 1.3);
  const want = fx1.after - fx1.before;
  check('File xuất mang âm thanh đã chuẩn hóa ở tab Âm thanh (chênh so với bản thường = after − before ± 1 dB)', Math.abs(gain - want) <= 1, { gain: +gain.toFixed(2), want: +want.toFixed(2) });
  // + noise filter, then undo / redo switch the file back and forth, both off = original
  await win.getByTestId('fx-denoise').click();
  await win.waitForFunction(() => window.__pcgx.editor.getState().doc.source.audioFx?.denoise === true, null, { timeout: 240000 });
  const fx2 = await win.evaluate(() => window.__pcgx.editor.getState().doc.source.audioFx.path);
  await win.evaluate(() => window.__pcgx.editor.getState().undo());
  await win.waitForTimeout(1500);
  const afterUndo = await win.evaluate(() => ({ fx: window.__pcgx.editor.getState().doc.source.audioFx?.path, url: window.__pcgx.editor.getState().sourceRef.url }));
  check('Lọc ồn thêm vào: bản sao mới (lọc ồn + chuẩn hóa); Hoàn tác trở lại bản chỉ chuẩn hóa', /\.loconlufs14\.mp4$/.test(fx2) && afterUndo.fx === fx1.path, { fx2, afterUndo: afterUndo.fx });
  await win.getByTestId('fx-loudnorm').click();
  await win.waitForFunction(() => !window.__pcgx.editor.getState().doc.source.audioFx, null, { timeout: 20000 });
  await win.waitForTimeout(1500);
  const offStatus = await win.getByTestId('fx-status').innerText();
  check('Tắt cả hai: về âm thanh gốc', /âm thanh gốc/.test(offStatus), offStatus);
  await win.screenshot({ path: 'test-results/v24e-electron-audio-fx.png' });
  check('Không có lỗi console', consoleErrors.length === 0, consoleErrors.slice(0, 3));

  await app.close();
  fs.rmSync(userData, { recursive: true, force: true });
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} đạt`);
  fs.writeFileSync(path.resolve('test-results/electron-smoke-audio.json'), JSON.stringify(results, null, 1));
  process.exit(failed.length ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
