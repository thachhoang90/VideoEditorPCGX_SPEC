// 2.4 E — tab AI edit Video → "AI đạo diễn đồ họa": density, style kit, the
// button that makes a graphics draft from the speech, the last result, and
// the .graphics.json buttons.
import { Clapperboard, Eraser } from 'lucide-react';
import { mockMode } from '../ai/mock';
import { DENSITY_LABEL, PLAN_DENSITIES } from '../graphics/plan';
import { kitOf, kitsFor } from '../graphics/styleKit';
import { clearDirectorDraft, DIRECTOR_TASK, directorAvailable, runGraphicsDirector, useDirector } from '../state/directorActions';
import { setDialog, useEditor } from '../state/store';
import { useSettings } from '../storage/settings';
import { hideTip, showTip } from './tooltip';
import { PlanFileButtons } from './PlanFileButtons';
import { useState } from 'react';

const DENSITY_TIP = { low: '3 đồ họa mỗi phút, cách nhau ≥ 6 giây', mid: '6 đồ họa mỗi phút, cách nhau ≥ 3 giây', high: '10 đồ họa mỗi phút, cách nhau ≥ 1,5 giây' };

export function GraphicsDirector() {
  const density = useSettings((s) => s.settings.directorDensity);
  useSettings((s) => s.keys.gemini);
  const ready = useEditor((s) => s.sourceStatus === 'ready' && !!s.doc.source);
  const busy = useEditor((s) => s.tasks.some((t) => t.label === DIRECTOR_TASK));
  const current = useEditor((s) => s.doc.styleKit ?? null);
  const currentKit = useEditor((s) => kitOf(s.doc));
  const learnt = useEditor((s) => s.doc.learnedStyle);
  const aiCount = useEditor((s) => s.doc.tracks.find((t) => t.kind === 'graphic')?.clips.filter((c) => 'auto' in c && c.auto === 'ai').length ?? 0);
  const last = useDirector((s) => s.last);
  const [kit, setKit] = useState<string>('keep');
  const avail = directorAvailable();
  const hint = !avail.ok ? avail.reason! : !ready ? 'Nạp video trước.' : '';
  const currentName = currentKit?.name ?? 'Mặc định';
  return (
    <div className="field director-box" data-testid="director">
      <span className="field-label row">
        <Clapperboard size={13} /> AI đạo diễn đồ họa
      </span>
      <p className="hint" style={{ marginTop: 0 }}>
        AI đọc lời nói rồi đặt tiêu đề, thẻ ý chính, số liệu, danh sách, phóng to và tiếng hiệu ứng theo bộ phong cách. App kiểm tra lại mẫu, chữ, thời gian, mật độ và tránh che mặt. Ctrl+Z một lần để bỏ cả bản nháp.
      </p>
      <div className="row wrap" style={{ gap: 6, marginBottom: 6 }}>
        <span className="hint">Mật độ</span>
        <div className="segmented" role="radiogroup" aria-label="Mật độ đồ họa">
          {PLAN_DENSITIES.map((d) => (
            <button key={d} className={density === d ? 'on' : ''} role="radio" aria-checked={density === d} title={DENSITY_TIP[d]} onClick={() => useSettings.getState().update({ directorDensity: d })} data-testid={`dir-density-${d}`}>
              {DENSITY_LABEL[d]}
            </button>
          ))}
        </div>
      </div>
      <label className="director-kit">
        <span className="hint">Bộ phong cách (màu, font, kiểu phụ đề, mẫu ưu tiên)</span>
        <select value={kit} onChange={(e) => setKit(e.target.value)} data-testid="dir-kit">
          <option value="keep">Giữ bộ đang dùng: {currentName}</option>
          {kitsFor({ learnedStyle: learnt }).filter((k) => k.id !== current).map((k) => (
            <option key={k.id} value={k.id}>
              {k.name}
            </option>
          ))}
        </select>
      </label>
      <div className="row disabled-wrap" onMouseMove={(e) => hint && showTip(e, hint)} onMouseLeave={hideTip} onClick={() => !avail.ok && setDialog('settings', true)}>
        <button
          className="btn primary grow"
          disabled={!ready || busy || !avail.ok}
          style={!ready || !avail.ok ? { pointerEvents: 'none' } : undefined}
          onClick={() => void runGraphicsDirector({ density, kitId: kit === 'keep' ? undefined : kit })}
          data-testid="dir-run"
        >
          <Clapperboard size={15} /> Tạo bản nháp đồ họa bằng AI{mockMode() ? ' (giả lập)' : ''}
        </button>
      </div>
      {aiCount > 0 && (
        <button className="btn small" style={{ marginTop: 6 }} onClick={() => clearDirectorDraft()} title="Bỏ mọi đồ họa do AI đặt và tiếng của chúng; đồ họa tự thêm giữ nguyên" data-testid="dir-clear">
          <Eraser size={13} /> Bỏ bản nháp AI ({aiCount} đồ họa)
        </button>
      )}
      {last && (
        <p className="hint" style={{ marginBottom: 0 }} data-testid="dir-report">
          Lần gần nhất: {last.report.added - last.report.zooms} đồ họa{last.report.zooms ? `, ${last.report.zooms} lần phóng to` : ''}, {last.report.sounds} tiếng hiệu ứng{last.report.emphasized ? `, nhấn ${last.report.emphasized} từ phụ đề` : ''}
          {last.dropped ? `; bỏ ${last.dropped} mục không hợp lệ hoặc quá dày` : ''}. Mật độ {DENSITY_LABEL[last.density]}
          {last.kit ? `, bộ "${last.kit}"` : ''}; {last.words} từ lấy từ {last.wordsFrom === 'transcript' ? 'bản chép lời' : 'phụ đề'}; {last.provider}, {last.seconds.toFixed(1).replace('.', ',')} giây.
        </p>
      )}
      <PlanFileButtons prefix="dir-" />
    </div>
  );
}
