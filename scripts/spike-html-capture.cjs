// 2.4 giai đoạn A — SPIKE (not part of the app): can the desktop export grab a
// layer of HTML/CSS graphics animated with the Web Animations API, frame by
// frame at timeline time t, from an offscreen transparent Electron window?
// Measures, at 1080×1920:
//   - speed of capturePage() (A1) and of the offscreen "paint" event (A2),
//     including the raw BGRA bitmap the export would draw
//   - determinism: the same t gives the same pixels whatever the order of the
//     seeks, and in a fresh window; the two capture paths agree
//   - transparency: alpha 0 outside the graphics, soft alpha in shadows / blur
// Usage: npx electron scripts/spike-html-capture.cjs   (Linux: xvfb-run -a …;
//        SPIKE_NO_GPU=1 to force software rendering)
// Writes test-results/spike-html-capture.json and a few frames as PNG
// (composited on a checkerboard so the transparency can be seen).
const { app, BrowserWindow, ipcMain, nativeImage } = require('electron');
const { createHash } = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const W = 1080;
const H = 1920;
const FPS = 30;
const OUT = path.resolve(__dirname, '../test-results');
const FONT = path.resolve(__dirname, '../node_modules/@fontsource/be-vietnam-pro/files');

// Fonts as data: URLs — Chromium blocks file:// fonts on a file:// page (CORS);
// the app will serve them through its own protocol.
// Fontsource splits a font in subsets: Latin + Vietnamese (unicode-range) are both needed.
const fontUrl = (sub, w) => `data:font/woff2;base64,${fs.readFileSync(path.join(FONT, `be-vietnam-pro-${sub}-${w}-normal.woff2`)).toString('base64')}`;
const VI_RANGE = 'U+0102-0103,U+0110-0111,U+0128-0129,U+0168-0169,U+01A0-01A1,U+01AF-01B0,U+0300-0301,U+0303-0304,U+0308-0309,U+0323,U+0329,U+1EA0-1EF9,U+20AB';
const LATIN_RANGE = 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD';
const fontFaces = [400, 700, 800]
  .flatMap((w) => [
    `@font-face{font-family:BVP;font-weight:${w};src:url("${fontUrl('latin', w)}");unicode-range:${LATIN_RANGE}}`,
    `@font-face{font-family:BVP;font-weight:${w};src:url("${fontUrl('vietnamese', w)}");unicode-range:${VI_RANGE}}`,
  ])
  .join('\n');

