import { X } from 'lucide-react';
import { dismissToast, useEditor } from '../state/store';
import { useTooltip } from './tooltip';

export function Overlays() {
  const tasks = useEditor((s) => s.tasks);
  const toasts = useEditor((s) => s.toasts);
  const tip = useTooltip((s) => s.tip);
  return (
    <>
      {tasks.length > 0 && (
        <div className="tasks" data-testid="tasks">
          {tasks.map((t) => (
            <div className="task" key={t.id}>
              <div className="row">
                <span className="grow" style={{ fontWeight: 600 }}>
                  {t.label}
                </span>
                {t.progress !== null && <span className="muted small">{Math.round(t.progress * 100)}%</span>}
                {t.cancel && (
                  <button className="btn" style={{ height: 24 }} onClick={() => t.cancel?.()}>
                    Hủy
                  </button>
                )}
              </div>
              {t.detail && <div className="muted small">{t.detail}</div>}
              <div className={`progress ${t.progress === null ? 'indeterminate' : ''}`}>
                <div style={{ width: `${Math.round((t.progress ?? 0) * 100)}%` }} />
              </div>
            </div>
          ))}
        </div>
      )}
      <div className="toasts">
        {toasts.map((t) => (
          <div className={`toast ${t.kind}`} key={t.id} data-testid={`toast-${t.kind}`}>
            <div className="row" style={{ alignItems: 'flex-start' }}>
              <div className="grow">{t.text}</div>
              <button className="btn ghost icon" style={{ height: 20, width: 20 }} onClick={() => dismissToast(t.id)}>
                <X size={14} />
              </button>
            </div>
            {t.detail && <div className="detail">{t.detail}</div>}
          </div>
        ))}
      </div>
      {tip && (
        <div className="tooltip" style={{ left: tip.x + 12, top: tip.y + 14 }}>
          {tip.text}
        </div>
      )}
    </>
  );
}
