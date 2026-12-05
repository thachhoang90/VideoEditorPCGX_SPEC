// "Chuyển Short" block: target duration, topic, AI options count, the two big
// buttons, and the parameters of the offline (manual) algorithm.
import { Sparkles, Shuffle, RefreshCw } from 'lucide-react';
import { TARGET_DURATIONS } from '../config/app';
import { useEditor } from '../state/store';
import { reshuffleManualShort, runManualShortWithAnalysis } from '../state/shortActions';
import { useSettings } from '../storage/settings';
import { AiButton } from './AiButton';
import { LearnedStyleSection } from './LearnedStyle';
import { InfoButton } from './InfoButton';
import type { ManualShortParams, ShortSettings } from '../core/types';

export function ShortPanel() {
  const short = useEditor((s) => s.doc.short);
  const manual = useEditor((s) => s.doc.manualShort);
  const ready = useEditor((s) => s.sourceStatus === 'ready');
  const commit = useEditor((s) => s.commit);
  const setShort = (patch: Partial<ShortSettings>) => commit('Đổi tùy chọn Short', (d) => ({ ...d, short: { ...d.short, ...patch } }));
  const setManual = (patch: Partial<ManualShortParams>) =>
    commit('Đổi tham số chọn đoạn', (d) => ({ ...d, manualShort: { ...d.manualShort, ...patch } }));

  return (
    <div className="section">
      <h3>
        <Sparkles size={14} /> Chuyển Short
      </h3>
      <div className="field">
        <span className="field-label">Thời lượng mục tiêu</span>
        <div className="chips">
          {TARGET_DURATIONS.map((d) => (
            <button key={d} className={`chip ${short.targetDuration === d ? 'on' : ''}`} onClick={() => setShort({ targetDuration: d })} data-testid={`target-${d}`}>
              {d}s
            </button>
          ))}
          <NumberInput
            value={short.targetDuration}
            min={5}
            max={600}
            width={64}
            onCommit={(v) => setShort({ targetDuration: v })}
            title="Tự nhập thời lượng (giây)"
            testId="target-custom"
          />
        </div>
      </div>
      <div className="field">
        <span className="field-label">Chủ đề ưu tiên (tùy chọn)</span>
        <input
          type="text"
          placeholder="Ví dụ: dinh dưỡng cho trẻ"
          defaultValue={short.topic}
          key={short.topic}
          onBlur={(e) => e.target.value !== short.topic && setShort({ topic: e.target.value })}
        />
      </div>
      <div className="row" style={{ marginBottom: 10 }}>
        <span className="field-label grow">Số phương án AI</span>
        <div className="segmented">
          {[1, 2, 3].map((n) => (
            <button key={n} className={short.optionCount === n ? 'on' : ''} onClick={() => setShort({ optionCount: n })}>
              {n}
            </button>
          ))}
        </div>
      </div>
      <AiButton />
      <details className="advanced">
        <summary>Tùy chọn AI</summary>
        <label
          className="row"
          style={{ marginBottom: 6 }}
          title="Tích: không gửi âm thanh tới ElevenLabs để chép lời; Gemini chọn đoạn thẳng theo hình ảnh từng cảnh (nhánh không lời)."
        >
          <input type="checkbox" checked={short.noSpeech} onChange={(e) => setShort({ noSpeech: e.target.checked })} data-testid="ai-nospeech" /> Video không lời
        </label>
        <label
          className="row"
          style={{ marginBottom: 6 }}
          title="Bỏ tích (mặc định): các đoạn luôn giữ đúng thứ tự thời gian của video gốc, hợp với video kể chuyện. Tích: AI được đưa đoạn hay nhất lên đầu làm hook."
        >
          <input type="checkbox" checked={short.allowReorder} onChange={(e) => setShort({ allowReorder: e.target.checked })} data-testid="ai-reorder" /> Cho phép đảo thứ tự nếu kể chuyện tốt hơn
        </label>
        <div className="row" style={{ marginBottom: 6, gap: 0 }}>
          <label className="row" title="Gửi thêm bản 360p của video cho Gemini (chỉ nhánh không lời, chỉ video ngắn)">
            <input type="checkbox" checked={short.deepAnalysis} onChange={(e) => setShort({ deepAnalysis: e.target.checked })} data-testid="ai-deep" /> Phân tích sâu (nhánh không lời)
          </label>
          <DeepAnalysisInfo />
        </div>
      </details>
      <LearnedStyleSection where="short" />
      <div className="row" style={{ marginTop: 8 }}>
        <button className="btn big" disabled={!ready} onClick={() => void runManualShortWithAnalysis()} data-testid="manual-short" title="Chọn đoạn ngẫu nhiên có kiểm soát, chạy offline">
          <Shuffle size={16} /> Chuyển Short thủ công
        </button>
      </div>
      <details className="advanced">
        <summary>Tùy chọn chọn đoạn thủ công · seed {manual.seed}</summary>
        <div className="row" style={{ marginBottom: 8 }}>
          <div className="field grow" style={{ marginBottom: 0 }}>
            <span className="field-label">Mỗi đoạn từ (giây)</span>
            <NumberInput value={manual.segMin} min={1} max={60} step={0.5} onCommit={(v) => setManual({ segMin: v, segMax: Math.max(v, manual.segMax) })} />
          </div>
          <div className="field grow" style={{ marginBottom: 0 }}>
            <span className="field-label">đến (giây)</span>
            <NumberInput value={manual.segMax} min={1} max={120} step={0.5} onCommit={(v) => setManual({ segMax: v, segMin: Math.min(v, manual.segMin) })} />
          </div>
        </div>
        <div className="field">
          <span className="field-label">Kiểu chọn</span>
          <select value={manual.mode} onChange={(e) => setManual({ mode: e.target.value as ManualShortParams['mode'] })} data-testid="manual-mode">
            <option value="even">Rải đều toàn video</option>
            <option value="random">Ngẫu nhiên</option>
            <option value="lively">Ưu tiên đoạn sôi động</option>
          </select>
        </div>
        <label className="row" style={{ marginBottom: 8 }}>
          <input type="checkbox" checked={manual.keepOrder} onChange={(e) => setManual({ keepOrder: e.target.checked })} /> Giữ thứ tự gốc
        </label>
        <div className="row" style={{ marginBottom: 8 }}>
          <div className="field grow" style={{ marginBottom: 0 }}>
            <span className="field-label">Bỏ qua đầu (giây)</span>
            <NumberInput value={manual.skipHead} min={0} max={36000} onCommit={(v) => setManual({ skipHead: v })} />
          </div>
          <div className="field grow" style={{ marginBottom: 0 }}>
            <span className="field-label">Bỏ qua cuối (giây)</span>
            <NumberInput value={manual.skipTail} min={0} max={36000} onCommit={(v) => setManual({ skipTail: v })} />
          </div>
        </div>
        <div className="row">
          <div className="field grow" style={{ marginBottom: 0 }}>
            <span className="field-label">Seed</span>
            <NumberInput value={manual.seed} min={1} max={2 ** 31 - 1} onCommit={(v) => setManual({ seed: Math.floor(v) })} testId="manual-seed" />
          </div>
          <button className="btn" style={{ alignSelf: 'flex-end' }} disabled={!ready} onClick={reshuffleManualShort} title="Đổi seed để tạo phương án khác" data-testid="reshuffle">
            <RefreshCw size={14} /> Trộn lại
          </button>
        </div>
        <p className="hint" style={{ marginBottom: 0 }}>Cùng seed và cùng tham số luôn cho cùng kết quả.</p>
      </details>
    </div>
  );
}

