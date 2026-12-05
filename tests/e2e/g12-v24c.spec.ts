// 2.4 (giai đoạn C): the graphics library (55 entries: templates + presets,
// thumbnails rendered by the runtime, groups, search with or without marks),
// the style kits (one undo step changes graphics, subtitles and transitions),
// the canvas layouts in the preview (blur + darken, split, full-screen
// background, punch-in) and the panels at the screen sizes of Windows at
// 125–150 % (no clipped text). The desktop export of templates and layouts is
// compared 1:1 in tests/electron-smoke-gfxc.cjs.
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { loadFixture, mockSavePicker, state } from './helpers';

const SHOTS = 'docs/screenshots';
const graphics = (page: Page) => state<any[]>(page, "s => s.doc.tracks.find(t => t.kind === 'graphic').clips");
const frame = (page: Page) => page.frameLocator('[data-testid=graphics-layer]');
const undo = (page: Page) => page.keyboard.press('Control+z');

async function seekPreview(page: Page, t: number) {
  await page.evaluate((x) => (window as any).__pcgx.engine.seek(x), t);
  await page.waitForFunction((x) => Math.abs((window as any).__pcgx.graphicsPreview.t - x) < 1e-6, t, { timeout: 15_000 });
  await page.waitForTimeout(150);
}

/** Keep the first t seconds of the fixture, cut in two at t/2 (one cut for the kit transitions). */
async function shortProject(page: Page, t: number) {
  await page.evaluate((x) => (window as any).__pcgx.engine.seek(x), t);
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('s');
  await page.evaluate(() => {
    const ed = (window as any).__pcgx.editor;
    ed.setState({ selection: { kind: 'video', ids: [ed.getState().doc.tracks[0].clips[1].id] } });
  });
  await page.keyboard.press('Delete');
  await page.evaluate((x) => (window as any).__pcgx.engine.seek(x), t / 2);
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('s');
}

/** Elements of a panel whose text is clipped or that stick out of it. */
async function clippedIn(page: Page, selector: string): Promise<string[]> {
  return page.evaluate((sel) => {
    const out: string[] = [];
    for (const root of Array.from(document.querySelectorAll(sel))) {
      const rb = root.getBoundingClientRect();
      if (root.scrollWidth > root.clientWidth + 1) out.push(`${sel}: cuộn ngang ${root.scrollWidth} > ${root.clientWidth}`);
      for (const el of Array.from(root.querySelectorAll<HTMLElement>('*'))) {
        if (el.closest('iframe, canvas, svg, .font-menu-list')) continue;
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden') continue;
        const r = el.getBoundingClientRect();
        if (!r.width || !r.height) continue;
        const name = `${el.tagName.toLowerCase()}${el.dataset.testid ? `[${el.dataset.testid}]` : el.className && typeof el.className === 'string' ? `.${el.className.split(' ')[0]}` : ''} "${(el.textContent ?? '').trim().slice(0, 40)}"`;
        if (r.right > rb.right + 1.5 || r.left < rb.left - 1.5) out.push(`${name}: ra ngoài cột (${Math.round(r.left)}–${Math.round(r.right)} / ${Math.round(rb.left)}–${Math.round(rb.right)})`);
        if (el.tagName === 'SELECT') {
          // the chosen option must fit (padding + arrow ≈ 22 px)
          const sel = el as HTMLSelectElement;
          const txt = sel.selectedOptions[0]?.textContent ?? '';
          const cx = document.createElement('canvas').getContext('2d')!;
          cx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
          const room = sel.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - 18;
          if (cx.measureText(txt).width > room + 0.5) out.push(`${name}: ô chọn bị cắt chữ "${txt}" (${Math.round(cx.measureText(txt).width)} > ${Math.round(room)})`);
          continue;
        }
        if (['INPUT', 'TEXTAREA'].includes(el.tagName)) continue;
        const ownText = Array.from(el.childNodes).some((n) => n.nodeType === 3 && (n.textContent ?? '').trim());
        if (ownText && el.scrollWidth > el.clientWidth + 1 && cs.overflowX !== 'visible' && el.clientWidth > 0) out.push(`${name}: chữ bị cắt (${el.scrollWidth} > ${el.clientWidth})`);
      }
    }
    return out;
  }, selector);
}

