// "Chuyển Short bằng AI" button (wired in G3).
import { Sparkles } from 'lucide-react';

export function AiButton() {
  return (
    <div className="row">
      <button className="btn big ai" disabled title="Có ở giai đoạn G3">
        <Sparkles size={16} /> Chuyển Short bằng AI
      </button>
    </div>
  );
}
