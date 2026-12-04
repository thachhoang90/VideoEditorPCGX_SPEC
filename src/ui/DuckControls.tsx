// 2.4 D — "Hạ nhạc khi có giọng" controls of the "Âm thanh thêm" editor:
// per clip (ducked / is a voice-over) and the project's settings (depth,
// threshold, down / up times, hold through short pauses).
import { AudioLines, Mic } from 'lucide-react';
import { useEditor } from '../state/store';
import { items } from '../core/tracks';
import { DUCK_LIMITS, duckSettings } from '../core/duck';
import type { DuckSettings } from '../core/types';
import { setClipDuck, setClipVoice, setDuckSettings, useDuck, useVoice } from '../state/audioActions';
import { PropSection } from './fields';

const fmt = (v: number, d = 2) => String(Math.round(v * 10 ** d) / 10 ** d).replace('.', ',');

function DuckSlider({ k, label, unit, step, value, digits = 2 }: { k: keyof DuckSettings; label: string; unit: string; step: number; value: number; digits?: number }) {
  const lim = DUCK_LIMITS[k];
  return (
    <div className="field">
      <span className="field-label">
        {label}: {fmt(value, digits)} {unit}
      </span>
      <input
        type="range"
        min={lim.min}
        max={lim.max}
        step={step}
        value={value}
        data-testid={`duck-${k}`}
        onPointerDown={() => useEditor.getState().beginGesture()}
        onPointerUp={() => useEditor.getState().endGesture('Đổi cách hạ nhạc')}
        onKeyUp={() => useEditor.getState().endGesture('Đổi cách hạ nhạc')}
        onBlur={() => useEditor.getState().endGesture('Đổi cách hạ nhạc')}
        onChange={(e) => {
          if (!useEditor.getState().gestureBase) useEditor.getState().beginGesture();
          setDuckSettings({ [k]: Number(e.target.value) }, true);
        }}
      />
    </div>
  );
}

export function DuckControls({ ids }: { ids: string[] }) {
  const doc = useEditor((s) => s.doc);
  const list = items(doc, 'music').filter((c) => ids.includes(c.id));
  const busy = useVoice((s) => s.busy);
  const error = useVoice((s) => s.error);
  const duck = useDuck();
  if (!list.length) return null;
  const allVoice = list.every((c) => c.voice);
  const anyVoice = list.some((c) => c.voice);
  const ducked = list.every((c) => c.duck && !c.voice);
  const s = duckSettings(doc);
  const pendingSource = !!duck?.pending.includes('source');
  return (
    <PropSection title="Hạ nhạc khi có giọng" testId="duck-section">
      <label className="row check" title="Đoạn này là giọng đọc (voice-over): nhạc khác được hạ khi đoạn này có tiếng, và đoạn này không bị hạ.">
        <input type="checkbox" checked={allVoice} ref={(el) => {
            if (el) el.indeterminate = anyVoice && !allVoice;
          }} onChange={(e) => setClipVoice(ids, e.target.checked)} data-testid="voice-toggle" />
        <Mic size={13} /> Đây là giọng đọc (voice-over)
      </label>
      {!allVoice && (
        <label className="row check" title="Nhạc tự nhỏ đi khi video gốc (hoặc đoạn giọng đọc) có tiếng nói, rồi to lại khi hết nói.">
          <input type="checkbox" checked={ducked} disabled={anyVoice} onChange={(e) => setClipDuck(ids.filter((id) => !list.find((c) => c.id === id)?.voice), e.target.checked)} data-testid="duck-toggle" />
          <AudioLines size={13} /> Hạ nhạc khi có giọng
        </label>
      )}
      {ducked && (
        <>
          {pendingSource && (
            <div className="hint" data-testid="duck-status">
              {busy ? 'Đang đo mức giọng của video gốc…' : error ? `Chưa đo được mức giọng: ${error}` : 'Chưa đo mức giọng của video gốc.'}
            </div>
          )}
          <DuckSlider k="depthDb" label="Mức hạ" unit="dB" step={1} value={s.depthDb} digits={0} />
          <DuckSlider k="thresholdDb" label="Ngưỡng giọng" unit="dBFS" step={1} value={s.thresholdDb} digits={0} />
          <DuckSlider k="attack" label="Thời gian xuống" unit="giây" step={0.01} value={s.attack} />
          <DuckSlider k="release" label="Thời gian lên" unit="giây" step={0.05} value={s.release} />
          <DuckSlider k="hold" label="Giữ hạ qua khoảng nghỉ ngắn hơn" unit="giây" step={0.05} value={s.hold} />
          <span className="hint">Áp cho mọi đoạn nhạc đang bật "Hạ nhạc khi có giọng" của dự án. Nhạc bắt đầu xuống trước khi có giọng để lời đầu câu không bị lấp. Đường vàng trên đoạn nhạc ở timeline là mức nhạc sau khi hạ.</span>
        </>
      )}
    </PropSection>
  );
}
