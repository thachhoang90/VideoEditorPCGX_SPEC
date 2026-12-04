// 2.4: videos the app cannot decode (HEVC/H.265 from phones, ProRes…). In the
// desktop app FFmpeg makes an H.264 copy ("proxy") once; it lives in the
// app's data folder and is reused next time. The original file is never
// changed. On the web there is no FFmpeg: the error explains how to convert.
import { codecLabel } from '../media/source';
import { electron } from '../platform/electron';
import { askChoice } from './choice';
import { startTask, toast } from './store';

/** Ask, then make (or reuse) the proxy of `origPath`. Returns its path, or null (declined / failed / web). */
export async function offerProxy(origPath: string | null | undefined, name: string, codec: string | null | undefined): Promise<string | null> {
  const el = electron();
  if (!el || !origPath) return null;
  const status = await el.toolsStatus().catch(() => null);
  const ffmpeg = status?.tools.find((t) => t.name === 'ffmpeg');
  if (!ffmpeg?.path) {
    toast(
      'warning',
      `Cần FFmpeg để tạo bản proxy H.264 cho "${name}".`,
      'Bản cài đặt (Setup) có sẵn FFmpeg. Bản portable lite không kèm FFmpeg: mở Cài đặt → Công cụ để xem cách thêm, hoặc chuyển video sang MP4 H.264 trước.',
      15000,
    );
    return null;
  }
  const choice = await askChoice({
    title: 'Tạo bản proxy H.264',
    message: `Máy này không giải mã được video ${codecLabel(codec ?? null)} của "${name}" trong trình xem.`,
    detail:
      'App có thể dùng FFmpeg tạo một bản sao H.264 (proxy) để xem trước, dựng và xuất. File gốc giữ nguyên; bản proxy lưu trong thư mục dữ liệu của app và được dùng lại lần sau. Thời gian tạo tùy độ dài video (thường nhanh hơn thời lượng video).',
    options: [
      { id: 'cancel', label: 'Hủy' },
      { id: 'proxy', label: 'Tạo bản proxy', kind: 'primary' },
    ],
    cancelId: 'cancel',
    testId: 'proxy-dialog',
  });
  if (choice !== 'proxy') return null;
  const task = startTask(`Đang tạo bản proxy H.264 cho "${name}"…`, () => void el.toolsCancel());
  el.onToolsProgress((p) => {
    if (p.job === 'proxy') task.update(p.pct, p.stage);
  });
  try {
    const r = await el.makeProxy(origPath);
    if (r.ok) {
      toast('success', r.reused ? `Dùng lại bản proxy đã có của "${name}".` : `Đã tạo bản proxy H.264 cho "${name}".`);
      return r.path;
    }
    if (r.code === 'CANCELLED') toast('info', 'Đã hủy tạo bản proxy.');
    else toast('error', r.message, r.detail, 15000);
    return null;
  } catch (e) {
    toast('error', `Không tạo được bản proxy: ${(e as Error).message}`);
    return null;
  } finally {
    task.done();
  }
}
