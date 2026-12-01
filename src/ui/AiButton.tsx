import { Sparkles } from 'lucide-react';
import { useEditor, setDialog } from '../state/store';
import { useSettings } from '../storage/settings';
import { aiAvailable, runAiShort } from '../state/aiActions';
import { mockMode } from '../ai/mock';
import { hideTip, showTip } from './tooltip';

export function AiButton() {
  const ready = useEditor((s) => s.sourceStatus === 'ready');
  const busy = useEditor((s) => s.tasks.some((t) => t.label === 'Chuyển Short bằng AI'));
  useSettings((s) => s.keys.gemini); // re-render when the key changes
  const avail = aiAvailable();
  const disabled = !ready || !avail.ok || busy;
  const hint = !avail.ok ? avail.reason! : !ready ? 'Nạp video trước.' : '';
  return (
    <div
      className="row disabled-wrap"
      onMouseMove={(e) => hint && showTip(e, hint)}
      onMouseLeave={hideTip}
      onClick={() => {
        if (!avail.ok) setDialog('settings', true);
      }}
    >
      <button
        className="btn big ai"
        disabled={disabled}
        onClick={() => void runAiShort()}
        data-testid="ai-short"
        style={disabled ? { pointerEvents: 'none' } : undefined}
      >
        <Sparkles size={16} /> Chuyển Short bằng AI{mockMode() ? ' (giả lập)' : ''}
      </button>
    </div>
  );
}
