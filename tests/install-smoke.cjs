// 2.4 (giai đoạn A) — Windows installer test (GitHub Actions windows-latest):
//   1. silent install, per user, no admin (Setup.exe /S) → registry entry,
//      files, shortcuts, FFmpeg / ffprobe / yt-dlp + licences in resources/tools
//   2. launch the installed app: tools found ("full" edition, bundled FFmpeg
//      8.1.1), app update supported, HEVC → H.264 proxy and −14 LUFS with the
//      bundled ffmpeg.exe, HEVC opened through the UI (proxy dialog or direct)
//   3. update: a newer build (test-only version, never published) is served
//      locally; the installed app checks, downloads and installs it silently
//      (electron-updater) → the registry shows the new version
//   4. silent uninstall → registry entry and program files gone, user data kept
//   5. the portable "lite" .exe is much smaller (no tools inside)
// Usage (Windows): node tests/install-smoke.cjs <release dir> <next release dir>
const { _electron } = require('@playwright/test');
const { execFileSync, spawn, spawnSync } = require('child_process');
const http = require('http');
const path = require('path');
const fs = require('fs');
const os = require('os');

const PRODUCT = 'Video Editor PCGX - thsky';
const releaseDir = path.resolve(process.argv[2] || 'release');
const nextDir = path.resolve(process.argv[3] || 'release-next');
const out = path.resolve('test-results');
fs.mkdirSync(out, { recursive: true });

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? 'ĐẠT ' : 'LỖI '} ${name}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`);
  return !!ok;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const win_close = (app) => (app ? app.close().catch(() => {}) : Promise.resolve());

function ps(command) {
  // `exit 0`: with -ErrorAction SilentlyContinue a missing key still leaves $? false, and
  // powershell -Command then exits 1 with empty output (seen on windows-latest before the install).
  return execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', `${command}; exit 0`], { encoding: 'utf8' }).trim();
}

/** The app's entry under HKCU\…\Uninstall (per-user install), or null. */
function regEntry() {
  const j = ps(
    "Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*' -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -like 'Video Editor PCGX*' } | Select-Object DisplayName,DisplayVersion,InstallLocation,UninstallString,QuietUninstallString,Publisher | ConvertTo-Json -Compress",
  );
  if (!j) return null;
  const v = JSON.parse(j);
  return Array.isArray(v) ? v[0] : v;
}

async function waitFor(fn, ms, step = 2000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() > end) return null;
    await sleep(step);
  }
}

function setupIn(dir) {
  const f = fs.readdirSync(dir).find((n) => /^VideoEditorPCGX-Setup-.*\.exe$/.test(n));
  if (!f) throw new Error(`Không thấy bộ cài trong ${dir}`);
  return path.join(dir, f);
}

function lufs(ffmpeg, file) {
  const r = spawnSync(ffmpeg, ['-hide_banner', '-nostats', '-i', file, '-map', '0:a:0', '-af', 'ebur128', '-f', 'null', '-'], { encoding: 'utf8' });
  const s = r.stderr.slice(r.stderr.lastIndexOf('Summary:'));
  const m = /I:\s*(-?\d+(?:\.\d+)?)\s*LUFS/.exec(s);
  return m ? Number(m[1]) : null;
}

function codecOf(ffprobe, file) {
  return execFileSync(ffprobe, ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=codec_name', '-of', 'csv=p=0', file], { encoding: 'utf8' }).trim();
}

/** Static server for the "next" release folder (latest.yml + installer), like GitHub Releases. */
function serve(dir) {
  return new Promise((done) => {
    const srv = http.createServer((req, res) => {
      const name = decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '');
      const file = path.join(dir, name);
      if (!name || name.includes('..') || !fs.existsSync(file)) {
        res.writeHead(404);
        return res.end();
      }
      const size = fs.statSync(file).size;
      res.writeHead(200, { 'content-length': size, 'content-type': 'application/octet-stream' });
      if (req.method === 'HEAD') return res.end();
      fs.createReadStream(file).pipe(res);
    });
    srv.listen(0, '127.0.0.1', () => done(srv));
  });
}

(async () => {
  if (process.platform !== 'win32') throw new Error('Chỉ chạy trên Windows');
  const setup = setupIn(releaseDir);
  const nextSetup = setupIn(nextDir);
  const nextVersion = /version:\s*([^\s]+)/.exec(fs.readFileSync(path.join(nextDir, 'latest.yml'), 'utf8'))[1];
  const baseVersion = /Setup-(.+)\.exe$/.exec(setup)[1];
  console.log({ setup, nextSetup, baseVersion, nextVersion });

  // ---- 1. install ----
  if (regEntry()) throw new Error('Máy đã cài sẵn app: hãy gỡ trước khi thử');
  const t0 = Date.now();
  const inst = spawnSync(setup, ['/S'], { stdio: 'inherit' });
  const reg = await waitFor(regEntry, 180000);
  check('Cài im lặng (per-user, không cần quyền admin)', inst.status === 0 && reg && reg.DisplayVersion === baseVersion, { code: inst.status, ms: Date.now() - t0, reg });
  if (!reg) throw new Error('Không cài được');
  // electron-builder's per-user NSIS does not write InstallLocation: take the
  // folder of the uninstaller ("…\\Programs\\video-editor-pcgx\\Uninstall ….exe" /currentuser).
  const uninstallExe = /^"([^"]+)"/.exec(reg.UninstallString || '')?.[1];
  const dir = (reg.InstallLocation || (uninstallExe ? path.dirname(uninstallExe) : '')).replace(/^"|"$/g, '');
  check('Cài vào %LOCALAPPDATA%\\Programs (không cần quyền admin)', dir.toLowerCase().startsWith(path.join(process.env.LOCALAPPDATA, 'Programs').toLowerCase()), dir);
  const exe = path.join(dir, `${PRODUCT}.exe`);
  const tools = path.join(dir, 'resources', 'tools');
  const need = [exe, path.join(dir, 'resources', 'app.asar'), path.join(dir, 'resources', 'app-update.yml'), ...['ffmpeg.exe', 'ffprobe.exe', 'yt-dlp.exe', 'tools.json', 'licenses/FFmpeg-LICENSE-GPLv3.txt', 'licenses/yt-dlp-LICENSE-Unlicense.txt'].map((f) => path.join(tools, f))];
  const missing = need.filter((f) => !fs.existsSync(f));
  check('Có đủ file app + FFmpeg, ffprobe, yt-dlp, giấy phép', missing.length === 0, missing.length ? missing : `${need.length} file`);
  const desktop = path.join(os.homedir(), 'Desktop', 'Video Editor PCGX.lnk');
  const startMenu = path.join(process.env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Video Editor PCGX.lnk');
  check('Có lối tắt Desktop và Start Menu', fs.existsSync(desktop) && fs.existsSync(startMenu), { desktop: fs.existsSync(desktop), startMenu: fs.existsSync(startMenu) });

  // ---- 2. the installed app ----
  const ffmpeg = path.join(tools, 'ffmpeg.exe');
  const ffprobe = path.join(tools, 'ffprobe.exe');
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'pcgx-install-'));
  const hevc = path.join(work, 'phone-hevc.mp4');
  execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=1280x720:r=30:d=3', '-f', 'lavfi', '-i', 'sine=f=440:d=3', '-c:v', 'libx265', '-x265-params', 'log-level=error', '-preset', 'ultrafast', '-tag:v', 'hvc1', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', hevc]);
  const quiet = path.join(work, 'quiet.mp4');
  execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=15:d=6', '-f', 'lavfi', '-i', 'sine=f=220:d=6,volume=0.03', '-c:v', 'libx264', '-c:a', 'aac', '-shortest', quiet]);

  // A failure here is recorded and the test goes on (update, uninstall) so one CI run shows everything.
  let app = null;
  try {
    app = await _electron.launch({ executablePath: exe, env: { ...process.env, PCGX_NO_AUTO_UPDATE: '1' } });
    const win = await app.firstWindow();
    await win.waitForLoadState('domcontentloaded');
    await win.waitForTimeout(1500);
    const skip = win.getByRole('button', { name: 'Bỏ qua' });
    if (await skip.isVisible().catch(() => false)) await skip.click();
    const st = await win.evaluate(() => window.pcgx.toolsStatus());
    const tool = (n) => st.tools.find((t) => t.name === n);
    check('Bản cài đặt nhận ra FFmpeg đi kèm (edition "full")', st.edition === 'full' && tool('ffmpeg').origin === 'bundled' && /^8\.1\.1/.test(tool('ffmpeg').version), { edition: st.edition, ffmpeg: tool('ffmpeg').version });
    check('ffprobe và yt-dlp đi kèm chạy được', !!tool('ffprobe').version && !!tool('yt-dlp').version && ['bundled', 'data'].includes(tool('yt-dlp').origin), { ffprobe: tool('ffprobe').version, ytdlp: tool('yt-dlp').version, origin: tool('yt-dlp').origin });
    const us = await win.evaluate(() => window.pcgx.updateState());
    check('Bản cài đặt tự cập nhật được (electron-updater)', us.canInstall === true && us.current === baseVersion, us);
    const px = await win.evaluate((p) => window.pcgx.makeProxy(p), hevc);
    check('Proxy H.264 từ video HEVC bằng ffmpeg.exe đi kèm', px.ok && codecOf(ffprobe, px.path) === 'h264', px);
    const ap = await win.evaluate((p) => window.pcgx.audioPost(p, { loudnorm: true, denoise: true, audioBitrate: 192000 }), quiet);
    const measured = lufs(ffmpeg, quiet);
    check('Chuẩn hóa −14 LUFS + lọc ồn bằng ffmpeg.exe đi kèm', ap.ok && measured !== null && Math.abs(measured + 14) < 1, { ...ap, measured });
    // the HEVC file through the UI: proxy dialog (no HEVC decoder) or opened directly
    await win.setInputFiles('[data-testid=file-input]', hevc);
    const asked = await win.getByTestId('proxy-dialog').waitFor({ timeout: 20000 }).then(() => true).catch(() => false);
    if (asked) {
      await win.screenshot({ path: path.join(out, 'install-proxy-dialog.png') });
      await win.getByTestId('proxy-dialog').getByRole('button', { name: 'Tạo bản proxy' }).click();
    }
    const ready = await win.waitForFunction(() => window.__pcgx.editor.getState().sourceStatus === 'ready', null, { timeout: 120000 }).then(() => true).catch(() => false);
    const src = await win.evaluate(() => window.__pcgx.editor.getState().doc.source);
    check('Mở video HEVC trong app', ready && !!src && src.duration > 2.5, { askedProxy: asked, proxy: !!src?.proxyPath, codec: src?.videoCodec });
    await win.screenshot({ path: path.join(out, 'install-app.png') });
    await win.getByRole('button', { name: 'Cài đặt', exact: true }).click();
    await win.getByTestId('tool-row-yt-dlp').waitFor({ timeout: 15000 }).catch(() => {});
    await win.getByTestId('update-section').scrollIntoViewIfNeeded().catch(() => {});
    await win.screenshot({ path: path.join(out, 'install-settings-tools.png') });
    await app.close();
  } catch (e) {
    check('Chạy app đã cài', false, String(e?.stack || e).slice(0, 1500));
    await win_close(app);
  }

  // ---- 3. update to the "next" build ----
  const srv = await serve(nextDir);
  const url = `http://127.0.0.1:${srv.address().port}/`;
  const t1 = Date.now();
  const child = spawn(exe, [], { env: { ...process.env, PCGX_UPDATE_URL: url, PCGX_UPDATE_AUTOTEST: '1' }, detached: true, stdio: 'ignore' });
  let childExit = null;
  child.on('exit', (c) => (childExit = c));
  const updated = await waitFor(() => {
    const r = regEntry();
    return r && r.DisplayVersion === nextVersion ? r : null;
  }, 420000, 3000);
  check(`Tự cập nhật ${baseVersion} → ${nextVersion} (tải từ máy chủ cập nhật, cài im lặng)`, !!updated, { ms: Date.now() - t1, appExit: childExit, reg: updated ?? regEntry() });
  await sleep(5000);
  srv.close();

  // ---- 4. uninstall ----
  const r2 = regEntry();
  const quietCmd = r2?.QuietUninstallString || (r2?.UninstallString ? `${r2.UninstallString} /S` : null);
  if (quietCmd) {
    // ps "Start-Process -Wait" handles the quoted path + arguments
    const m = /^"([^"]+)"\s*(.*)$/.exec(quietCmd);
    const t2 = Date.now();
    if (m) spawnSync(m[1], m[2].split(/\s+/).filter(Boolean), { stdio: 'inherit' });
    const gone = await waitFor(() => (regEntry() ? null : true), 180000);
    const leftExe = fs.existsSync(exe);
    check('Gỡ cài đặt im lặng: hết mục trong registry, hết file chương trình', gone && !leftExe, { ms: Date.now() - t2, leftExe });
    check('Gỡ xong vẫn giữ dữ liệu người dùng (cài đặt, dự án, công cụ đã cập nhật)', fs.existsSync(path.join(process.env.APPDATA, PRODUCT)) || fs.existsSync(path.join(process.env.APPDATA, 'video-editor-pcgx')), fs.readdirSync(process.env.APPDATA).filter((n) => /pcgx/i.test(n)));
  } else {
    check('Gỡ cài đặt im lặng', false, 'Không thấy lệnh gỡ trong registry');
  }

  // ---- 5. portable lite ----
  const lite = fs.readdirSync(releaseDir).find((n) => /portable-lite\.exe$/.test(n));
  if (lite) {
    const a = fs.statSync(setup).size;
    const b = fs.statSync(path.join(releaseDir, lite)).size;
    check('Bản portable lite nhỏ hơn hẳn (không kèm công cụ)', b < a * 0.7, { setupMB: Math.round(a / 1048576), liteMB: Math.round(b / 1048576) });
  }

  fs.rmSync(work, { recursive: true, force: true });
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} mục đạt`);
  fs.writeFileSync(path.join(out, 'install-smoke.json'), JSON.stringify(results, null, 1));
  process.exit(failed.length ? 1 : 0);
})().catch((e) => {
  console.error('FAIL', e);
  fs.writeFileSync(path.join(out, 'install-smoke.json'), JSON.stringify([...results, { name: 'exception', ok: false, detail: String(e?.stack || e) }], null, 1));
  process.exit(1);
});
