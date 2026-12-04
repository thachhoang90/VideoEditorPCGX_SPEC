// 2.4 B — left panel "Đồ họa": the template library. Each template and each of
// its presets is a card: click = add at the playhead, drag = drop on the
// timeline. Desktop export draws them; the web version only previews them.
import { Sparkles, Plus } from 'lucide-react';
import { TEMPLATES, TEMPLATE_PROBLEMS } from '../graphics/model';
import { addGraphicAt, GRAPHIC_DND_TYPE } from '../state/graphicActions';
import { usePlayback } from '../state/playback';
import { useEditor } from '../state/store';
import { isElectron } from '../platform/electron';

export function GraphicsLibrary() {
  const hasSource = useEditor((s) => !!s.doc.source);
  const add = (templateId: string, presetId?: string) => addGraphicAt(templateId, presetId, usePlayback.getState().time);
  const drag = (e: React.DragEvent, templateId: string, presetId?: string) => {
    e.dataTransfer.setData(GRAPHIC_DND_TYPE, JSON.stringify({ templateId, presetId }));
    e.dataTransfer.effectAllowed = 'copy';
  };
  return (
    <div className="graphics-library" data-testid="graphics-library">
      <p className="hint" style={{ marginTop: 0 }}>
        Bấm để thêm tại kim phát, hoặc kéo thả xuống làn <b>Đồ họa</b>. Chỉnh chữ, font, hiệu ứng, hoạt ảnh ở cột Thuộc tính.
        {!isElectron() && ' Bản web chỉ xem trước đồ họa; xuất video có đồ họa cần bản Windows.'}
      </p>
      {TEMPLATES.map((t) => (
        <div key={t.id} className="tpl-group">
          <div className="sub-title">
            <Sparkles size={13} /> {t.meta.name}
            {t.meta.group !== t.meta.name && <span className="hint">— {t.meta.group}</span>}
          </div>
          <div className="tpl-cards">
            <button className="tpl-card" draggable onDragStart={(e) => drag(e, t.id)} onClick={() => add(t.id)} disabled={!hasSource} title={t.meta.description} data-testid={`tpl-${t.id}`}>
              <Plus size={13} /> {t.meta.name} (trống)
            </button>
            {(t.meta.presets ?? []).map((p) => (
              <button key={p.id} className="tpl-card" draggable onDragStart={(e) => drag(e, t.id, p.id)} onClick={() => add(t.id, p.id)} disabled={!hasSource} data-testid={`tpl-${t.id}-${p.id}`}>
                {p.name}
              </button>
            ))}
          </div>
        </div>
      ))}
      {TEMPLATE_PROBLEMS.length > 0 && (
        <div className="hint warn" data-testid="tpl-problems">
          Mẫu bị bỏ qua vì sai định dạng: {TEMPLATE_PROBLEMS.map((p) => `${p.templateId}: ${p.message}`).join('; ')}
        </div>
      )}
      {!hasSource && <p className="hint">Nạp video trước để thêm đồ họa.</p>}
    </div>
  );
}
