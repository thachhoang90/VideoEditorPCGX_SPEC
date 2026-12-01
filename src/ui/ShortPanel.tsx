// "Chuyển Short" block. Buttons are wired in G2 (manual) and G3 (AI).
import { Sparkles, Shuffle } from 'lucide-react';
import { TARGET_DURATIONS } from '../config/app';
import { useEditor } from '../state/store';

export function ShortPanel() {
  const short = useEditor((s) => s.doc.short);
  const commit = useEditor((s) => s.commit);
  const setShort = (patch: Partial<typeof short>, label = 'Đổi tùy chọn Short') =>
    commit(label, (d) => ({ ...d, short: { ...d.short, ...patch } }));
  const custom = !TARGET_DURATIONS.includes(short.targetDuration);
  return (
    <div className="section">
      <h3>
        <Sparkles size={14} /> Chuyển Short
      </h3>
      <div className="field">
        <span className="field-label">Thời lượng mục tiêu</span>
        <div className="chips">
          {TARGET_DURATIONS.map((d) => (
            <button key={d} className={`chip ${short.targetDuration === d ? 'on' : ''}`} onClick={() => setShort({ targetDuration: d })}>
              {d}s
            </button>
          ))}
          <input
            type="number"
            min={5}
            max={600}
            style={{ width: 70, height: 26 }}
            className={custom ? 'on' : ''}
            value={short.targetDuration}
            onChange={(e) => {
              const v = Number(e.target.value);
              if (v >= 5 && v <= 600) setShort({ targetDuration: v });
            }}
            title="Tự nhập (giây)"
          />
        </div>
      </div>
      <div className="row">
        <button className="btn big ai" disabled title="Có ở giai đoạn G3">
          <Sparkles size={16} /> Chuyển Short bằng AI
        </button>
      </div>
      <div className="row" style={{ marginTop: 8 }}>
        <button className="btn big" disabled title="Có ở giai đoạn G2">
          <Shuffle size={16} /> Chuyển Short thủ công
        </button>
      </div>
    </div>
  );
}
