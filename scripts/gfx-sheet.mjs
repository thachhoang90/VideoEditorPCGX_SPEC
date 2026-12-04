// 2.4 C — contact sheet of graphics templates rendered by the runtime (dev
// helper, used while writing templates and for the test report).
//   node scripts/gfx-sheet.mjs out.png [kit=den-vang] [bg=video] [w=270] spec…
// spec = templateId[:presetId][@t]  (t in seconds, default: 60 % of the duration)
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';

const args = process.argv.slice(2);
const out = args.shift();
const opt = { kit: undefined, bg: 'video', w: 270, hits: undefined };
const specs = [];
for (const a of args) {
  const m = /^(kit|bg|w|hits)=(.*)$/.exec(a);
  if (m) opt[m[1]] = m[1] === 'w' ? Number(m[2]) : m[2];
  else specs.push(a);
}
const w = opt.w;
const h = Math.round((w * 16) / 9);

const server = await createServer({ server: { port: 5199, strictPort: false }, logLevel: 'error' });
await server.listen();
const url = server.resolvedUrls.local[0];
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
page.on('console', (m) => m.type() === 'error' && console.log('[page]', m.text()));
await page.goto(`${url}?gfxlab`);
await page.waitForFunction(() => !!window.__lab, null, { timeout: 60000 });
const problems = await page.evaluate(() => window.__lab.problems());
if (problems.length) console.log('Mẫu lỗi:', problems);
const list = await page.evaluate(() => window.__lab.templates());
const all = specs.length ? specs : list.flatMap((t) => [t.id, ...t.presets.map((p) => `${t.id}:${p.id}`)]);
const shots = [];
// spec: "a[:preset]+b[:preset]@t" (several items in one shot, the first gives the time)
const hits = opt.hits ? opt.hits.split(',').map((r) => r.split('-').map(Number)) : undefined;
for (const s of all) {
  const [itemsPart, tPart] = s.split('@');
  const items = [];
  let dur = 0;
  let thumbAt;
  for (const part of itemsPart.split('+')) {
    const [id, presetId] = part.split(':');
    const def = list.find((t) => t.id === id);
    if (!def) {
      console.log('Không có mẫu', id);
      continue;
    }
    const preset = def.presets.find((p) => p.id === presetId);
    if (!items.length) {
      dur = preset?.duration ?? def.duration;
      thumbAt = def.thumbAt;
    }
    items.push({ templateId: id, presetId, duration: Math.max(dur, preset?.duration ?? def.duration) });
  }
  if (!items.length) continue;
  const t = tPart !== undefined ? Number(tPart) : (thumbAt ?? dur * 0.6);
  try {
    await page.evaluate((o) => window.__lab.render(o), { items, t, kit: opt.kit, bg: opt.bg, w, h, hits });
    const png = await page.locator('#lab-stage').screenshot();
    shots.push({ label: `${s} @${t.toFixed(2)}`, data: png.toString('base64') });
  } catch (e) {
    console.log('Lỗi', s, e.message);
  }
}
const cols = Math.min(6, shots.length);
await page.setViewportSize({ width: cols * (w + 12) + 12, height: 900 });
await page.setContent(
  `<body style="margin:0;background:#111;font:12px sans-serif;color:#ddd"><div style="display:grid;grid-template-columns:repeat(${cols},${w}px);gap:12px;padding:12px">${shots
    .map((s) => `<figure style="margin:0"><img src="data:image/png;base64,${s.data}" width="${w}" height="${h}" style="display:block"><figcaption>${s.label}</figcaption></figure>`)
    .join('')}</div></body>`,
);
writeFileSync(out, await page.screenshot({ fullPage: true }));
console.log(`${shots.length} hình → ${out}`);
await browser.close();
await server.close();
