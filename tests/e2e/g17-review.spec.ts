// 2.4.x "AI edit Video" có duyệt (provider giả + mức âm thanh thật của
// speech_review.mp4): Bước 1 không đổi timeline → Kịch bản duyệt (ừm đề xuất
// cắt, "à" sát chữ, tiếng nói không có chữ) → sửa + Rà từ đệm → Bước 2 cắt
// (video lẫn phụ đề không còn "à" / "ừm", SRT sau cắt lệch ≤ 0,1 s) → hai
// loại SRT → nhập SRT giờ gốc → một Hoàn tác về đúng trước Bước 2. Thêm: Rà
// từ đệm sau khi "Cắt luôn".
import { expect, test, type Page } from '@playwright/test';
import { resolve } from 'node:path';
import { mkdirSync, writeFileSync } from 'node:fs';
import { loadFixture, mockSavePicker, state } from './helpers';

const VIDEO = resolve('tests/fixtures/speech_review.mp4');
const URL_REVIEW = '/?norestore&mockAI=1&mockEnergy=1&mockSpeech=review';
const SHOTS = 'test-results/g17';
const DOCS = 'docs/screenshots';

/** A screenshot for the docs (no toasts over the UI). */
async function docShot(page: Page, name: string): Promise<void> {
  await page.evaluate(() => (window as any).__pcgx.editor.setState({ toasts: [] }));
  await page.waitForTimeout(250);
  await page.screenshot({ path: `${DOCS}/${name}` });
}
// the "ừm" the mock transcript left out (see src/ai/mock.ts REVIEW_SPEC, scripts/gen-fixtures.sh)
const VOICE = { start: 15.95, end: 16.22 };

interface ClipLite {
  start: number;
  sourceStart: number;
  sourceEnd: number;
  speed?: number;
}
interface Word {
  text: string;
  start: number;
  end: number;
}

const mainClips = (page: Page) =>
  state<ClipLite[]>(page, "s => s.doc.tracks.find(t => t.kind === 'video').clips.map(c => ({ start: c.start, sourceStart: c.sourceStart, sourceEnd: c.sourceEnd, speed: c.speed }))");
const cues = (page: Page) => state<Word[]>(page, "s => (s.doc.tracks.find(t => t.kind === 'subtitle')?.clips ?? []).map(c => ({ text: c.text, start: c.start, end: c.end }))");
const words = (page: Page) => state<Word[]>(page, 's => s.transcript.words');

/** Seconds of [a, b) (source) still on the timeline. */
function shown(clips: ClipLite[], a: number, b: number): number {
  return clips.reduce((n, c) => n + Math.max(0, Math.min(c.sourceEnd, b) - Math.max(c.sourceStart, a)), 0);
}

/** Timeline time of a source time (null: cut). */
function toTimeline(clips: ClipLite[], t: number): number | null {
  for (const c of clips) if (t >= c.sourceStart - 1e-3 && t < c.sourceEnd) return c.start + (t - c.sourceStart) / (c.speed || 1);
  return null;
}

function parseSrt(text: string): Word[] {
  const tt = (s: string) => {
    const m = /(\d+):(\d+):(\d+),(\d+)/.exec(s)!;
    return +m[1] * 3600 + +m[2] * 60 + +m[3] + +m[4] / 1000;
  };
  return text
    .trim()
    .split(/\n\n/)
    .map((b) => {
      const l = b.split('\n');
      const [a, z] = l[1].split(' --> ');
      return { start: tt(a), end: tt(z), text: l.slice(2).join('\n') };
    });
}

async function savedFile(page: Page): Promise<{ name: string; text: string }> {
  return page.evaluate(async () => {
    const h = (window as any).__lastSaveHandle as FileSystemFileHandle;
    return { name: h.name, text: await (await h.getFile()).text() };
  });
}

async function reviewText(page: Page): Promise<string> {
  return page.getByTestId('review-text').inputValue();
}