// A HyperFrames-like composition: title "blur → sharp" (serif emphasis),
// yellow highlighter, lower third with shadow, SVG stroke drawing, counter,
// gradient card. Only WAAPI; nothing reads the clock.
const html = `<!doctype html><html><head><meta charset="utf-8"><style>
${fontFaces}
html,body{margin:0;width:${W}px;height:${H + 1}px;background:transparent;overflow:hidden;font-family:BVP,sans-serif}
#seq{position:absolute;left:0;top:${H}px;width:4px;height:1px;background:#000}
.title{position:absolute;left:80px;right:80px;top:360px;font:800 104px/1.1 BVP;color:#fff;text-shadow:0 6px 30px rgba(0,0,0,.55)}
.title em{font-style:normal;font-family:Georgia,serif;font-weight:700;color:#ffe27a}
.mark{position:relative;display:inline-block}
.title{isolation:isolate}
.mark::before{content:"";position:absolute;left:-8px;right:-8px;bottom:6px;height:44%;background:#ffd400;z-index:-1;transform-origin:0 50%;transform:scaleX(var(--k,0))}
.mark span{position:relative;color:#111}
.lower{position:absolute;left:60px;bottom:420px;padding:28px 40px;border-radius:28px;background:linear-gradient(135deg,rgba(20,24,38,.92),rgba(40,48,80,.86));box-shadow:0 24px 60px rgba(0,0,0,.45);color:#fff}
.lower b{display:block;font:700 54px BVP}
.lower small{display:block;font:400 34px BVP;color:#b9c3ff;margin-top:6px}
svg{position:absolute;right:90px;top:820px}
.num{position:absolute;left:90px;top:860px;font:800 160px BVP;color:#7ef0c8;-webkit-text-stroke:2px rgba(0,0,0,.3)}
.chip{position:absolute;right:80px;bottom:760px;width:300px;height:300px;border-radius:50%;background:radial-gradient(circle at 30% 30%,#ff8a5c,#c2185b);filter:drop-shadow(0 20px 30px rgba(0,0,0,.5))}
</style></head><body>
<div class="title" id="t">Dựng video <em>nhanh gấp 3</em> với <span class="mark" id="m"><span>mẫu đồ họa</span></span></div>
<div class="num" id="n">0%</div>
<svg width="380" height="380" viewBox="0 0 380 380"><circle cx="190" cy="190" r="160" fill="none" stroke="rgba(255,255,255,.18)" stroke-width="26"/><circle id="ring" cx="190" cy="190" r="160" fill="none" stroke="#7ef0c8" stroke-width="26" stroke-linecap="round" stroke-dasharray="1005" stroke-dashoffset="1005" transform="rotate(-90 190 190)"/></svg>
<div class="chip" id="c"></div>
<div id="seq"></div>
<div class="lower" id="l"><b>BS. Nguyễn Văn Ánh</b><small>Khoa Hồi sức – Bệnh viện Nhi</small></div>
<script>
// registered BEFORE animating, and inherited (the ::before reads it)
CSS.registerProperty({name:'--k',syntax:'<number>',inherits:true,initialValue:'0'});
const ease='cubic-bezier(.2,.8,.2,1)';
const opt=(delay,duration,extra={})=>({delay,duration,fill:'both',easing:ease,...extra});
t.animate([{opacity:0,filter:'blur(24px)',transform:'translateY(40px)'},{opacity:1,filter:'blur(0)',transform:'none'}],opt(0,900));
m.animate([{'--k':0},{'--k':1}],opt(700,600));
document.getElementById('ring').animate([{strokeDashoffset:1005},{strokeDashoffset:1005*0.28}],opt(400,1600));
const numAnim=n.animate([{opacity:0,transform:'scale(.6)'},{opacity:1,transform:'none'}],opt(300,500));
c.animate([{transform:'translateX(420px) rotate(-40deg)'},{transform:'none'}],opt(600,800,{easing:'cubic-bezier(.34,1.56,.64,1)'}));
l.animate([{transform:'translateX(-120%)',opacity:0},{transform:'none',opacity:1}],opt(1200,700));
// an exit must not fill backwards: with fill 'both' its first keyframe would
// override the entrance before it starts
l.animate([{transform:'none',opacity:1},{transform:'translateY(60px)',opacity:0}],opt(2600,400,{fill:'forwards'}));
// text driven by time (what a template would do): derived from t, not from a clock
// seek number → colour of the marker row (outside the exported area): the
// capture keeps only a frame that shows this number, never a stale one
window.seek=async(sec,no)=>{
  document.getElementById('seq').style.background='rgb('+(no>>16&255)+','+(no>>8&255)+','+(no&255)+')';
  for(const a of document.getAnimations()){a.pause();a.currentTime=sec*1000;}
  const p=Math.max(0,Math.min(1,(sec-0.4)/1.6));n.textContent=Math.round(72*(1-Math.pow(1-p,3)))+'%';
  await document.fonts.ready;
  await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
  return document.getAnimations().length;
};
</script></body></html>`;

function sha(buf) {
  return createHash('sha256').update(buf).digest('hex').slice(0, 16);
}

/** BGRA bitmap → PNG over a checkerboard (to see transparency). */
function savePreview(bitmap, size, file) {
  const out = Buffer.alloc(bitmap.length);
  for (let y = 0; y < size.height; y++)
    for (let x = 0; x < size.width; x++) {
      const i = (y * size.width + x) * 4;
      const bg = ((x >> 5) + (y >> 5)) & 1 ? 200 : 150;
      const a = bitmap[i + 3] / 255;
      // offscreen bitmaps are premultiplied BGRA
      for (let c = 0; c < 3; c++) out[i + c] = Math.round(bitmap[i + c] + bg * (1 - a));
      out[i + 3] = 255;
    }
  fs.writeFileSync(file, nativeImage.createFromBitmap(out, size).toPNG());
}

async function makeWindow(file) {
  const win = new BrowserWindow({
    show: false,
    width: W,
    height: H + 1,
    useContentSize: true,
    enableLargerThanScreen: true,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    webPreferences: { offscreen: true, backgroundThrottling: false },
  });
  win.webContents.setFrameRate(240);
  win.setContentSize(W, H + 1);
  await win.loadFile(file);
  // fonts load lazily: ask for every face used, then wait (a template runtime must do the same)
  win.fontsOk = await win.webContents.executeJavaScript(
    "Promise.all(['400 34px BVP','700 54px BVP','800 104px BVP'].map((f) => document.fonts.load(f, 'Dựng Ánh ự'))).then(() => ['400 34px BVP','700 54px BVP','800 104px BVP'].every((f) => document.fonts.check(f, 'Dựng Ánh ự')))",
  );
  return win;
}

