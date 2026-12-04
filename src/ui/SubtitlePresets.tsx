// 2.4 B — subtitle presets ("Cổ điển", "Đánh dấu vàng", "Serif nhấn",
// "Karaoke", 2.4 C "Chữ đuổi") and the word chips of a cue: click a word to mark it as
// emphasised (yellow box, serif second line…). Presets other than "Cổ điển"
// are drawn by the graphics runtime (HTML), so the web version previews them
// and exports them in the classic style.
import { useEditor } from '../state/store';
import { setSubtitleStyle, subtitleStyle, updateItems } from '../core/tracks';
import type { SubtitleCue, SubtitlePreset } from '../core/types';
import { cueWords, isHtmlPreset, PRESET_ACCENT, PRESET_LABEL, toggleEmph } from '../graphics/model';
import { FontPicker } from './FontPicker';
import { isElectron } from '../platform/electron';

const PRESETS: SubtitlePreset[] = ['classic', 'highlight', 'serif', 'karaoke', 'follow'];

export function SubtitlePresetTools() {
  const doc = useEditor((s) => s.doc);
  const style = subtitleStyle(doc);
  const preset = style.preset ?? 'classic';
  const st = useEditor.getState;
  const commit = (patch: Parameters<typeof setSubtitleStyle>[1], label = 'Đổi kiểu phụ đề') => st().commit(label, (d) => setSubtitleStyle(d, patch));
  const html = isHtmlPreset(style);
  return (
    <div className="sub-presets" data-testid="sub-presets">
      <div className="field">
        <span className="field-label">Kiểu phụ đề</span>
        <div className="row wrap">
          {PRESETS.map((p) => (
            <button key={p} className={`chip ${p === preset ? 'on' : ''}`} onClick={() => p !== preset && commit({ preset: p, accent: undefined }, `Kiểu phụ đề "${PRESET_LABEL[p]}"`)} data-testid={`sub-preset-${p}`} aria-pressed={p === preset}>
              {p === 'classic' ? 'Cổ điển' : PRESET_LABEL[p]}
            </button>
          ))}
        </div>
      </div>
      {html && (
        <>
          <p className="hint">
            {preset === 'karaoke' ? 'Từ đang nói đổi màu theo thời điểm từng từ (lấy từ bản ghi lời nói).' : preset === 'follow' ? 'Nói đến đâu chữ hiện đến đó; ô màu nhấn chạy theo từ đang nói. Thời điểm từng từ lấy từ bản ghi lời nói (sửa chữ trong dòng thì chia đều theo độ dài từ).' : 'Chọn một dòng phụ đề rồi bấm vào từ để nhấn mạnh.'}
            {!isElectron() && ' Bản web: xem trước được; video xuất ra trên web dùng kiểu Cổ điển.'}
          </p>
          <label className="row small field">
            <input
              type="color"
              value={style.accent ?? PRESET_ACCENT[preset as Exclude<SubtitlePreset, 'classic'>]}
              onChange={(e) => {
                if (!st().gestureBase) st().beginGesture();
                st().liveUpdate((d) => setSubtitleStyle(d, { accent: e.target.value }));
              }}
              onBlur={() => st().endGesture('Đổi màu nhấn phụ đề')}
              style={{ width: 34, height: 24, padding: 0, border: 'none', background: 'none' }}
              data-testid="sub-accent"
            />
            Màu nhấn
          </label>
          <FontPicker value={style.font ?? 'Be Vietnam Pro'} onChange={(f) => commit({ font: f }, 'Đổi font phụ đề')} testId="sub-font" label="Font chữ" />
          {preset === 'serif' && <FontPicker value={style.emphFont ?? 'Playfair Display'} onChange={(f) => commit({ emphFont: f }, 'Đổi font chữ nhấn')} testId="sub-emph-font" label="Font dòng nhấn" />}
        </>
      )}
    </div>
  );
}

/** Words of one cue as chips: click = mark / unmark as emphasised. */
export function CueWordChips({ cue }: { cue: SubtitleCue }) {
  const preset = useEditor((s) => subtitleStyle(s.doc).preset ?? 'classic');
  if (preset === 'classic' || preset === 'karaoke' || preset === 'follow') return null;
  const words = cueWords(cue.text);
  const emph = new Set(cue.emph ?? []);
  const toggle = (i: number) => useEditor.getState().commit(emph.has(i) ? 'Bỏ nhấn từ' : 'Nhấn từ', (d) => updateItems(d, 'subtitle', [cue.id], (c: SubtitleCue) => toggleEmph(c, i)));
  return (
    <div className="field">
      <span className="field-label">Bấm từ để nhấn mạnh</span>
      <div className="word-chips" data-testid="cue-words">
        {words.map((w, i) => (
          <span key={i} style={{ display: 'contents' }}>
            {w.br && <span className="word-br" />}
            <button className={`word-chip ${emph.has(i) ? 'on' : ''}`} onClick={() => toggle(i)} aria-pressed={emph.has(i)} data-testid={`cue-word-${i}`}>
              {w.text}
            </button>
          </span>
        ))}
      </div>
    </div>
  );
}
