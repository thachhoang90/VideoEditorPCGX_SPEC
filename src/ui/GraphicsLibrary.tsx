// 2.4 B/C — left panel "Đồ họa": style kits, the template library (groups,
// search with or without Vietnamese marks, thumbnails rendered by the
// runtime) and the user's fonts. A card: click = add at the playhead, drag =
// drop on the "Đồ họa" lane. Desktop export draws graphics; the web version
// only previews them.
import { useMemo, useState } from 'react';
import { Check, Palette, Search, X } from 'lucide-react';
import { TEMPLATE_PROBLEMS } from '../graphics/model';
import { libraryGroups, type LibraryEntry } from '../graphics/library';
import { DEFAULT_THEME, type StyleKit } from '../graphics/theme';
import { kitOf, kitsFor } from '../graphics/styleKit';
import { thumbUrl } from '../graphics/thumbs';
import { addGraphicAt, GRAPHIC_DND_TYPE } from '../state/graphicActions';
import { applyStyleKit } from '../state/kitActions';
import { usePlayback } from '../state/playback';
import { useEditor } from '../state/store';
import { isElectron } from '../platform/electron';
import { MyFonts } from './MyFonts';
import { PlanFileButtons } from './PlanFileButtons';

function Swatches({ kit }: { kit: StyleKit | null }) {
  const t = kit?.theme ?? DEFAULT_THEME;
  return (
    <span className="kit-swatches" aria-hidden>
      {[t.bg, t.card, t.accent, t.accent2].map((c, i) => (
        <i key={i} style={{ background: c }} />
      ))}
    </span>
  );
}

function KitPicker() {
  const current = useEditor((s) => s.doc.styleKit ?? null);
  const learnedStyle = useEditor((s) => s.doc.learnedStyle);
  const kits: Array<StyleKit | null> = [...kitsFor({ learnedStyle }), null];
  return (
    <div className="kit-picker" data-testid="kit-picker">
      <div className="sub-title">
        <Palette size={13} /> Bộ phong cách
      </div>
      <div className="kit-cards">
        {kits.map((k) => {
          const id = k?.id ?? null;
          const on = current === id;
          return (
            <button
              key={id ?? 'none'}
              className={`kit-card${on ? ' on' : ''}`}
              aria-pressed={on}
              title={k?.description ?? 'Giao diện mặc định của đồ họa (như bản 2.4 B).'}
              onClick={() => applyStyleKit(id)}
              data-testid={`kit-${id ?? 'none'}`}
            >
              <Swatches kit={k} />
              <span className="kit-name">{k?.name ?? 'Mặc định'}</span>
              {on && <Check size={13} className="kit-check" />}
            </button>
          );
        })}
      </div>
      <p className="hint">Đổi bộ: mọi đồ họa, kiểu phụ đề và chuyển cảnh ở điểm cắt đổi theo. Ctrl+Z một lần để về như cũ.</p>
    </div>
  );
}

function Card({ e, prefix, disabled }: { e: LibraryEntry; prefix: string; disabled: boolean }) {
  const url = thumbUrl(e.key);
  const add = () => addGraphicAt(e.templateId, e.presetId, usePlayback.getState().time);
  const drag = (ev: React.DragEvent) => {
    ev.dataTransfer.setData(GRAPHIC_DND_TYPE, JSON.stringify({ templateId: e.templateId, presetId: e.presetId }));
    ev.dataTransfer.effectAllowed = 'copy';
  };
  const tip = e.presetId ? `${e.templateName} — ${e.name}. ${e.description}` : e.description;
  return (
    <button className="tpl-card" draggable={!disabled} onDragStart={drag} onClick={add} disabled={disabled} title={tip} data-testid={`${prefix}${e.presetId ? `${e.templateId}-${e.presetId}` : e.templateId}`}>
      {url ? <img className="tpl-thumb" src={url} alt="" loading="lazy" decoding="async" draggable={false} /> : <span className="tpl-thumb empty" />}
      <span className="tpl-label">{e.name}</span>
    </button>
  );
}

export function GraphicsLibrary() {
  const hasSource = useEditor((s) => !!s.doc.source);
  const kit = useEditor((s) => kitOf(s.doc));
  const [q, setQ] = useState('');
  const groups = useMemo(() => libraryGroups(q, kit), [q, kit]);
  const count = groups.filter((g) => g.id !== 'kit').reduce((n, g) => n + g.entries.length, 0);
  return (
    <div className="graphics-library" data-testid="graphics-library">
      <p className="hint" style={{ marginTop: 0 }}>
        Bấm để thêm tại kim phát, hoặc kéo thả xuống làn <b>Đồ họa</b>. Chỉnh chữ, màu, hoạt ảnh ở cột Thuộc tính.
        {!isElectron() && ' Bản web chỉ xem trước đồ họa; xuất video có đồ họa cần bản Windows.'}
      </p>
      <KitPicker />
      <PlanFileButtons />
      <MyFonts />
      <div className="tpl-search">
        <Search size={13} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tìm mẫu: tiêu đề, giá, chat, biểu đồ…" aria-label="Tìm mẫu đồ họa" data-testid="tpl-search" />
        {q && (
          <button className="icon-btn" onClick={() => setQ('')} title="Xóa tìm kiếm" aria-label="Xóa tìm kiếm">
            <X size={13} />
          </button>
        )}
      </div>
      {!hasSource && <p className="hint">Nạp video trước để thêm đồ họa.</p>}
      {groups.map((g) => (
        <section key={g.id} className={`tpl-group${g.id === 'kit' ? ' kit' : ''}`} data-testid={`tpl-group-${g.id}`}>
          <div className="sub-title">
            {g.name} <span className="hint">({g.entries.length})</span>
          </div>
          <div className="tpl-cards">
            {g.entries.map((e) => (
              <Card key={e.key} e={e} prefix={g.id === 'kit' ? 'kit-tpl-' : 'tpl-'} disabled={!hasSource} />
            ))}
          </div>
        </section>
      ))}
      {!count && (
        <p className="hint" data-testid="tpl-none">
          Không có mẫu nào khớp "{q}".
        </p>
      )}
      {TEMPLATE_PROBLEMS.length > 0 && (
        <div className="hint warn" data-testid="tpl-problems">
          Mẫu bị bỏ qua vì sai định dạng: {TEMPLATE_PROBLEMS.map((p) => `${p.templateId}: ${p.message}`).join('; ')}
        </div>
      )}
    </div>
  );
}
