// 2.4 C (sau thử nghiệm của người dùng): tránh mặt, số khung/giây khi xuất,
// cửa sổ vừa màn hình, phụ đề tự thu chữ + chia dòng đều.
import { describe, expect, it } from 'vitest';
import { avoidFaceShift, faceCover, grow, subtitleBand, FACE_GROW } from '../../src/graphics/faceAvoid';
import { outputFps } from '../../src/core/exportSettings';
import { fitWindow } from '../../electron/windowFit';
import { balanceLines, fitSubtitle, layoutLines, SUBTITLE_MIN_FIT } from '../../src/core/overlays';
import { newProject, parseProject, serializeProject, docFromFile } from '../../src/core/project';

describe('tránh mặt', () => {
  const face = { x: 0.3, y: 0.18, w: 0.4, h: 0.25 }; // mặt người nói ở 1/3 trên khung dọc
  it('không che mặt thì giữ nguyên', () => {
    expect(avoidFaceShift({ x: 0.1, y: 0.6, w: 0.8, h: 0.15 }, [face])).toBeNull();
    expect(avoidFaceShift({ x: 0.1, y: 0.2, w: 0.8, h: 0.15 }, [])).toBeNull();
  });
  it('che mặt thì dời ra chỗ gần nhất không che', () => {
    const item = { x: 0.1, y: 0.25, w: 0.8, h: 0.15 };
    const dy = avoidFaceShift(item, [face])!;
    expect(dy).not.toBeNull();
    const moved = { ...item, y: item.y + dy };
    expect(faceCover(moved, [grow(face, FACE_GROW)])).toBeLessThan(0.02);
    expect(moved.y).toBeGreaterThanOrEqual(0.04 - 1e-9);
    expect(moved.y + moved.h).toBeLessThanOrEqual(0.96 + 1e-9);
  });
  it('tránh cả dải phụ đề khi còn chỗ', () => {
    const item = { x: 0.1, y: 0.25, w: 0.8, h: 0.15 };
    const band = subtitleBand(0.78, 0.045, 2);
    const dy = avoidFaceShift(item, [face], band)!;
    const moved = { ...item, y: item.y + dy };
    const inBand = moved.y < band[1] && moved.y + moved.h > band[0];
    expect(inBand).toBe(false);
  });
  it('không có chỗ nào tốt hơn thì không dời', () => {
    const big = { x: 0, y: 0.05, w: 1, h: 0.9 };
    expect(avoidFaceShift(big, [face])).toBeNull();
  });
});

describe('khung hình/giây khi xuất', () => {
  it('mặc định tối đa 30, chia đều nguồn nhanh', () => {
    expect(outputFps(60000 / 1001)).toBeCloseTo(30000 / 1001, 6);
    expect(outputFps(60)).toBe(30);
    expect(outputFps(50)).toBe(25);
    expect(outputFps(120)).toBe(30);
    expect(outputFps(25)).toBe(25);
    expect(outputFps(30000 / 1001)).toBeCloseTo(29.97, 2);
    expect(outputFps(0)).toBe(30);
  });
  it('"theo gốc" giữ tốc độ nguồn, tối đa 60', () => {
    expect(outputFps(60000 / 1001, 'source')).toBeCloseTo(59.94, 2);
    expect(outputFps(120, 'source')).toBe(60);
  });
  it('lưu và đọc lại lựa chọn trong file dự án', () => {
    const d = newProject('t');
    d.exportSettings = { ...d.exportSettings, fps: 'source' };
    expect(docFromFile(parseProject(serializeProject(d))).exportSettings.fps).toBe('source');
    const d2 = newProject('t2');
    expect(docFromFile(parseProject(serializeProject(d2))).exportSettings.fps).toBeUndefined();
  });
});

describe('cửa sổ app vừa vùng làm việc của màn hình', () => {
  it('màn hình lớn giữ 1440×900', () => {
    expect(fitWindow({ width: 1920, height: 1040 })).toEqual({ width: 1440, height: 900, minWidth: 1100, minHeight: 640, maximize: false });
  });
  it('laptop 125–150 % không tràn thanh tác vụ', () => {
    const f = fitWindow({ width: 1280, height: 672 });
    expect(f.width).toBeLessThanOrEqual(1280);
    expect(f.height).toBeLessThanOrEqual(672);
    expect(f.minHeight).toBeLessThanOrEqual(672);
    expect(f.maximize).toBe(true);
    const g = fitWindow({ width: 1024, height: 600 });
    expect(g.minWidth).toBeLessThanOrEqual(1024);
    expect(g.minHeight).toBeLessThanOrEqual(600);
  });
});

describe('phụ đề: thu chữ cho vừa dòng, chia dòng đều', () => {
  // chữ rộng = số ký tự × cỡ chữ × 0,5
  const fake = () => {
    let size = 40;
    const ctx = {
      measureText: (t: string) => ({ width: Array.from(t).length * size * 0.5 }),
      set font(v: string) {
        size = Number(/(\d+(?:\.\d+)?)px/.exec(v)?.[1] ?? 40);
      },
    };
    return { ctx: ctx as unknown as CanvasRenderingContext2D, setSize: (s: number) => (ctx.font = `700 ${s}px x`) };
  };
  it('không để một chữ đứng một mình ở dòng cuối', () => {
    const { ctx, setSize } = fake();
    setSize(40);
    const text = 'bác sĩ khuyên cha mẹ nên cho trẻ đi khám';
    const greedy = layoutLines(ctx, text, 600);
    const even = balanceLines(ctx, text, 600);
    expect(even.length).toBe(greedy.length);
    const lens = even.map((l) => Array.from(l).length);
    expect(Math.max(...lens) - Math.min(...lens)).toBeLessThan(Math.max(...greedy.map((l) => l.length)) - Math.min(...greedy.map((l) => l.length)));
  });
  it('dòng hơi dài: thu chữ để giữ nguyên số dòng', () => {
    const { ctx, setSize } = fake();
    const r = fitSubtitle(ctx, 'trẻ bị sốt cao kéo dài\nnên đưa đi khám ngay', 40, 400, setSize);
    expect(r.size).toBeLessThan(40);
    expect(r.size).toBeGreaterThanOrEqual(Math.round(40 * SUBTITLE_MIN_FIT));
    expect(r.lines).toEqual(['trẻ bị sốt cao kéo dài', 'nên đưa đi khám ngay']);
  });
  it('dòng quá dài: giữ cỡ chữ, chia dòng đều', () => {
    const { ctx, setSize } = fake();
    const r = fitSubtitle(ctx, 'một câu rất rất dài không thể nào vừa trên một dòng của khung dọc được', 40, 400, setSize);
    expect(r.size).toBe(40);
    expect(r.lines.length).toBeGreaterThan(1);
    const lens = r.lines.map((l) => Array.from(l).length);
    expect(Math.min(...lens)).toBeGreaterThan(8);
  });
});
