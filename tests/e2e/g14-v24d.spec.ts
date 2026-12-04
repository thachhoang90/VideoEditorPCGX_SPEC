// 2.4 (giai đoạn D): âm thanh — hạ nhạc khi có giọng (ducking), tiếng hiệu ứng
// tạo bằng thuật toán, tiếng của người dùng, hòa âm ở điểm cắt.
// "Giọng" = tiếng bíp 880 Hz của video mẫu (1,5 s có, 1,5 s không), "nhạc" =
// tests/fixtures/music.mp3 (330 + 495 Hz). Đo trên file xuất bằng ffmpeg.
import { expect, test, type Page } from '@playwright/test';
import { resolve } from 'node:path';
import { writeFileSync, mkdirSync } from 'node:fs';
import { loadFixture, mockSavePicker, pullSavedFile, state } from './helpers';
import { correlation, decodeMono, rmsDb, toneDb } from './audioMeasure';

const MUSIC = resolve('tests/fixtures/music.mp3');

async function exportNow(page: Page, name: string): Promise<string> {
  await page.evaluate(() => (window as any).__pcgx.actions.resetLastExport());
  await page.getByTestId('open-export').click();
  await page.getByTestId('res-720').click();
  await page.getByTestId('start-export').click();
  await page.waitForFunction(() => (window as any).__pcgx.actions.lastExport !== null, null, { timeout: 180_000 });
  return pullSavedFile(page, name);
}

/** Keep the first `len` seconds of the sample video on the timeline. */
async function shortTimeline(page: Page, len: number) {
  await page.evaluate((l) => {
    const ed = (window as any).__pcgx.editor;
    ed.getState().commit('test', (d: any) => ({ ...d, tracks: d.tracks.map((t: any) => (t.kind === 'video' ? { ...t, clips: [{ ...t.clips[0], sourceStart: 0, sourceEnd: l, start: 0 }] } : t)) }));
  }, len);
}

async function addMusic(page: Page) {
  await page.getByTestId('tab-audio').click();
  await page.setInputFiles('[data-testid=audio-input]', MUSIC);
  await expect(page.getByTestId('library-audio').getByTestId('asset')).toHaveCount(1);
  await page.evaluate(() => (window as any).__pcgx.engine.seek(0));
  await page.getByTestId('library-audio').getByTestId('asset-add').click();
  await expect(page.getByTestId('music-item')).toHaveCount(1);
}

const duckReady = (page: Page) => page.waitForFunction(() => {
  const d = (window as any).__pcgx.audio.currentDuck();
  return !!d && d.pending.length === 0;
}, null, { timeout: 60_000 });

