// 2.4 E (việc 0): tab Âm thanh → "Xử lý âm thanh gốc": the two FFmpeg steps of
// the export (Chuẩn hóa âm lượng −14 LUFS, Lọc ồn giọng nói) can be run now on
// the video's own sound and listened to before exporting. Press again to
// turn a step off; both off = the original sound.
import { AudioWaveform, Gauge, Loader2 } from 'lucide-react';
import { useEditor } from '../state/store';
import { audioFxAvailable, setSourceAudioFx } from '../state/audioFxActions';

const lu = (v?: number) => (v === undefined ? '' : `${v.toFixed(1).replace('.', ',')} LUFS`);

export function AudioFxPanel() {
  const src = useEditor((s) => s.doc.source);
  const busy = useEditor((s) => s.tasks.some((t) => /âm thanh gốc|Lọc ồn giọng nói/.test(t.label)));
  const avail = audioFxAvailable(src);
  const fx = src?.audioFx;
  const disabled = !avail.ok || busy;
  return (
    <div className="section audio-fx" data-testid="audio-fx">
      <h3>
        <AudioWaveform size={14} /> Xử lý âm thanh gốc
      </h3>
      <p className="hint" style={{ marginTop: 0 }}>
        Xử lý ngay tiếng của video để nghe thử trước khi xuất. Bấm lại để tắt. File gốc không bị đổi; âm thanh thêm và tiếng hiệu ứng giữ nguyên.
      </p>
      <div className="row wrap audio-fx-btns">
        <button
          className={`btn ${fx?.loudnorm ? 'on' : ''}`}
          disabled={disabled}
          onClick={() => void setSourceAudioFx({ loudnorm: !fx?.loudnorm })}
          aria-pressed={!!fx?.loudnorm}
          title="Đo độ to cả video rồi chỉnh về −14 LUFS (chuẩn YouTube, TikTok…), giới hạn đỉnh −1 dBTP, không làm méo tiếng"
          data-testid="fx-loudnorm"
        >
          <Gauge size={14} /> Chuẩn hóa âm lượng −14 LUFS
        </button>
        <button
          className={`btn ${fx?.denoise ? 'on' : ''}`}
          disabled={disabled}
          onClick={() => void setSourceAudioFx({ denoise: !fx?.denoise })}
          aria-pressed={!!fx?.denoise}
          title="Giảm tiếng ồn nền đều (quạt, điều hòa, xì) dưới giọng nói"
          data-testid="fx-denoise"
        >
          <AudioWaveform size={14} /> Lọc ồn giọng nói
        </button>
      </div>
      {busy && (
        <div className="hint row" data-testid="fx-busy">
          <Loader2 size={13} className="fx-spin" /> Đang xử lý bằng FFmpeg…
        </div>
      )}
      {!avail.ok ? (
        <p className="hint" style={{ marginBottom: 0 }} data-testid="fx-note">
          {avail.reason}
        </p>
      ) : fx ? (
        <p className="hint" style={{ marginBottom: 0 }} data-testid="fx-status">
          Đang nghe bản đã {[fx.denoise ? 'lọc ồn' : '', fx.loudnorm ? `chuẩn hóa${fx.before !== undefined ? ` (${lu(fx.before)} → ${lu(fx.after)})` : ''}` : ''].filter(Boolean).join(' và ')}. File xuất dùng đúng âm thanh này.
        </p>
      ) : (
        <p className="hint" style={{ marginBottom: 0 }} data-testid="fx-status">
          Đang nghe âm thanh gốc.
        </p>
      )}
    </div>
  );
}