let seekNo = 0;
const stats = { retries: 0, captures: 0 };

/** Marker colour (seek number) and the exported area of a BGRA frame. */
function split(img) {
  const size = img.getSize();
  const b = img.toBitmap();
  const i = H * size.width * 4;
  return { no: (b[i + 2] << 16) | (b[i + 1] << 8) | b[i], bitmap: b.subarray(0, i), size: { width: size.width, height: H } };
}

/** A1: seek, then capturePage until the frame shows this seek. */
async function capture(win, t) {
  const no = (++seekNo) & 0xffffff;
  await win.webContents.executeJavaScript(`seek(${t}, ${no})`);
  for (let tries = 0; ; tries++) {
    const f = split(await win.webContents.capturePage());
    stats.captures++;
    if (f.no === no) return f;
    stats.retries++;
    if (tries > 50) throw new Error(`capturePage: no frame for seek ${no}`);
    await new Promise((r) => setTimeout(r, 4));
  }
}

/** A2: seek, then the first offscreen "paint" that shows this seek. */
function paintCapture(win) {
  let want = -1;
  let done = null;
  win.webContents.on('paint', (_e, _dirty, image) => {
    if (!done) return;
    const f = split(image);
    if (f.no === want) {
      const d = done;
      done = null;
      d(f);
    }
  });
  return async (t) => {
    want = (++seekNo) & 0xffffff;
    const p = new Promise((r) => (done = r));
    await win.webContents.executeJavaScript(`seek(${t}, ${want})`);
    win.webContents.invalidate();
    return p;
  };
}

function alphaAt(b, size, x, y) {
  return b[(y * size.width + x) * 4 + 3];
}

