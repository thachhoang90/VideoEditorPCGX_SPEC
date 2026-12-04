import { Download } from 'lucide-react';
import { Modal } from './Modal';
import { setDialog, useEditor } from '../state/store';
import { exportVideo } from '../state/actions';
import { audioBitrate, defaultExportName, outputFps, outputSize, videoBitrate } from '../core/exportSettings';
import { timelineDuration } from '../core/timeline';
import type { ExportQuality, ExportResolution } from '../core/types';
import { formatBytes } from '../core/format';
import { electron } from '../platform/electron';
import { items, subtitleStyle } from '../core/tracks';
import { isHtmlPreset } from '../graphics/model';

const RES: Array<{ id: ExportResolution; label: string }> = [
  { id: '720', label: '720p' },
  { id: '1080', label: '1080p' },
  { id: 'source', label: 'Theo độ phân giải gốc của vùng cắt' },
];
const QUALITY: Array<{ id: ExportQuality; label: string }> = [
  { id: 'light', label: 'Nhẹ' },
  { id: 'balanced', label: 'Cân bằng' },
  { id: 'high', label: 'Chất lượng cao' },
];

export function ExportDialog() {
  const doc = useEditor((s) => s.doc);
  const src = doc.source;
  const close = () => setDialog('export', false);
  if (!src) return null;
  const settings = doc.exportSettings;
  const size = outputSize(doc.aspect, settings.resolution, src.width, src.height);
  const fps = outputFps(src.fps, settings.fps);
  const fastSource = src.fps > 30.5;
  const dur = timelineDuration(doc);
  const vbr = videoBitrate(size, fps, settings.quality);
  const abr = audioBitrate(settings.quality);
  const estBytes = ((vbr + (src.hasAudio ? abr : 0)) * dur) / 8;
  const name = defaultExportName(doc.name, doc.aspect, dur);
  const set = (patch: Partial<typeof settings>) =>
    useEditor.getState().commit('Đổi cài đặt xuất', (d) => ({ ...d, exportSettings: { ...d.exportSettings, ...patch } }));
  const upscale = settings.resolution !== 'source' && size.height > src.height;
  const desktop = !!electron();
  // 2.4 B: the web version cannot capture the HTML graphics layer
  const graphicCount = items(doc, 'graphic').filter((c) => c.start < dur).length;
  const htmlSubs = settings.burnSubtitles && isHtmlPreset(subtitleStyle(doc)) && items(doc, 'subtitle').length > 0;

  return (
    <Modal
      title="Xuất video"
      onClose={close}
      testId="export-dialog"
      footer={
        <>
          <button className="btn" onClick={close}>
            Đóng
          </button>
          <button
            className="btn primary"
            data-testid="start-export"
            onClick={() => {
              close();
              void exportVideo();
            }}
          >
            <Download size={16} /> Chọn nơi lưu và xuất
          </button>
        </>
      }
    >
      {!desktop && (graphicCount > 0 || htmlSubs) && (
        <div className="notice warn" data-testid="export-graphics-web" role="alert">
          <b>Bản web không xuất được lớp đồ họa.</b>{' '}
          {graphicCount > 0 && `Video xuất ra sẽ thiếu ${graphicCount} mục trên làn Đồ họa. `}
          {htmlSubs && 'Phụ đề kiểu mới sẽ được vẽ theo kiểu Cổ điển. '}
          Dùng bản Windows để xuất đủ đồ họa như lúc xem trước.
        </div>
      )}
      {desktop && graphicCount > 0 && (
        <p className="hint" data-testid="export-graphics-desktop">
          Có {graphicCount} mục đồ họa: app chụp lớp đồ họa từng khung bằng một cửa sổ ẩn, nên xuất chậm hơn một chút ở đoạn có đồ họa.
        </p>
      )}
      <div className="field">
        <span className="field-label">Độ phân giải (theo cạnh ngắn)</span>
        <div className="chips">
          {RES.map((r) => (
            <button key={r.id} className={`chip ${settings.resolution === r.id ? 'on' : ''}`} onClick={() => set({ resolution: r.id })} data-testid={`res-${r.id}`}>
              {r.label}
            </button>
          ))}
        </div>
        {upscale && <span className="hint" style={{ color: 'var(--warning)' }}>Vùng cắt gốc nhỏ hơn kích thước xuất nên hình sẽ bị phóng to. Chọn "Theo độ phân giải gốc của vùng cắt" để tránh.</span>}
      </div>
      <div className="field">
        <span className="field-label">Chất lượng (bitrate)</span>
        <div className="chips">
          {QUALITY.map((q) => (
            <button key={q.id} className={`chip ${settings.quality === q.id ? 'on' : ''}`} onClick={() => set({ quality: q.id })}>
              {q.label}
            </button>
          ))}
        </div>
      </div>
      {fastSource && (
        <div className="field" data-testid="export-fps-field">
          <span className="field-label">Khung hình/giây</span>
          <div className="chips">
            <button className={`chip ${settings.fps !== 'source' ? 'on' : ''}`} onClick={() => set({ fps: 'auto' })} data-testid="fps-auto" title="Đủ mượt cho TikTok, Reels, Shorts; xuất nhanh gần gấp đôi, file nhẹ hơn">
              {Math.round(outputFps(src.fps, 'auto') * 100) / 100} (nhanh, khuyên dùng)
            </button>
            <button className={`chip ${settings.fps === 'source' ? 'on' : ''}`} onClick={() => set({ fps: 'source' })} data-testid="fps-source" title="Giữ chuyển động mượt như video gốc; xuất lâu hơn gần gấp đôi">
              Theo video gốc ({Math.round(outputFps(src.fps, 'source') * 100) / 100})
            </button>
          </div>
        </div>
      )}
      <div className="field" data-testid="export-audio-post">
        <span className="field-label">Âm thanh sau khi xuất (FFmpeg)</span>
        <label className="row small" title="Đo độ to cả file rồi chỉnh về −14 LUFS (chuẩn YouTube, TikTok…), 2 lượt, không làm méo tiếng.">
          <input type="checkbox" checked={!!settings.loudnorm && desktop} disabled={!desktop || !src.hasAudio} onChange={(e) => set({ loudnorm: e.target.checked })} data-testid="opt-loudnorm" /> Chuẩn hóa âm lượng −14 LUFS
        </label>
        <label className="row small" title="Giảm tiếng ồn nền đều (quạt, điều hòa, xì) dưới giọng nói. Tiếng ồn thay đổi liên tục giảm được ít hơn.">
          <input type="checkbox" checked={!!settings.denoise && desktop} disabled={!desktop || !src.hasAudio} onChange={(e) => set({ denoise: e.target.checked })} data-testid="opt-denoise" /> Lọc ồn giọng nói
        </label>
        {!desktop ? (
          <span className="hint" data-testid="export-desktop-note">
            Hai tùy chọn này cần FFmpeg nên chỉ có trong ứng dụng desktop (Windows). Bản web xuất âm thanh như đang nghe.
          </span>
        ) : (
          (settings.loudnorm || settings.denoise) && <span className="hint">Chạy sau khi mã hóa xong, ghi đè file vừa xuất (hình giữ nguyên, chỉ mã hóa lại âm thanh).</span>
        )}
      </div>
      <dl className="kv" style={{ marginTop: 14 }}>
        <dt>Kích thước khung</dt>
        <dd data-testid="export-size">
          {size.width}×{size.height}
        </dd>
        <dt>Tỉ lệ</dt>
        <dd>
          {Math.round(doc.aspect.w * 100) / 100}:{Math.round(doc.aspect.h * 100) / 100}
        </dd>
        <dt>Khung hình/giây</dt>
        <dd data-testid="export-fps">{Math.round(fps * 100) / 100} {fastSource ? (settings.fps === 'source' ? '(theo gốc)' : `(gốc ${Math.round(src.fps * 100) / 100}, giảm còn một nửa để xuất nhanh)`) : '(giữ theo gốc)'}</dd>
        <dt>Thời lượng</dt>
        <dd>{dur.toFixed(1).replace('.', ',')} giây</dd>
        <dt>Bitrate</dt>
        <dd>
          {(vbr / 1e6).toFixed(1).replace('.', ',')} Mbps video{src.hasAudio ? ` + ${abr / 1000} kbps AAC` : ''}
        </dd>
        <dt>Dung lượng ước tính</dt>
        <dd>~{formatBytes(estBytes)}</dd>
        <dt>Tên file</dt>
        <dd title={name}>{name}</dd>
      </dl>
      <p className="hint" style={{ marginTop: 12 }}>
        MP4 H.264 + AAC, mã hóa bằng phần cứng của máy qua WebCodecs. {electron() ? 'File được ghi thẳng ra ổ đĩa.' : 'Trình duyệt sẽ hỏi nơi lưu, file được ghi thẳng ra ổ đĩa.'} Xuất xong app tự đọc lại file để kiểm tra thời lượng và kích thước.
      </p>
    </Modal>
  );
}
