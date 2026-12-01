// Target: recent Chrome / Edge on Windows. Other browsers get a warning.
import { isElectron } from './electron';

interface UAData {
  brands?: Array<{ brand: string; version: string }>;
}

export function browserSupport(): { ok: boolean; message: string } {
  if (isElectron()) return { ok: true, message: '' };
  const hasCodecs = typeof window.VideoDecoder === 'function' && typeof window.VideoEncoder === 'function';
  const uaData = (navigator as unknown as { userAgentData?: UAData }).userAgentData;
  const brands = uaData?.brands?.map((b) => b.brand) ?? [];
  const chromium = brands.some((b) => /Chrom|Edge/i.test(b)) || /Chrome\//.test(navigator.userAgent);
  const firefoxOrSafari = /Firefox\//.test(navigator.userAgent) || (/Safari\//.test(navigator.userAgent) && !/Chrome\//.test(navigator.userAgent));
  if (!hasCodecs) {
    return {
      ok: false,
      message:
        'Trình duyệt này không hỗ trợ WebCodecs nên không xử lý được video. Hãy dùng Google Chrome hoặc Microsoft Edge bản mới trên Windows.',
    };
  }
  if (!chromium || firefoxOrSafari) {
    return {
      ok: false,
      message: 'App được thiết kế cho Google Chrome và Microsoft Edge bản mới. Trình duyệt khác có thể chạy lỗi.',
    };
  }
  return { ok: true, message: '' };
}