// SPIKE_NO_GPU=1: software rendering only (a PC without a usable GPU)
if (process.env.SPIKE_NO_GPU === '1') app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const file = path.join(os.tmpdir(), 'pcgx-spike-graphics.html');
  fs.writeFileSync(file, html);
  const res = { machine: { cpus: os.cpus().length, cpu: os.cpus()[0]?.model, platform: process.platform, electron: process.versions.electron, chrome: process.versions.chrome, gpu: process.env.SPIKE_NO_GPU === '1' ? 'tắt' : 'mặc định' }, size: `${W}x${H}` };
  const win = await makeWindow(file);
  res.machine.gpuStatus = app.getGPUFeatureStatus().gpu_compositing;
  res.fontsLoaded = win.fontsOk;

  // warm-up
  for (const t of [0, 1, 2]) await capture(win, t);
  const first = await capture(win, 0.5);
  res.captureSize = { ...first.size, window: `${W}x${H + 1} (1 hàng đánh dấu)` };

  // A1: capturePage — 90 frames (3 s at 30 fps), forward
  const N = 90;
  const hashes = [];
  let t0 = performance.now();
  for (let k = 0; k < N; k++) hashes.push(sha((await capture(win, k / FPS)).bitmap));
  const a1 = performance.now() - t0;
  res.capturePage = { retriesPerFrame: +(stats.retries / Math.max(1, stats.captures - stats.retries)).toFixed(2), frames: N, ms: Math.round(a1), fps: +(N / (a1 / 1000)).toFixed(1), msPerFrame: +(a1 / N).toFixed(1), distinctFrames: new Set(hashes).size };

  // only the seek (layout + paint, no readback): what the page costs
  t0 = performance.now();
  for (let k = 0; k < N; k++) await win.webContents.executeJavaScript(`seek(${k / FPS}, 0)`);
  res.seekOnly = { msPerFrame: +((performance.now() - t0) / N).toFixed(1) };

  // determinism: backwards, random order, and a fresh window
  const back = [];
  for (let k = N - 1; k >= 0; k--) back[k] = sha((await capture(win, k / FPS)).bitmap);
  const order = [...Array(N).keys()].sort((a, b) => ((a * 7919) % 97) - ((b * 7919) % 97));
  const rnd = [];
  for (const k of order) rnd[k] = sha((await capture(win, k / FPS)).bitmap);
  const win2 = await makeWindow(file);
  const fresh = [];
  for (const k of [0, 15, 36, 45, 60, 89]) fresh.push([k, sha((await capture(win2, k / FPS)).bitmap) === hashes[k]]);
  // what a mismatch is: a stale frame (equals a neighbour) or a few pixels
  const diag = [];
  for (let k = 0; k < N; k++) {
    if (back[k] === hashes[k] && rnd[k] === hashes[k]) continue;
    const near = [k - 2, k - 1, k + 1, k + 2].filter((j) => j >= 0 && j < N && (hashes[j] === back[k] || hashes[j] === rnd[k]));
    const a = (await capture(win, k / FPS)).bitmap;
    const b = (await capture(win2, k / FPS)).bitmap;
    let n = 0;
    let max = 0;
    for (let i = 0; i < a.length; i++) {
      const d = Math.abs(a[i] - b[i]);
      if (d) n++;
      if (d > max) max = d;
    }
    diag.push({ k, staleLikeFrame: near, recaptureVsFresh: { bytes: n, max } });
  }
  res.mismatches = diag;
  res.determinism = {
    backwardsSame: back.filter((h, k) => h === hashes[k]).length,
    randomOrderSame: rnd.filter((h, k) => h === hashes[k]).length,
    of: N,
    freshWindowSame: fresh.filter(([, ok]) => ok).length,
    freshChecked: fresh.length,
  };

  // A2: offscreen paint event
  const viaPaint = paintCapture(win2);
  for (const t of [0, 1]) await viaPaint(t);
  t0 = performance.now();
  const paintHashes = [];
  for (let k = 0; k < N; k++) paintHashes.push(sha((await viaPaint(k / FPS)).bitmap));
  const a2 = performance.now() - t0;
  res.paintEvent = { frames: N, ms: Math.round(a2), fps: +(N / (a2 / 1000)).toFixed(1), sameAsCapturePage: paintHashes.filter((h, k) => h === hashes[k]).length };

  // transparency
  const mid = await capture(win, 1.5);
  const s = mid.size;
  res.alpha = {
    corner: alphaAt(mid.bitmap, s, 5, 5),
    insideLowerThird: alphaAt(mid.bitmap, s, 300, H - 480),
    shadowBelowCard: alphaAt(mid.bitmap, s, 300, H - 400),
    partialPixels: (() => {
      let n = 0;
      for (let i = 3; i < mid.bitmap.length; i += 4 * 97) if (mid.bitmap[i] > 0 && mid.bitmap[i] < 255) n++;
      return n;
    })(),
  };
  for (const t of [0.3, 1.0, 2.0]) savePreview((await capture(win, t)).bitmap, s, path.join(OUT, `spike-html-${t.toFixed(1)}.png`));

  // IPC: the export runs in a renderer worker; each frame (≈ 8.3 MB BGRA) must
  // reach it. Main → renderer copy, renderer acknowledges.
  const rx = new BrowserWindow({ show: false, webPreferences: { nodeIntegration: true, contextIsolation: false } });
  await rx.loadURL('data:text/html,<script>const {ipcRenderer}=require("electron");ipcRenderer.on("frame",(e,b)=>ipcRenderer.send("ack",b.byteLength))</script>');
  const frame = (await capture(win, 1.5)).bitmap;
  const M = 30;
  t0 = performance.now();
  for (let k = 0; k < M; k++) {
    const ack = new Promise((r) => ipcMain.once('ack', (_e, n) => r(n)));
    rx.webContents.send('frame', frame);
    await ack;
  }
  const ipcMs = (performance.now() - t0) / M;
  res.ipcToRenderer = { mbPerFrame: +(frame.length / 1048576).toFixed(1), msPerFrame: +ipcMs.toFixed(1) };
  rx.destroy();

  res.verdict = {
    fpsTarget10: res.capturePage.fps >= 10 || res.paintEvent.fps >= 10,
    deterministic: res.determinism.backwardsSame === N && res.determinism.randomOrderSame === N && res.determinism.freshWindowSame === res.determinism.freshChecked,
    transparent: res.alpha.corner === 0 && res.alpha.insideLowerThird > 200,
  };
  fs.writeFileSync(path.join(OUT, 'spike-html-capture.json'), JSON.stringify(res, null, 1));
  console.log(JSON.stringify(res, null, 1));
  app.exit(0);
});
