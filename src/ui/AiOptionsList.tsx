import { useEffect, useRef } from 'react';
import { ListChecks } from 'lucide-react';
import { useEditor } from '../state/store';
import { loadAiOption } from '../state/aiActions';

export function AiOptionsList() {
  const options = useEditor((s) => s.doc.aiOptions);
  const active = useEditor((s) => s.doc.activeAiOptionId);
  const ref = useRef<HTMLDivElement>(null);
  // Bring a fresh list of options into view (the left column scrolls).
  useEffect(() => {
    if (options.length) ref.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [options]);
  if (!options.length) return null;
  return (
    <div className="section" data-testid="ai-options" ref={ref}>
      <h3>
        <ListChecks size={14} /> Phương án AI
      </h3>
      {options.map((o) => (
        <div
          key={o.id}
          className={`option ${o.id === active ? 'active' : ''}`}
          onClick={() => loadAiOption(o.id)}
          data-testid="ai-option"
          title="Bấm để nạp phương án này lên timeline"
        >
          <div className="title">{o.title}</div>
          {o.hook && <div className="hook">“{o.hook}”</div>}
          <div className="meta">
            <span>
              Điểm <span className="score">{o.score}</span>
            </span>
            <span>{o.duration.toFixed(1).replace('.', ',')} giây</span>
            <span>{o.segments.length} đoạn</span>
          </div>
          {o.reason && <div className="hint" style={{ marginTop: 4 }}>{o.reason}</div>}
        </div>
      ))}
    </div>
  );
}