test.describe('2.4 D — âm thanh', () => {
  test.setTimeout(5 * 60 * 1000);
  test.beforeEach(async ({ page }) => {
    await mockSavePicker(page);
  });

  test('hạ nhạc khi có giọng: mặc định bật, chỉnh mức, đường trên timeline, xem trước = file xuất', async ({ page }) => {
    await page.goto('/?norestore');
    await loadFixture(page);
    await shortTimeline(page, 9);
    await addMusic(page);
    // added music is ducked by default; the voice level is measured in the background
    await page.getByTestId('music-item').click();
    await expect(page.getByTestId('duck-toggle')).toBeChecked();
    await duckReady(page);
    const line = page.getByTestId('duck-line');
    await expect(line).toHaveCount(1);
    expect(Number(await line.getAttribute('data-low'))).toBeCloseTo(-12, 0);

    // depth slider: one undo step
    const before = await state<number>(page, 's => s.history.past.length');
    await page.getByTestId('duck-depthDb').fill('-20');
    await page.getByTestId('duck-depthDb').blur();
    expect(await state<number>(page, 's => s.doc.audio.duck.depthDb')).toBe(-20);
    await expect.poll(async () => Number(await line.getAttribute('data-low'))).toBeCloseTo(-20, 0);
    expect(await state<number>(page, 's => s.history.past.length')).toBe(before + 1);
    await page.keyboard.press('Control+z');
    expect(await state<number | undefined>(page, 's => s.doc.audio?.duck?.depthDb')).toBeUndefined();
    await page.screenshot({ path: 'test-results/v24d-duck.png' });

    // preview: gains applied while playing (the ducking part)
    await page.evaluate(() => (window as any).__pcgx.engine.traceGains(true));
    await page.evaluate(() => (window as any).__pcgx.engine.play());
    await page.waitForFunction(() => (window as any).__pcgx.playback.getState().time > 7.5, null, { timeout: 30_000 });
    const trace: Array<{ t: number; duck: number }> = await page.evaluate(() => (window as any).__pcgx.engine.traceGains(false));
    await page.evaluate(() => (window as any).__pcgx.engine.pause());
    expect(trace.length).toBeGreaterThan(100);
    const pv = (t0: number, t1: number) => {
      const xs = trace.filter((p) => p.t >= t0 && p.t < t1).map((p) => 20 * Math.log10(p.duck));
      return xs.reduce((a, b) => a + b, 0) / xs.length;
    };
    expect(pv(0.3, 1.2)).toBeCloseTo(-12, 1);
    expect(pv(2.45, 2.8)).toBeCloseTo(0, 1);

    // export: music (330 Hz) 12 dB lower while the beep plays than in the pauses
    const out = await exportNow(page, 'v24d_duck.mp4');
    const x = decodeMono(out);
    const voiced = [[0.3, 1.2], [3.3, 4.2], [6.3, 7.2]].map(([a, b]) => toneDb(x, 48000, 330, a, b));
    const quiet = [[2.45, 2.8], [5.45, 5.8]].map(([a, b]) => toneDb(x, 48000, 330, a, b));
    const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
    const diff = mean(voiced) - mean(quiet);
    console.log('duck export', { voiced, quiet, diff });
    expect(Math.abs(diff - -12)).toBeLessThanOrEqual(1.5);
    // preview = export: the level the preview applied, measured on the file, window by window
    const ref = mean(quiet);
    const rows: Array<{ t: number; preview: number; file: number }> = [];
    for (let t = 0.25; t < 7.6; t += 0.25) {
      const pts = trace.filter((p) => Math.abs(p.t - t) < 0.06);
      if (pts.length < 2) continue;
      const g = pts.map((p) => 20 * Math.log10(p.duck));
      if (Math.max(...g) - Math.min(...g) > 0.5) continue; // inside a ramp: skip
      rows.push({ t, preview: mean(g), file: toneDb(x, 48000, 330, t - 0.05, t + 0.05) - ref });
    }
    console.log('duck preview vs file', JSON.stringify(rows));
    expect(rows.length).toBeGreaterThan(15);
    for (const r of rows) expect(Math.abs(r.preview - r.file)).toBeLessThanOrEqual(1.5);

    // ducking off for the clip → no level change
    await page.getByTestId('music-item').click();
    await page.getByTestId('duck-toggle').uncheck();
    expect(await state<boolean>(page, "s => !!s.doc.tracks.find(t => t.kind === 'music').clips[0].duck")).toBe(false);
    await expect(page.getByTestId('duck-line')).toHaveCount(0);
    expect(await page.evaluate(() => (window as any).__pcgx.audio.currentDuck())).toBeNull();
  });

  test('tiếng hiệu ứng: thư viện nghe/kéo thả, tự gắn khi thêm đồ họa (một bước hoàn tác), đi theo đồ họa, gắn cho mọi đồ họa', async ({ page }) => {
    await page.goto('/?norestore');
    await loadFixture(page);
    await page.getByTestId('tab-audio').click();
    const lib = page.getByTestId('sfx-library');
    await expect(lib).toBeVisible();
    await expect(lib.locator('[data-testid^=sfx-row-]')).toHaveCount(10);
    // listen: the button turns into "Dừng" while the sound plays, then back
    await page.getByTestId('sfx-play-ding').click();
    await expect(page.getByTestId('sfx-play-ding')).toHaveAttribute('title', 'Dừng');
    await expect(page.getByTestId('sfx-play-ding')).toHaveAttribute('title', 'Nghe thử', { timeout: 5000 });
    // variant arrows
    await page.getByTestId('sfx-next-pop').click();
    await expect(page.getByTestId('sfx-seed-pop')).toHaveText('2');

    // drag a whoosh onto the timeline (any lane → the "Tiếng hiệu ứng" lane)
    const laneBox = (await page.getByTestId('sfx-lane').boundingBox())!;
    const bg = page.getByTestId('lanes-bg');
    const bgBox = (await bg.boundingBox())!;
    await page.getByTestId('sfx-whoosh').dragTo(bg, { targetPosition: { x: 200, y: laneBox.y - bgBox.y + laneBox.height / 2 } });
    await expect(page.getByTestId('sfx-item')).toHaveCount(1);
    const first = await state<any>(page, "s => s.doc.tracks.find(t => t.kind === 'sfx').clips[0]");
    expect(first.sound.gen).toBe('whoosh');
    expect(first.start).toBeGreaterThan(0);
    // click = add at the playhead; the pop of variant 2
    await page.evaluate(() => (window as any).__pcgx.engine.seek(3));
    await page.getByTestId('sfx-pop').click();
    await expect(page.getByTestId('sfx-item')).toHaveCount(2);
    const pop = await state<any>(page, "s => s.doc.tracks.find(t => t.kind === 'sfx').clips.find(c => c.sound.gen === 'pop')");
    expect(pop.start).toBeCloseTo(3, 2);
    expect(pop.sound.seed).toBe(2);
    // properties: variant, volume, one undo step each
    await page.locator(`[data-testid=sfx-item][data-id="${pop.id}"]`).click();
    await expect(page.getByTestId('sfx-editor')).toBeVisible();
    await page.getByTestId('sfx-variant-next').click();
    expect(await state<number>(page, "s => s.doc.tracks.find(t => t.kind === 'sfx').clips.find(c => c.sound.gen === 'pop').sound.seed")).toBe(3);
    await page.keyboard.press('Control+z');
    expect(await state<number>(page, "s => s.doc.tracks.find(t => t.kind === 'sfx').clips.find(c => c.sound.gen === 'pop').sound.seed")).toBe(2);

    // automatic sounds: off by default
    await expect(page.getByTestId('auto-sfx')).not.toBeChecked();
    await page.getByTestId('tab-graphic').click();
    await page.evaluate(() => (window as any).__pcgx.engine.seek(6));
    await page.getByTestId('tpl-chu').click();
    await expect(page.getByTestId('graphic-item')).toHaveCount(1);
    await expect(page.getByTestId('sfx-item')).toHaveCount(2);
    // switch on → adding a graphic adds its sound in the same undo step
    await page.getByTestId('tab-audio').click();
    await page.getByTestId('auto-sfx').check();
    expect(await state<boolean>(page, 's => !!s.doc.audio.autoSfx')).toBe(true);
    await page.getByTestId('tab-graphic').click();
    await page.evaluate(() => (window as any).__pcgx.engine.seek(10));
    const before = await state<number>(page, 's => s.history.past.length');
    await page.getByTestId('tpl-tieu-de-lon').click();
    await expect(page.getByTestId('graphic-item')).toHaveCount(2);
    await expect(page.getByTestId('sfx-item')).toHaveCount(4); // whoosh in + swoosh out
    expect(await state<number>(page, 's => s.history.past.length')).toBe(before + 1);
    const g = await state<any>(page, "s => s.doc.tracks.find(t => t.kind === 'graphic').clips.find(c => c.templateId === 'tieu-de-lon')");
    const attached = await state<any[]>(page, `s => s.doc.tracks.find(t => t.kind === 'sfx').clips.filter(c => c.graphicId === '${g.id}')`);
    expect(attached.map((c) => c.at).sort()).toEqual(['in', 'out']);
    await page.screenshot({ path: 'test-results/v24d-sfx.png' });
    await page.keyboard.press('Control+z');
    await expect(page.getByTestId('graphic-item')).toHaveCount(1);
    await expect(page.getByTestId('sfx-item')).toHaveCount(2);
    await page.keyboard.press('Control+y');
    await expect(page.getByTestId('sfx-item')).toHaveCount(4);

    // the sounds follow their graphic (moved), and go with it (deleted)
    const inStart = attached.find((c) => c.at === 'in').start;
    await page.evaluate((id) => {
      const ed = (window as any).__pcgx.editor.getState();
      ed.commit('test', (d: any) => ({ ...d, tracks: d.tracks.map((t: any) => (t.kind === 'graphic' ? { ...t, clips: t.clips.map((c: any) => (c.id === id ? { ...c, start: c.start + 2 } : c)) } : t)) }));
    }, g.id);
    const moved = await state<number>(page, `s => s.doc.tracks.find(t => t.kind === 'sfx').clips.find(c => c.graphicId === '${g.id}' && c.at === 'in').start`);
    expect(moved).toBeCloseTo(inStart + 2, 6);
    await page.locator(`[data-testid=graphic-item][data-id="${g.id}"]`).click();
    await page.keyboard.press('Delete');
    await expect(page.getByTestId('sfx-item')).toHaveCount(2);

    // "Gắn tiếng cho mọi đồ họa": the first graphic (added with the switch off) gets its whoosh; one undo step
    await page.getByTestId('tab-audio').click();
    const b2 = await state<number>(page, 's => s.history.past.length');
    await page.getByTestId('attach-all-sfx').click();
    await expect(page.getByTestId('sfx-item')).toHaveCount(3);
    expect(await state<number>(page, 's => s.history.past.length')).toBe(b2 + 1);
    await page.getByTestId('attach-all-sfx').click(); // nothing more to add
    await expect(page.getByTestId('sfx-item')).toHaveCount(3);

    // style kit with a sound set → suggestion; "Bật" turns the switch on
    await page.getByTestId('auto-sfx').uncheck();
    await page.getByTestId('tab-graphic').click();
    await page.getByTestId('kit-do-tin-tuc').click();
    await page.getByTestId('tab-audio').click();
    await expect(page.getByTestId('kit-sfx-suggest')).toContainText('Tin tức mạnh');
    await expect(page.getByTestId('sfx-set')).toContainText('Theo bộ phong cách (Tin tức mạnh)');
    await page.getByTestId('kit-sfx-on').click();
    await expect(page.getByTestId('auto-sfx')).toBeChecked();
    await expect(page.getByTestId('kit-sfx-suggest')).toHaveCount(0);
    await page.screenshot({ path: 'test-results/v24d-sfx-lib.png' });
  });

  test('tiếng hiệu ứng: xem trước = file xuất (dạng sóng và mức), tiếng của người dùng (nhập, báo thiếu)', async ({ page }) => {
    await page.goto('/?norestore');
    await loadFixture(page);
    await shortTimeline(page, 6);
    // only the effects sound: original audio muted
    await page.getByTestId('mute-original').click();
    await page.evaluate(() => {
      const st = (window as any).__pcgx.editor.getState();
      const sfx = (window as any).__pcgx.sfx;
      st.commit('test', (d: any) =>
        sfx.addSfxClips(d, [
          sfx.makeSfxClip(sfx.genSound('whoosh', { seed: 4, len: 0.8 }), 0.5, { volume: 1 }),
          sfx.makeSfxClip(sfx.genSound('ding', { seed: 2 }), 2.0, { volume: 0.6 }),
          sfx.makeSfxClip(sfx.genSound('pop', { seed: 1 }), 3.5, { volume: 1.2, offset: 0.02, duration: 0.1 }),
          sfx.makeSfxClip(sfx.genSound('type', { seed: 3, len: 1.2 }), 4.2, { volume: 0.8 }),
        ]),
      );
    });
    await expect(page.getByTestId('sfx-item')).toHaveCount(4);
    // zoomed in: outline of each sound, properties of the selected one
    await page.evaluate(() => (window as any).__pcgx.editor.setState({ pxPerSec: 150 }));
    await page.getByTestId('sfx-item').nth(1).click();
    await expect(page.getByTestId('sfx-editor')).toBeVisible();
    await expect(page.locator('.free-item.sfx svg.sfx-wave')).toHaveCount(4);
    await page.screenshot({ path: 'test-results/v24d-sfx-zoom.png' });
    // the live preview schedules every sound while playing
    await page.evaluate(() => {
      const e = (window as any).__pcgx.engine;
      e.sfxTrace(true);
      e.seek(0);
      e.play();
    });
    await page.waitForFunction(() => (window as any).__pcgx.playback.getState().time > 5.6, null, { timeout: 30_000 });
    const trace: any[] = await page.evaluate(() => (window as any).__pcgx.engine.sfxTrace(false));
    await page.evaluate(() => (window as any).__pcgx.engine.pause());
    expect(new Set(trace.map((x) => x.id)).size).toBe(4);
    // preview rendered offline with the same buffers and scheduling
    const pv: number[] = await page.evaluate(async () => Array.from(await (window as any).__pcgx.sfxPreview((window as any).__pcgx.editor.getState().doc, 0, 6, 48000)));
    const prev = Float32Array.from(pv);
    const out = await exportNow(page, 'v24d_sfx.mp4');
    const file = decodeMono(out);
    // best lag within ±10 ms (AAC), then correlation and level per sound
    let best = { lag: 0, r: -1 };
    for (let lag = -480; lag <= 480; lag += 8) {
      const a = file.subarray(Math.max(0, lag), Math.max(0, lag) + 5.5 * 48000);
      const b = prev.subarray(Math.max(0, -lag), Math.max(0, -lag) + 5.5 * 48000);
      const r = correlation(a, b);
      if (r > best.r) best = { lag, r };
    }
    for (let lag = best.lag - 8; lag <= best.lag + 8; lag++) {
      const a = file.subarray(Math.max(0, lag), Math.max(0, lag) + 5.5 * 48000);
      const b = prev.subarray(Math.max(0, -lag), Math.max(0, -lag) + 5.5 * 48000);
      const r = correlation(a, b);
      if (r > best.r) best = { lag, r };
    }
    const enc = await page.evaluate(() => (window as any).__pcgx.actions.lastExport.audioEncoder);
    const levels = [[0.5, 1.3], [2.0, 3.0], [3.5, 3.6], [4.2, 5.4]].map(([a, b]) => ({ file: rmsDb(file, 48000, a, b), preview: rmsDb(prev, 48000, a, b) }));
    console.log('sfx preview vs export', { enc, best, levels });
    expect(Math.abs(best.lag)).toBeLessThanOrEqual(96); // ≤ 2 ms
    expect(best.r).toBeGreaterThan(0.97);
    // whoosh, ding, pop: same level ±0,5 dB
    for (const l of levels.slice(0, 3)) expect(Math.abs(l.file - l.preview)).toBeLessThanOrEqual(0.5);
    // typing: the samples sent to the encoder are exact (unit test sfxMix); the wasm AAC
    // encoder (machines without a native one, like this Linux test) blurs the key-click attacks
    expect(Math.abs(levels[3].file - levels[3].preview)).toBeLessThanOrEqual(enc === 'wasm' ? 3 : 0.5);
    // between the sounds: silence in both
    expect(rmsDb(file, 48000, 1.5, 1.9)).toBeLessThan(-60);

    // user sound: a synthetic 0,3 s tone imported into "Tiếng của bạn"
    mkdirSync('test-results', { recursive: true });
    const rate = 22050;
    const n = Math.round(0.3 * rate);
    const wav = Buffer.alloc(44 + n * 2);
    wav.write('RIFF', 0);
    wav.writeUInt32LE(36 + n * 2, 4);
    wav.write('WAVEfmt ', 8);
    wav.writeUInt32LE(16, 16);
    wav.writeUInt16LE(1, 20);
    wav.writeUInt16LE(1, 22);
    wav.writeUInt32LE(rate, 24);
    wav.writeUInt32LE(rate * 2, 28);
    wav.writeUInt16LE(2, 32);
    wav.writeUInt16LE(16, 34);
    wav.write('data', 36);
    wav.writeUInt32LE(n * 2, 40);
    for (let i = 0; i < n; i++) wav.writeInt16LE(Math.round(12000 * Math.sin((2 * Math.PI * 1000 * i) / rate) * Math.min(1, i / 200, (n - i) / 200)), 44 + i * 2);
    writeFileSync('test-results/tieng-chuong.wav', wav);
    await page.getByTestId('tab-audio').click();
    await page.setInputFiles('[data-testid=sound-input]', 'test-results/tieng-chuong.wav');
    await expect(page.getByTestId('my-sound')).toHaveCount(1);
    await expect(page.getByTestId('my-sound')).toContainText('tieng-chuong');
    await page.evaluate(() => (window as any).__pcgx.engine.seek(1.4));
    await page.getByTestId('my-sound-add').click();
    await expect(page.getByTestId('sfx-item')).toHaveCount(5);
    const u = await state<any>(page, "s => s.doc.tracks.find(t => t.kind === 'sfx').clips.find(c => c.sound.user)");
    expect(u.sound.user).toMatch(/^[0-9a-f]{64}$/);
    expect(u.sound.duration).toBeCloseTo(0.3, 2);
    // the project file keeps the hash and the name only
    const json = await page.evaluate(() => (window as any).__pcgx.serialize());
    expect(json).toContain(u.sound.user);
    expect(json.length).toBeLessThan(200_000);
    // removed from the folder → the project reports it missing
    await page.getByTestId('my-sound-remove').click();
    await expect(page.getByTestId('my-sound')).toHaveCount(0);
    const missing = await page.evaluate(() => (window as any).__pcgx.sound.missingUserSounds((window as any).__pcgx.editor.getState().doc));
    expect(missing).toEqual(['tieng-chuong']);
  });

  test('hòa âm ở điểm cắt: cân công suất 16 ms, không lệch khẩu hình, xem trước cùng kế hoạch, chỉnh / tắt được', async ({ page }) => {
    await page.goto('/?norestore');
    await loadFixture(page);
    // three cuts inside the 880 Hz beep (0.5·sin, 1,5 s on / 1,5 s off), each a quarter period
    // apart in phase: an equal-power crossfade keeps the level, a fade out / fade in dips
    const q = 1 / (4 * 880);
    await page.evaluate((qq) => {
      const ed = (window as any).__pcgx.editor;
      ed.getState().commit('test', (d: any) => ({
        ...d,
        tracks: d.tracks.map((t: any) => {
          if (t.kind !== 'video') return t;
          const c = t.clips[0];
          return {
            ...t,
            clips: [
              { ...c, id: 'xa', sourceStart: 0.2, sourceEnd: 1.2, start: 0 },
              { ...c, id: 'xb', sourceStart: 3.2 + qq, sourceEnd: 4.2 + qq, start: 1 },
              { ...c, id: 'xc', sourceStart: 4.0, sourceEnd: 5.0, start: 2 },
            ],
          };
        }),
      }));
    }, q);
    expect(await state<number>(page, 's => s.doc.tracks.find(t => t.kind === "video").clips.length')).toBe(3);

    // preview: the same plan (core/xfade.ts) on the two <video> elements
    await page.evaluate(() => (window as any).__pcgx.engine.seek(0.6));
    await page.waitForTimeout(400);
    await page.evaluate(() => (window as any).__pcgx.engine.traceXfade(true));
    await page.evaluate(() => (window as any).__pcgx.engine.play());
    await page.waitForFunction(() => (window as any).__pcgx.playback.getState().time > 2.2, null, { timeout: 30_000 });
    const xt: Array<{ from: string; to: string; h: number; shape: string }> = await page.evaluate(() => (window as any).__pcgx.engine.traceXfade(false));
    await page.evaluate(() => (window as any).__pcgx.engine.pause());
    expect(xt.map((x) => `${x.from}>${x.to}:${x.shape}`)).toEqual(['xa>xb:pow', 'xb>xc:pow']);
    for (const x of xt) expect(x.h).toBeCloseTo(0.016, 3);

    const fileOn = await exportNow(page, 'v24d-xfade-16.mp4');

    // the setting: original audio segment → "Hòa âm ở điểm cắt", one undo step, 0 = off
    await page.getByTestId('audio-seg').first().click();
    const slider = page.getByTestId('xfade-ms');
    await expect(page.getByTestId('audio-editor')).toContainText('Hòa âm ở điểm cắt: 16 ms');
    const past = await state<number>(page, 's => s.history.past.length');
    await slider.focus();
    await page.keyboard.press('Home');
    await expect(page.getByTestId('audio-editor')).toContainText('Hòa âm ở điểm cắt: tắt');
    expect(await state<number>(page, 's => s.doc.audio.xfadeMs')).toBe(0);
    expect(await state<number>(page, 's => s.history.past.length')).toBe(past + 1);
    await page.screenshot({ path: 'test-results/v24d-xfade.png' });
    const fileOff = await exportNow(page, 'v24d-xfade-0.mp4');

    const rate = 48000;
    const on = decodeMono(fileOn, rate);
    const off = decodeMono(fileOff, rate);
    // short-term level (4 periods of 880 Hz) around each cut
    const env = (x: Float32Array, t: number) => rmsDb(x, rate, t - 2 / 880, t + 2 / 880);
    const steady = env(on, 0.5);
    expect(steady).toBeGreaterThan(-12);
    for (const T of [1, 2]) {
      let minOn = 0;
      let minOff = 0;
      for (let t = T - 0.02; t <= T + 0.03; t += 0.0005) {
        minOn = Math.min(minOn, env(on, t) - steady);
        minOff = Math.min(minOff, env(off, t) - steady);
      }
      console.log(`cắt ${T}s: mức thấp nhất so với ổn định — hòa âm ${minOn.toFixed(2)} dB, tắt ${minOff.toFixed(2)} dB`);
      expect(minOn).toBeGreaterThan(-1.5); // equal power: no dip
      expect(minOff).toBeLessThan(-6); // fade out + fade in: a hole at the cut
    }
    // lip sync: outside the 16 ms after each cut both files are the same, sample for sample
    for (const [a, b] of [
      [0.05, 0.99],
      [1.03, 1.99],
      [2.03, 2.9],
    ]) {
      const i0 = Math.round(a * rate);
      const i1 = Math.round(b * rate);
      let best = { lag: 0, r: -1 };
      for (let lag = -24; lag <= 24; lag++) {
        const r = correlation(on.subarray(i0, i1), off.subarray(i0 + lag, i1 + lag));
        if (r > best.r) best = { lag, r };
      }
      expect(best.lag).toBe(0);
      expect(best.r).toBeGreaterThan(0.995);
    }
    // the beep of the third segment stops where its source says (source 4,5 s → timeline 2,5 s), in both files
    const stop = (x: Float32Array) => {
      let t = 2.3;
      while (t < 2.7 && env(x, t) > steady - 6) t += 0.0002;
      return t;
    };
    expect(Math.abs(stop(on) - 2.5)).toBeLessThan(0.004);
    expect(Math.abs(stop(on) - stop(off))).toBeLessThan(0.0005);
  });
});
