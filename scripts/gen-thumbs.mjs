// 2.4 C — thumbnails of the "Đồ họa" library, rendered by the graphics
// runtime itself (lab page ?gfxlab, same code as the preview and the export):
// every template and every preset, at meta.thumbAt (default 60 % of the
// duration), cropped to what is drawn and centred on a 320×200 card.
// Layout templates (meta.layout) are shown on the speaker stand-in.
//   node scripts/gen-thumbs.mjs            → src/graphics/thumbs/<id>[--<preset>].webp
//   node scripts/gen-thumbs.mjs --check    → exit 1 when a thumbnail is missing
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { existsSync, mkdirSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const OUT = 'src/graphics/thumbs';
const check = process.argv.includes('--check');
mkdirSync(OUT, { recursive: true });

const server = await createServer({ server: { port: 5198, strictPort: false }, logLevel: 'error' });
await server.listen();
const url = server.resolvedUrls.local[0];
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 800, height: 1000 } });
page.on('console', (m) => m.type() === 'error' && console.log('[page]', m.text()));
await page.goto(`${url}?gfxlab`);
await page.waitForFunction(() => !!window.__lab, null, { timeout: 60000 });
const problems = await page.evaluate(() => window.__lab.problems());
if (problems.length) {
  console.log('Mẫu lỗi:', problems);
  process.exitCode = 1;
}
const list = await page.evaluate(() => window.__lab.templates());
const want = new Set();
let made = 0;
for (const def of list) {
  for (const preset of [null, ...def.presets]) {
    const name = preset ? `${def.id}--${preset.id}` : def.id;
    want.add(`${name}.webp`);
    const file = join(OUT, `${name}.webp`);
    if (check) {
      if (!existsSync(file)) {
        console.log('Thiếu ảnh thu nhỏ', file);
        process.exitCode = 1;
      }
      continue;
    }
    const dur = preset?.duration ?? def.duration;
    const t = Math.min(dur - 0.05, def.thumbAt ?? dur * 0.6);
    const layout = !!def.layout || def.thumbFrame;
    await page.evaluate((o) => window.__lab.render(o), {
      items: [{ templateId: def.id, presetId: preset?.id, duration: dur }],
      t,
      bg: layout ? 'speaker' : 'none',
      w: 360,
      h: 640,
      hits: [[Math.max(0, t - 0.4), t + 0.4]],
    });
    const png = await page.locator('#lab-stage').screenshot({ omitBackground: true });
    const data = await page.evaluate(([b64, fit]) => window.__lab.thumb(`data:image/png;base64,${b64}`, 'dark', 0.82, fit), [png.toString('base64'), layout]);
    writeFileSync(file, Buffer.from(data.split(',')[1], 'base64'));
    made++;
  }
}
if (!check) {
  // thumbnails of templates / presets that no longer exist
  for (const f of readdirSync(OUT)) if (f.endsWith('.webp') && !want.has(f)) unlinkSync(join(OUT, f));
  console.log(`${made} ảnh thu nhỏ → ${OUT}`);
}
await browser.close();
await server.close();
