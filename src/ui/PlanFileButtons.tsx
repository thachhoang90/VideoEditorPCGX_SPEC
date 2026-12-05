// 2.4 E — "Kế hoạch đồ họa" file buttons: export the project's graphics as
// .graphics.json, import one (checked and clamped, one undo step).
import { useRef } from 'react';
import { Download, Upload } from 'lucide-react';
import { useEditor } from '../state/store';
import { exportGraphicsPlan, importGraphicsPlan } from '../state/planActions';

export function PlanFileButtons({ prefix = '' }: { prefix?: string }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const hasSource = useEditor((s) => !!s.doc.source);
  const count = useEditor((s) => s.doc.tracks.find((t) => t.kind === 'graphic')?.clips.length ?? 0);
  return (
    <div className="plan-files" data-testid={`${prefix}plan-files`}>
      <div className="row wrap">
        <button className="btn small" disabled={!count} onClick={() => void exportGraphicsPlan()} title="Lưu các đồ họa, tiếng vào của chúng và từ nhấn phụ đề ra file .graphics.json để dùng lại cho video khác" data-testid={`${prefix}plan-export`}>
          <Download size={13} /> Xuất kế hoạch đồ họa
        </button>
        <button className="btn small" disabled={!hasSource} onClick={() => fileRef.current?.click()} title="Mở file .graphics.json: app kiểm tra mẫu, tham số, thời gian rồi đặt đồ họa lên timeline (một bước Hoàn tác)" data-testid={`${prefix}plan-import`}>
          <Upload size={13} /> Nhập kế hoạch đồ họa
        </button>
      </div>
      <input
        ref={fileRef}
        type="file"
        accept=".json,application/json"
        style={{ display: 'none' }}
        data-testid={`${prefix}plan-file`}
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void importGraphicsPlan(f);
        }}
      />
    </div>
  );
}