test.describe('2.4.x AI edit Video có duyệt', () => {
  test.setTimeout(6 * 60 * 1000);
  test.beforeEach(async ({ page }) => {
    await mockSavePicker(page);
    mkdirSync(SHOTS, { recursive: true });
  });

  test('Bước 1 → sửa kịch bản duyệt → Rà từ đệm → Bước 2 → 2 loại SRT → nhập SRT giờ gốc → Hoàn tác', async ({ page }) => {
    await page.goto(URL_REVIEW);
    await loadFixture(page, VIDEO, { aspect: null });
    await page.getByTestId('tab-edit').click();
    // default: with a review, in two steps; step 2 waits for step 1
    await expect(page.getByTestId('cleanup-mode-review')).toBeChecked();
    await expect(page.getByTestId('cleanup-run')).toHaveCount(0);
    await expect(page.getByTestId('review-step2')).toBeDisabled();
    const before = await mainClips(page);
    const docBefore = await state<string>(page, 's => JSON.stringify(s.doc.tracks)');
    const pastBefore = await state<number>(page, 's => s.history.past.length');

    // ---- Bước 1: nothing on the timeline changes
    await page.getByTestId('review-step1').click();
    await expect(page.getByTestId('review-step1-dialog')).toContainText('Timeline chưa bị cắt');
    await page.getByTestId('choice-ok').click();
    if (await page.getByTestId('consent-dialog').isVisible().catch(() => false)) await page.getByTestId('consent-accept').click();
    await expect(page.getByTestId('review-dialog')).toBeVisible({ timeout: 60_000 });
    expect(await state<string>(page, 's => JSON.stringify(s.doc.tracks)')).toBe(docBefore);
    expect(await state<number>(page, 's => s.history.past.length')).toBe(pastBefore);
    let text = await reviewText(page);
    // the review keeps the form of the user's sample: header, [ĐOẠN … | Nguồn: …], blocks [CẮT BỎ …]
    expect(text).toMatch(/^KỊCH BẢN DUYỆT: speech_review\.mp4/);
    expect(text).toMatch(/\[ĐOẠN 1 – Mở đầu \| Nguồn: 00:00\.00 - /);
    expect(text).toContain('[CẮT BỎ – Nói lại (giữ lần sau) | Nguồn:');
    // a filler the transcript has: proposed for cutting inside the sentence
    expect(text).toMatch(/\[-[^\]]*ừm[^\]]*-\]/);
    // an "à" right against the words stays (it may be a real word) and the "ừm" without a word is found by the sound
    expect(text).toContain('là à giữ ấm');
    expect(text).toMatch(/ơn \{ừm\? 0,[23]s\} các/);
    await docShot(page, '31-kich-ban-duyet.png');

    // ---- the user edits: a spelling fix (subtitles only), then the filler scan marks à and ừm?
    text = text.replace('Xin chào các bạn.', 'Xin chào, các bạn.');
    await page.getByTestId('review-text').fill(text);
    await page.getByTestId('review-scan').click();
    await expect(page.getByTestId('scan-dialog')).toBeVisible();
    await expect(page.locator('[data-testid=scan-row][data-kind=voice]')).toHaveCount(1);
    const aRow = page.locator('[data-testid=scan-row][data-text="à"]');
    const vRow = page.locator('[data-testid=scan-row][data-kind=voice]');
    await expect(aRow.getByTestId('scan-check')).not.toBeChecked();
    await expect(vRow.getByTestId('scan-check')).toBeChecked();
    await expect(aRow).toContainText('có thể là từ đệm');
    await aRow.getByTestId('scan-check').check();
    await docShot(page, '32-ra-tu-dem-truoc-cat.png');
    await page.getByTestId('scan-apply').click();
    await expect(page.getByTestId('scan-dialog')).toHaveCount(0);
    text = await reviewText(page);
    expect(text).toContain('là [-à-] giữ');
    expect(text).toMatch(/\[-\{ừm\? 0,[23]s\}-\]/);
    expect(text).toContain('Xin chào, các bạn.');
    // still nothing cut
    expect(await state<string>(page, 's => JSON.stringify(s.doc.tracks)')).toBe(docBefore);

    // the review is kept with the project (saved file, autosave)
    expect(await state<string>(page, 's => s.review.text')).toBe(text);

    // ---- download the review as .txt (the sample's form: UTF-8, LF)
    await page.getByTestId('review-download').click();
    await expect(page.getByTestId('toast-success').filter({ hasText: 'Đã lưu Kịch bản duyệt' })).toBeVisible();
    const txt = await savedFile(page);
    expect(txt.name).toMatch(/_kich-ban-duyet\.txt$/);
    expect(txt.text).toBe(text);

    // ---- Bước 2
    await page.getByTestId('review-apply').click();
    await expect(page.getByTestId('review-apply-dialog')).toContainText('Một lần Hoàn tác (Ctrl+Z) đưa video về đúng trước Bước 2');
    await expect(page.getByTestId('review-apply-dialog')).toContainText('Sửa chữ 1 từ');
    await expect(page.getByTestId('review-apply-dialog')).toContainText('Cắt 1 chỗ có tiếng nhưng không có chữ');
    await page.getByTestId('choice-yes').click();
    await expect(page.getByTestId('review-dialog')).toHaveCount(0);
    await expect(page.getByTestId('toast-success').filter({ hasText: 'Bước 2 xong' })).toBeVisible();
    const after = await mainClips(page);
    expect(after.length).toBeGreaterThan(1);
    // the words cut in the review are gone from the video…
    const ws = await words(page);
    const aWord = ws.find((w) => w.text === 'à')!;
    expect(shown(after, aWord.start + 0.03, aWord.end - 0.03)).toBeLessThan(0.02);
    expect(shown(after, VOICE.start, VOICE.end)).toBeLessThan(0.03);
    const umWord = ws.find((w) => w.text === 'ừm')!;
    expect(shown(after, umWord.start + 0.03, umWord.end - 0.03)).toBeLessThan(0.02);
    // …and from the subtitles; the spelling fix is in the subtitles and the transcript
    const subs = await cues(page);
    const subWords = subs.flatMap((c) => c.text.split(/\s+/));
    expect(subWords).not.toContain('à');
    expect(subWords).not.toContain('ừm');
    expect(subs.map((c) => c.text).join(' ')).toContain('chào,');
    expect(ws.map((w) => w.text)).toContain('chào,');
    // the kept words still play: every kept word of the review is on the timeline
    for (const w of ws.filter((x) => ['Xin', 'giữ', 'Cảm', 'xem.'].includes(x.text))) expect(shown(after, w.start + 0.05, w.end - 0.05)).toBeGreaterThan(0.1);
    await docShot(page, '33-ai-edit-hai-buoc-sau-cat.png');

    // ---- SRT sau cắt (giờ video đã dựng): each line starts where its first word is said (≤ 0,1 s)
    await page.getByTestId('prop-tab-subtitle').click();
    await page.getByTestId('export-srt').click();
    await expect(page.getByTestId('srt-export-dialog')).toContainText('SRT bản duyệt (giờ video gốc)');
    await docShot(page, '34-xuat-hai-loai-srt.png');
    await page.getByTestId('choice-final').click();
    await expect(page.getByTestId('toast-success').filter({ hasText: 'Đã xuất SRT sau cắt' })).toBeVisible();
    const fin = await savedFile(page);
    expect(fin.name).toMatch(/^speech_review_SRT-sau-cat_gio-video-da-dung\.srt$/);
    expect(fin.text).not.toContain('\r');
    const finCues = parseSrt(fin.text);
    expect(finCues.length).toBe(subs.length);
    const kept = ws.filter((w) => toTimeline(after, (w.start + w.end) / 2) !== null);
    let devFin = 0;
    for (const q of finCues) {
      const first = q.text.split(/\s+/)[0];
      const w = kept.find((x) => x.text === first && Math.abs(toTimeline(after, x.start + 0.001)! - q.start) <= 0.1);
      expect(w, `dòng "${q.text}" bắt đầu ${q.start}`).toBeTruthy();
      devFin = Math.max(devFin, Math.abs(toTimeline(after, w!.start + 0.001)! - q.start));
    }
    expect(finCues.flatMap((q) => q.text.split(/\s+/))).not.toContain('à');

    // ---- SRT bản duyệt (giờ video gốc): the same lines on the original video's clock
    await page.getByTestId('export-srt').click();
    await page.getByTestId('choice-review').click();
    await expect(page.getByTestId('toast-success').filter({ hasText: 'Đã xuất SRT bản duyệt' })).toBeVisible();
    const rev = await savedFile(page);
    expect(rev.name).toMatch(/^speech_review_SRT-ban-duyet_gio-video-goc\.srt$/);
    const revCues = parseSrt(rev.text);
    let devRev = 0;
    for (const q of revCues) {
      const first = q.text.split(/\s+/)[0];
      const w = kept.find((x) => x.text === first && Math.abs(x.start - q.start) <= 0.1);
      expect(w, `dòng "${q.text}" (giờ gốc ${q.start})`).toBeTruthy();
      devRev = Math.max(devRev, Math.abs(w!.start - q.start));
    }
    console.log('srt deviation', JSON.stringify({ final: +devFin.toFixed(3), review: +devRev.toFixed(3), lines: finCues.length }));
    mkdirSync('test-results', { recursive: true });
    writeFileSync(`${SHOTS}/${rev.name}`, rev.text);
    writeFileSync(`${SHOTS}/${fin.name}`, fin.text);

    // ---- import the original-time SRT on the cut timeline: asked which clock, lines move to the edit
    await page.setInputFiles('[data-testid=srt-input]', { name: rev.name, mimeType: 'text/plain', buffer: Buffer.from(rev.text) });
    await expect(page.getByTestId('srt-import-dialog')).toContainText('Giờ video gốc (chưa cắt)');
    await page.getByTestId('choice-source').click();
    await expect(page.getByTestId('toast-success').filter({ hasText: 'đổi từ giờ video gốc sang giờ video đã dựng' })).toBeVisible();
    const imported = await cues(page);
    expect(imported.length).toBe(finCues.length);
    imported.forEach((c, i) => expect(Math.abs(c.start - finCues[i].start)).toBeLessThanOrEqual(0.1));
    await page.keyboard.press('Control+z'); // the import

    // ---- one undo: back to exactly before step 2
    await page.locator('body').click({ position: { x: 5, y: 5 } });
    await page.keyboard.press('Control+z');
    expect(await state<string>(page, 's => JSON.stringify(s.doc.tracks)')).toBe(docBefore);
    expect(await mainClips(page)).toEqual(before);

    // the review stays: step 2 again cuts the same way
    await page.getByTestId('tab-edit').click();
    await expect(page.getByTestId('review-draft')).toContainText('đã cắt');
    await page.getByTestId('review-step2').click();
    expect(await reviewText(page)).toBe(text);
    await page.getByTestId('review-apply').click();
    await page.getByTestId('choice-yes').click();
    await expect(page.getByTestId('review-dialog')).toHaveCount(0);
    expect(await mainClips(page)).toEqual(after);
    // step 2 right after step 2 replaces it: one undo still goes back to before the cut
    await page.getByTestId('review-step2').click();
    await page.getByTestId('review-apply').click();
    await page.getByTestId('choice-yes').click();
    await expect(page.getByTestId('review-dialog')).toHaveCount(0);
    await page.locator('body').click({ position: { x: 5, y: 5 } });
    await page.keyboard.press('Control+z');
    expect(await mainClips(page)).toEqual(before);
  });

  test('Bước 1 không phá bản đã sửa khi đóng / mở lại; mở lại .txt đã tải; bỏ [- -] để giữ chỗ AI đề xuất cắt', async ({ page }) => {
    await page.goto(URL_REVIEW);
    await loadFixture(page, VIDEO, { aspect: null });
    await page.getByTestId('tab-edit').click();
    await page.getByTestId('review-step1').click();
    await page.getByTestId('choice-ok').click();
    if (await page.getByTestId('consent-dialog').isVisible().catch(() => false)) await page.getByTestId('consent-accept').click();
    await expect(page.getByTestId('review-dialog')).toBeVisible({ timeout: 60_000 });
    const original = await reviewText(page);
    // keep the proposed "ừm" cut: take the [- -] marks off
    const m = /\[-([^\]]*ừm[^\]]*)-\]/.exec(original)!;
    const edited = original.replace(m[0], m[1]);
    await page.getByTestId('review-text').fill(edited);
    await page.getByTestId('review-close').click();
    await expect(page.getByTestId('review-draft')).toContainText('đang sửa');
    await page.getByTestId('review-step2').click();
    expect(await reviewText(page)).toBe(edited);
    // restore the AI proposal, then open the edited .txt again
    await page.getByTestId('review-restore').click();
    await page.getByTestId('choice-restore').click();
    expect(await reviewText(page)).toBe(original);
    await page.setInputFiles('[data-testid=review-file-input]', { name: 'speech_review_kich-ban-duyet.txt', mimeType: 'text/plain', buffer: Buffer.from('﻿' + edited.replace(/\n/g, '\r\n')) });
    await expect.poll(() => reviewText(page)).toBe(edited);
    // a file that is not a review is refused
    await page.setInputFiles('[data-testid=review-file-input]', { name: 'khac.txt', mimeType: 'text/plain', buffer: Buffer.from('xin chào') });
    await expect(page.getByTestId('toast-error').filter({ hasText: 'không phải Kịch bản duyệt' })).toBeVisible();
    expect(await reviewText(page)).toBe(edited);
    await page.getByTestId('review-apply').click();
    await expect(page.getByTestId('review-apply-dialog')).toContainText('Giữ lại 1 chỗ AI đề xuất cắt');
    await page.getByTestId('choice-yes').click();
    await expect(page.getByTestId('review-dialog')).toHaveCount(0);
    const ws = await words(page);
    const um = ws.find((w) => w.text === 'ừm')!;
    expect(shown(await mainClips(page), um.start + 0.03, um.end - 0.03)).toBeGreaterThan(0.15);
  });

  test('Cắt luôn, không duyệt rồi Rà từ đệm còn sót: tiếng nói không có chữ cắt thẳng trên timeline (một Hoàn tác)', async ({ page }) => {
    await page.goto(URL_REVIEW);
    await loadFixture(page, VIDEO, { aspect: null });
    await page.getByTestId('tab-edit').click();
    await page.getByTestId('cleanup-mode-direct').check();
    await page.getByTestId('cleanup-run').click();
    await page.getByTestId('choice-ok').click();
    if (await page.getByTestId('consent-dialog').isVisible().catch(() => false)) await page.getByTestId('consent-accept').click();
    await expect(page.getByTestId('cleanup-log')).toBeVisible({ timeout: 60_000 });
    const cut = await mainClips(page);
    // the "ừm" without a word is still there after the one-step cut
    expect(shown(cut, VOICE.start, VOICE.end)).toBeGreaterThan(0.2);
    await page.getByTestId('scan-timeline').click();
    await expect(page.getByTestId('scan-dialog')).toContainText('(sau khi cắt)');
    const vRow = page.locator('[data-testid=scan-row][data-kind=voice]');
    await expect(vRow).toHaveCount(1);
    // the length looked for can be changed: longer than the sound → not found any more
    await page.getByTestId('scan-mindur').fill('0,5'.replace(',', '.'));
    await page.getByTestId('scan-again').click();
    await expect(page.locator('[data-testid=scan-row][data-kind=voice]')).toHaveCount(0);
    await page.getByTestId('scan-mindur').fill('0.15');
    await page.getByTestId('scan-again').click();
    await expect(page.locator('[data-testid=scan-row][data-kind=voice]')).toHaveCount(1);
    // only the speech without words
    const n = await page.getByTestId('scan-row').count();
    for (let i = 0; i < n; i++) {
      const row = page.getByTestId('scan-row').nth(i);
      if ((await row.getAttribute('data-kind')) !== 'voice') await row.getByTestId('scan-check').uncheck();
    }
    await docShot(page, '35-ra-tu-dem-sau-cat.png');
    await page.getByTestId('scan-apply').click();
    await expect(page.getByTestId('toast-success').filter({ hasText: 'còn sót' })).toBeVisible();
    const after = await mainClips(page);
    expect(shown(after, VOICE.start, VOICE.end)).toBeLessThan(0.03);
    // the words around it stay
    const ws = await words(page);
    for (const t of ['ơn', 'các']) {
      const w = ws.filter((x) => x.text === t).pop()!;
      expect(shown(after, w.start + 0.05, w.end - 0.05)).toBeGreaterThan(0.1);
    }
    await page.locator('body').click({ position: { x: 5, y: 5 } });
    await page.keyboard.press('Control+z');
    expect(await mainClips(page)).toEqual(cut);
  });
});