function NumberInput(props: { value: number; min: number; max: number; step?: number; width?: number; onCommit: (v: number) => void; title?: string; testId?: string }) {
  return (
    <input
      type="number"
      key={props.value}
      defaultValue={props.value}
      min={props.min}
      max={props.max}
      step={props.step ?? 1}
      style={props.width ? { width: props.width, height: 26 } : undefined}
      title={props.title}
      data-testid={props.testId}
      onBlur={(e) => {
        const v = Number(e.target.value);
        if (Number.isFinite(v) && v >= props.min && v <= props.max && v !== props.value) props.onCommit(v);
        else e.target.value = String(props.value);
      }}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
    />
  );
}

function DeepAnalysisInfo() {
  const wpm = useSettings((s) => s.settings.noSpeechWpm);
  const maxMin = useSettings((s) => s.settings.deepMaxMinutes);
  return (
    <InfoButton title="Phân tích sâu (nhánh không lời)" testId="deep-info">
      <p>
        <b>Tác dụng:</b> bình thường, ở nhánh không lời Gemini chỉ thấy <b>một ảnh tĩnh cho mỗi cảnh</b>. Bật Phân tích sâu, app tạo thêm bản video 360p của toàn bộ video và tải lên Gemini (Files API), nên Gemini xem được
        chuyển động liên tục và chọn đúng khoảnh khắc hơn: pha ghi điểm trong game, cú sút, đoạn cao trào, biểu cảm.
      </p>
      <p>
        <b>Chỉ có tác dụng khi AI đi nhánh không lời</b>, tức là một trong ba trường hợp:
      </p>
      <ul>
        <li>Bạn tích "Video không lời";</li>
        <li>Video không có âm thanh;</li>
        <li>
          Lời nói ít hơn {wpm} từ/phút (ngưỡng "không lời" trong Cài đặt).
        </li>
      </ul>
      <p>Video có lời thì AI chọn đoạn theo bản chép lời; tùy chọn này bị bỏ qua.</p>
      <p>
        <b>Giới hạn và chi phí:</b> chỉ dùng cho video ngắn hơn {maxMin} phút (đổi ở Cài đặt → "Phân tích sâu: video tối đa (phút)"); dài hơn thì app tự bỏ qua và báo. Tốn thêm thời gian tạo và tải bản 360p
        (khoảng 60 KB cho mỗi giây video, video 7 phút ≈ 26 MB) và tốn token Gemini hơn. Video gốc không bị gửi đi, chỉ gửi bản 360p.
      </p>
      <p style={{ marginBottom: 0 }}>
        <b>Nên bật</b> với video game, thể thao, vlog không lời, hoặc khi kết quả nhánh không lời hay lệch khoảnh khắc. <b>Không cần</b> với video nói chuyện, bài giảng, phỏng vấn.
      </p>
    </InfoButton>
  );
}
