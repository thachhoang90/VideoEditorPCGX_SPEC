// "Tối ưu video có thoại bằng AI" button, its options and the cut log.
import { AudioLines, ListChecks } from 'lucide-react';
import { useEditor, setDialog } from '../state/store';
import { useSettings } from '../storage/settings';
import { CLEANUP_TASK, cleanupOptions, runSpeechCleanup, sourceToTimeline, summarize } from '../state/cleanupActions';
import { REASON_LABEL } from '../core/speechCleanup';
import { formatTime } from '../core/format';
import { mockMode } from '../ai/mock';
import { engine } from '../media/player';
import { hideTip, showTip } from './tooltip';
import type { ShortSettings } from '../core/types';

export function CleanupPanel() {
  const ready = useEditor((s) => s.sourceStatus === 'ready' && !!s.doc.source?.hasAudio);
  const busy = useEditor((s) => s.tasks.some((t) => t.label === CLEANUP_TASK));
  const log = useEditor((s) => s.doc.cleanupLog);
  const doc = useEditor((s) => s.doc);
  const keys = useSettings((s) => s.keys);
  const opts = cleanupOptions(doc);
  const noKey = !mockMode() && !keys.elevenlabs && !keys.gemini;
  const setOpt = (patch: NonNullable<ShortSettings['cleanup']>) =>
    useEditor.getState().commit('Đổi tùy chọn tối ưu', (d) => ({ ...d, short: { ...d.short, cleanup: { ...(d.short.cleanup ?? {}), ...patch } } }));
  const hint = noKey ? 'Cần API key ElevenLabs và Gemini (Cài đặt).' : !ready ? 'Nạp video có tiếng nói trước.' : '';
  return (
    <div className="cleanup-box">
      <div className="row disabled-wrap" onMouseMove={(e) => hint && showTip(e, hint)} onMouseLeave={hideTip} onClick={() => noKey && setDialog('settings', true)}>
        <button className="btn big cleanup" disabled={!ready || busy || noKey} onClick={() => void runSpeechCleanup()} data-testid="cleanup-run" style={!ready || noKey ? { pointerEvents: 'none' } : undefined}>
          <AudioLines size={16} /> Tối ưu video có thoại bằng AI
        </button>
      </div>
      <details className="advanced">
        <summary>Tùy chọn tối ưu</summary>
        <label className="row" style={{ marginBottom: 4 }}>
          <input type="checkbox" checked={opts.silence} onChange={(e) => setOpt({ silence: e.target.checked })} /> Cắt khoảng lặng dài hơn
          <input type="number" min={0.3} max={5} step={0.1} style={{ width: 54, height: 24 }} defaultValue={opts.maxPause} key={`mp${opts.maxPause}`} onBlur={(e) => setOpt({ maxPause: Math.min(5, Math.max(0.3, Number(e.target.value) || 0.6)) })} data-testid="cleanup-maxpause" /> giây
        </label>
        <label className="row" style={{ marginBottom: 4 }}>
          <input type="checkbox" checked={opts.fillers} onChange={(e) => setOpt({ fillers: e.target.checked })} /> Cắt tiếng đệm à, ừ, ừm, ờ
        </label>
        <label className="row" style={{ marginBottom: 4 }}>
          <input type="checkbox" checked={opts.repeats} onChange={(e) => setOpt({ repeats: e.target.checked })} /> Cắt lặp từ, nói vấp
        </label>
        <label className="row" style={{ marginBottom: 4 }}>
          <input type="checkbox" checked={opts.retakes} onChange={(e) => setOpt({ retakes: e.target.checked })} /> Câu nói lại: giữ lần nói sau cùng
        </label>
        <p className="hint" style={{ marginBottom: 0 }}>
          Giữ {String(opts.pad).replace('.', ',')} giây quanh lời nói khi cắt khoảng lặng cho tự nhiên. Có thể Hoàn tác (Ctrl+Z) sau khi chạy.
        </p>
      </details>
      {log && (
        <div className="cleanup-log" data-testid="cleanup-log">
          <div className="row small" style={{ marginBottom: 4 }}>
            <ListChecks size={13} />
            <b>Nhật ký tối ưu</b>
            <span className="grow" />
            <span className="muted">{new Date(log.at).toLocaleString('vi-VN')}</span>
          </div>
          <div className="small" style={{ marginBottom: 6 }} data-testid="cleanup-summary">
            Đã cắt {log.cuts.length} đoạn, bớt {log.removed.toFixed(1).replace('.', ',')} giây: {summarize(log.cuts)}. Nguồn: {log.source}.
          </div>
          <div className="cleanup-rows">
            {log.cuts.map((c, i) => (
              <button
                key={i}
                className={`cleanup-row r-${c.reason}`}
                data-testid="cleanup-row"
                data-reason={c.reason}
                title="Bấm để nhảy tới chỗ đã cắt"
                onClick={() => {
                  const t = sourceToTimeline(useEditor.getState().doc, c.end);
                  if (t !== null) engine.seek(t);
                }}
              >
                <span className="t">
                  {formatTime(c.start)}–{formatTime(c.end)}
                </span>
                <span className="tag">{REASON_LABEL[c.reason]}</span>
                <span className="d">{(c.end - c.start).toFixed(1).replace('.', ',')}s</span>
                {c.text && <span className="txt">“{c.text}”</span>}
                {c.by === 'gemini' && <span className="by">AI</span>}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