test.describe('2.4 C — mẫu đồ họa, bộ phong cách, bố cục', () => {
  test.setTimeout(8 * 60 * 1000);
  test.beforeEach(async ({ page }) => {
    await mockSavePicker(page);
  });

  test('thư viện: 55 mục có ảnh thu nhỏ, nhóm, tìm có/không dấu, thêm và kéo thả', async ({ page }) => {
    await page.goto('/?norestore');
    await loadFixture(page);
    await shortProject(page, 8);
    await page.getByTestId('tab-graphic').click();
    const lib = page.getByTestId('graphics-library');
    await expect(lib).toBeVisible();
    await expect(page.getByTestId('tpl-problems')).toHaveCount(0);
    await expect(page.locator('.tpl-card')).toHaveCount(55);
    // every card has a thumbnail file that loads
    const thumbs = await page.evaluate(async () => {
      const urls = Array.from(document.querySelectorAll<HTMLImageElement>('.tpl-card img.tpl-thumb')).map((i) => i.src);
      const bad: string[] = [];
      for (const u of new Set(urls)) {
        const r = await fetch(u);
        const b = await createImageBitmap(await r.blob()).catch(() => null);
        if (!r.ok || !b || b.width !== 320 || b.height !== 200) bad.push(u);
      }
      return { n: urls.length, bad };
    });
    expect(thumbs.n).toBe(55);
    expect(thumbs.bad).toEqual([]);
    for (const g of ['chu-tieu-de', 'the-danh-sach', 'so-lieu', 'mang-xa-hoi', 'so-do-quy-trinh', 'khung-hieu-ung', 'bo-cuc']) await expect(page.getByTestId(`tpl-group-${g}`)).toBeVisible();

    // search: with or without Vietnamese marks, tags, several words
    const search = page.getByTestId('tpl-search');
    let found = -1;
    for (const q of ['biểu đồ', 'bieu do', 'BIEU DO']) {
      await search.fill(q);
      await expect(page.getByTestId('tpl-bieu-do-cot')).toBeVisible();
      const n = await page.locator('.tpl-card').count();
      expect(n).toBeLessThan(10);
      if (found >= 0) expect(n).toBe(found);
      found = n;
    }
    await search.fill('giá đếm');
    await expect(page.getByTestId('tpl-gia-dem')).toBeVisible();
    expect(await page.locator('.tpl-card').count()).toBeLessThan(20);
    await search.fill('chat');
    await expect(page.getByTestId('tpl-o-chat')).toBeVisible();
    await search.fill('khong co mau nao nhu the nay');
    await expect(page.getByTestId('tpl-none')).toBeVisible();
    await search.fill('');
    await expect(page.locator('.tpl-card')).toHaveCount(55);

    // click = add at the playhead
    await page.evaluate(() => (window as any).__pcgx.engine.seek(1));
    await page.getByTestId('tpl-the-tinh-nang').click();
    let g = await graphics(page);
    expect(g).toHaveLength(1);
    expect(g[0]).toMatchObject({ templateId: 'the-tinh-nang', start: 1 });
    await expect(page.getByTestId('graphic-editor')).toBeVisible();
    // themed parameters show "theo bộ phong cách"
    await expect(page.getByTestId('gp-thAccent-theme')).toBeVisible();

    // drag a card onto the "Đồ họa" lane
    const lane = page.getByTestId('graphic-lane');
    await page.getByTestId('tpl-gia-dem').dragTo(lane, { targetPosition: { x: 300, y: 10 }, force: true });
    g = await graphics(page);
    expect(g.map((c) => c.templateId).sort()).toEqual(['gia-dem', 'the-tinh-nang']);
    await page.screenshot({ path: 'test-results/v24c-library.png' });
  });

  test('bộ phong cách: đổi bộ thì đồ họa, phụ đề, chuyển cảnh đổi theo; Ctrl+Z một lần là về', async ({ page }) => {
    await page.goto('/?norestore');
    await loadFixture(page);
    await shortProject(page, 8);
    await page.getByTestId('tab-graphic').click();
    await page.evaluate(() => (window as any).__pcgx.engine.seek(0.5));
    await page.getByTestId('tpl-tieu-de-lon').click();
    await page.evaluate(() => (window as any).__pcgx.engine.seek(4.5));
    await page.getByTestId('tpl-chu-hop-vang').click();
    // a colour of its own on the title (kit apply puts it back to the kit)
    const id = (await graphics(page))[0].id;
    await page.evaluate((x) => (window as any).__pcgx.graphics.setGraphicParams([x], { thAccent: '#ff0000' }, 'Màu'), id);
    const before = await state<string>(page, 's => JSON.stringify(s.doc)');
    expect(JSON.parse(before).styleKit).toBeUndefined();

    const stageVar = async (name: string) => (await frame(page).locator('#stage').evaluate((el, n) => getComputedStyle(el).getPropertyValue(n).trim(), name)).toLowerCase();
    await seekPreview(page, 1.5);
    expect(await stageVar('--th-accent')).toBe('#f2e36b');

    await page.getByTestId('kit-den-vang').click();
    await expect(page.getByTestId('kit-den-vang')).toHaveAttribute('aria-pressed', 'true');
    const dv = await state<any>(page, 's => s.doc');
    expect(dv.styleKit).toBe('den-vang');
    expect(dv.theme.card).toBe('#17171A');
    const sub = dv.tracks.find((t: any) => t.kind === 'subtitle');
    if (sub) expect(sub.style.preset).toBe('highlight');
    const clips = dv.tracks[0].clips;
    expect(clips).toHaveLength(2);
    expect(clips[1].transitionIn).toMatchObject({ kind: 'blur', auto: 'kit' });
    const gs = dv.tracks.find((t: any) => t.kind === 'graphic').clips;
    expect(gs[0].params.thAccent).toBeUndefined();
    // the kit group comes first in the library
    await expect(page.getByTestId('tpl-group-kit')).toBeVisible();
    await expect(page.getByTestId('kit-tpl-the-tinh-nang')).toBeVisible();
    mkdirSync(SHOTS, { recursive: true });
    const libTop = () => page.evaluate(() => document.querySelectorAll('.panel.left, .panel.left *').forEach((e) => ((e as HTMLElement).scrollTop = 0)));
    await libTop();
    await seekPreview(page, 1.6);
    await page.screenshot({ path: `${SHOTS}/21-bo-phong-cach-den-vang.png` });
    const afterDv = await state<string>(page, 's => JSON.stringify(s.doc)');

    await page.getByTestId('kit-kem-cam-serif').click();
    const kc = await state<any>(page, 's => s.doc');
    expect(kc.styleKit).toBe('kem-cam-serif');
    expect(kc.theme.accent).toBe('#FF8A3D');
    expect(kc.tracks[0].clips[1].transitionIn).toMatchObject({ kind: 'blur', dur: 0.4, auto: 'kit' });
    const ksub = kc.tracks.find((t: any) => t.kind === 'subtitle');
    if (ksub) expect(ksub.style).toMatchObject({ preset: 'serif', emphFont: 'Playfair Display' });
    await seekPreview(page, 1.6);
    expect(await stageVar('--th-accent')).toBe('#ff8a3d');
    expect(await stageVar('--th-card')).toBe('#ffffff');
    expect(await stageVar('--th-title-style')).toBe('italic');
    await libTop();
    await page.screenshot({ path: `${SHOTS}/22-bo-phong-cach-kem-cam.png` });

    // ONE Ctrl+Z → the "Đen – Vàng" project exactly; one more → the project before any kit
    await page.locator('body').click({ position: { x: 5, y: 5 } });
    await undo(page);
    expect(await state<string>(page, 's => JSON.stringify(s.doc)')).toBe(afterDv);
    await undo(page);
    expect(await state<string>(page, 's => JSON.stringify(s.doc)')).toBe(before);
    await seekPreview(page, 1.4);
    expect(await stageVar('--th-accent')).toBe('#f2e36b');
  });

  test('bố cục: làm mờ + tối nền, chia đôi, nền toàn màn hình, phóng to — vẽ trên khung xem trước', async ({ page }) => {
    await page.goto('/?norestore');
    await loadFixture(page);
    await shortProject(page, 12);
    const sharp = async () =>
      page.evaluate(() => {
        const c = document.querySelector<HTMLCanvasElement>('[data-testid=preview-canvas]')!;
        const x = c.getContext('2d')!;
        const d = x.getImageData(0, 0, c.width, c.height).data;
        let edge = 0;
        let lum = 0;
        let n = 0;
        for (let y = 0; y < c.height - 1; y += 2)
          for (let i = 0; i < c.width - 1; i += 2) {
            const k = (y * c.width + i) * 4;
            const l = d[k] + d[k + 1] + d[k + 2];
            edge += Math.abs(l - (d[k + 4] + d[k + 5] + d[k + 6])) + Math.abs(l - (d[k + c.width * 4] + d[k + c.width * 4 + 1] + d[k + c.width * 4 + 2]));
            lum += l;
            n++;
          }
        return { edge: edge / n, lum: lum / n / 3 };
      });
    const at = async (t: number) => {
      await page.evaluate((x) => (window as any).__pcgx.engine.seek(x), t);
      await page.waitForTimeout(400);
      return sharp();
    };
    const plain = await at(2);
    const add = async (tpl: string, start: number, preset?: string) => {
      await page.evaluate(([a, b, c]) => (window as any).__pcgx.graphics.addGraphicAt(a, c ?? undefined, b), [tpl, start, preset ?? null] as const);
    };
    await add('lam-mo-nen', 1.5);
    const blurred = await at(2);
    expect(blurred.edge).toBeLessThan(plain.edge * 0.75);
    expect(blurred.lum).toBeLessThan(plain.lum * 0.85);
    const frames = await page.evaluate(() => (window as any).__pcgx.engine.layoutStats().frames);
    expect(frames).toBeGreaterThan(0);
    await page.screenshot({ path: 'test-results/v24c-layout-blur.png' });
    // without the graphic: the same picture as before
    await page.locator('body').click({ position: { x: 5, y: 5 } });
    await undo(page);
    const back = await at(2);
    expect(Math.abs(back.edge - plain.edge)).toBeLessThan(plain.edge * 0.05);
    expect(Math.abs(back.lum - plain.lum)).toBeLessThan(2);
    await add('lam-mo-nen', 1.5);

    await add('chia-doi', 6);
    await at(8);
    await page.screenshot({ path: 'test-results/v24c-layout-split.png' });
    // split: the corners show the gradient background (kit colours), not the video
    const corner = await page.evaluate(() => {
      const c = document.querySelector<HTMLCanvasElement>('[data-testid=preview-canvas]')!;
      return Array.from(c.getContext('2d')!.getImageData(2, 2, 1, 1).data);
    });
    expect(corner[0]).toBeLessThan(60);

    await add('nen-toan-man-hinh', 9.5, 'luoi');
    await at(11);
    await page.screenshot({ path: 'test-results/v24c-layout-full.png' });
  });

  test('thanh trên, cột Thuộc tính và thư viện ở màn hình Windows 125–150 %: không cắt chữ', async ({ page }) => {
    await page.goto('/?norestore');
    await loadFixture(page);
    await shortProject(page, 8);
    await page.getByTestId('tab-graphic').click();
    await page.evaluate(() => (window as any).__pcgx.engine.seek(1));
    // templates with many / long fields: list, rich text, selects, theme colours
    for (const tpl of ['chu-hop-vang', 'bieu-do-cot', 'o-chat', 'chia-doi', 'the-tinh-nang']) await page.getByTestId(`tpl-${tpl}`).click();
    await expect(page.getByTestId('graphic-editor')).toBeVisible();
    const ids = (await graphics(page)).map((c) => c.id);
    // 1366×768 at 100 / 125 %, 1920×1080 at 125 / 150 %
    const sizes: Array<[number, number, string]> = [
      [1366, 768, '1366x768-100'],
      [1093, 614, '1366x768-125'],
      [1536, 864, '1920x1080-125'],
      [1280, 720, '1920x1080-150'],
    ];
    const problems: string[] = [];
    for (const [w, h, name] of sizes) {
      await page.setViewportSize({ width: w, height: h });
      // the top bar hides some labels on narrow windows; the buttons keep their names (install test on Windows)
      // 2.4 E (việc 0): "AI học phong cách" moved into the tabs AI short video / AI edit Video
      for (const label of ['Cài đặt', 'Dự án mới', 'Xuất video']) await expect(page.getByRole('button', { name: label, exact: true })).toBeVisible();
      for (const id of ids) {
        await page.evaluate((x) => (window as any).__pcgx.editor.setState({ selection: { kind: 'graphic', ids: [x] } }), id);
        await page.waitForTimeout(150);
        for (const sel of ['.topbar', '.panel.right', '[data-testid=graphics-library]']) for (const p of await clippedIn(page, sel)) problems.push(`${name} ${id} ${p}`);
      }
      await page.screenshot({ path: `test-results/v24c-panels-${name}.png` });
    }
    console.log('Chữ bị cắt / tràn cột:', problems.length ? problems : 'không');
    expect(problems).toEqual([]);
  });
});
