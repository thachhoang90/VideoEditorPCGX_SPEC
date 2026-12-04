// 2.4 B — properties of graphics ("Đồ họa" lane). The form is generated from
// the template's schema.json: one section per "group", one field per
// parameter (rich text with a format toolbar, number slider, colour, choice,
// on/off, font picker). Several selected graphics of the same template are
// edited together.
import { useEffect, useRef, useState } from 'react';
import { Bold, Italic, Highlighter, Strikethrough, Trash, BringToFront, SendToBack, Sparkles, Baseline, AArrowUp, ScanFace } from 'lucide-react';
import { useEditor, type Selection } from '../state/store';
import { items, shiftImageRows } from '../core/tracks';
import type { GraphicClip, GraphicParamValue } from '../core/types';
import { docTheme, paramVisible, resolveParams, templateById } from '../graphics/model';
import type { ParamSpec } from '../graphics/types';
import { applyGraphicPreset, avoidFaces, canAvoidFaces, setGraphicParams, setGraphicTiming } from '../state/graphicActions';
import { deleteSelected } from './editActions';
import { PropSection, TimeField } from './fields';
import { FontPicker } from './FontPicker';
import { pickerGroups } from '../fonts/library';
import { isElectron } from '../platform/electron';

export function GraphicEditor({ sel }: { sel: Selection }) {
  const doc = useEditor((s) => s.doc);
  const list = items(doc, 'graphic').filter((c) => sel.ids.includes(c.id));
  if (!list.length) return <div className="hint">Không còn đồ họa nào được chọn.</div>;
  const c0 = list[0];
  const def = templateById(c0.templateId);
  const sameTpl = list.every((c) => c.templateId === c0.templateId);
  const ids = list.filter((c) => c.templateId === c0.templateId).map((c) => c.id);
  const multi = list.length > 1;
  if (!def) {
    return (
      <div className="hint warn" data-testid="graphic-editor">
        Mẫu "{c0.templateId}" không có trong bản app này (dự án làm ở bản mới hơn?). Đồ họa vẫn giữ nguyên trong file dự án.
      </div>
    );
  }
  const values = resolveParams(def, c0.params, docTheme(doc));
  const groups: Array<{ name: string; specs: ParamSpec[] }> = [];
  for (const spec of def.schema.params) {
    const name = spec.group ?? 'Khác';
    let g = groups.find((x) => x.name === name);
    if (!g) groups.push((g = { name, specs: [] }));
    g.specs.push(spec);
  }
  const label = (key: string) => (def.schema.params.find((p) => p.key === key)?.label ?? key).replace(/\s*\(.*\)\s*$/, '');
  const set = (key: string, v: GraphicParamValue, live = false) => setGraphicParams(ids, { [key]: v }, `Đổi "${label(key)}"`, live);
  const layer = (delta: 1 | -1) => useEditor.getState().commit(delta > 0 ? 'Đưa đồ họa lên lớp trên' : 'Đưa đồ họa xuống lớp dưới', (d) => shiftImageRows(d, ids, delta, 'graphic'));
  return (
    <div data-testid="graphic-editor">
      <div className="row small wrap" style={{ marginBottom: 8 }}>
        <span className="sel-badge">
          <Sparkles size={12} /> {multi ? `${list.length} đồ họa` : def.meta.name}
        </span>
        {!sameTpl && <span className="hint">Chỉ chỉnh các mục cùng mẫu "{def.meta.name}".</span>}
      </div>
      {!isElectron() && <p className="hint">Bản web: xem trước được, nhưng video xuất ra sẽ không có đồ họa. Dùng bản Windows để xuất.</p>}
      {(def.meta.presets?.length ?? 0) > 0 && (
        <div className="field">
          <span className="field-label">Kiểu có sẵn (giữ vị trí)</span>
          <div className="row wrap">
            {def.meta.presets!.map((p) => (
              <button key={p.id} className="chip" onClick={() => applyGraphicPreset(ids, p.id)} data-testid={`gpreset-${p.id}`}>
                {p.name}
              </button>
            ))}
          </div>
        </div>
      )}
      {!multi && (
        <div className="row">
          <TimeField label="Bắt đầu" value={c0.start} fps={30} onCommit={(v) => setGraphicTiming(c0.id, { start: Math.max(0, v) })} />
          <TimeField label="Dài" value={c0.duration} fps={30} onCommit={(v) => setGraphicTiming(c0.id, { duration: Math.max(0.2, Math.min(600, v)) })} testId="graphic-duration" />
        </div>
      )}
      {groups.map((g) => {
        const visible = g.specs.filter((s) => paramVisible(s, values));
        if (!visible.length) return null;
        return (
          <PropSection key={g.name} title={g.name} testId={`gsec-${g.name}`}>
            {visible.map((spec) => (
              <ParamField key={spec.key} spec={spec} value={values[spec.key]} own={c0.params[spec.key]} onChange={(v, live) => set(spec.key, v, live)} itemKey={ids.join()} />
            ))}
            {g.name === 'Vị trí' && canAvoidFaces(c0) && (
              <button className="btn small" onClick={() => void avoidFaces(ids)} title="Nhận diện mặt ở khung đang xem rồi dời đồ họa lên hoặc xuống để không che mặt (Ctrl+Z để đặt lại)" data-testid="avoid-face">
                <ScanFace size={13} /> Tránh mặt
              </button>
            )}
          </PropSection>
        );
      })}
      <div className="row wrap" style={{ marginTop: 8 }}>
        <button className="btn small" onClick={() => layer(1)} title="Đưa lên lớp trên">
          <BringToFront size={13} /> Lên lớp
        </button>
        <button className="btn small" onClick={() => layer(-1)} title="Đưa xuống lớp dưới">
          <SendToBack size={13} /> Xuống lớp
        </button>
        <button className="btn small" onClick={deleteSelected}>
          <Trash size={13} /> Xóa
        </button>
      </div>
    </div>
  );
}

function ParamField({ spec, value, own, onChange, itemKey }: { spec: ParamSpec; value: GraphicParamValue; own?: GraphicParamValue; onChange: (v: GraphicParamValue, live?: boolean) => void; itemKey: string }) {
  const tid = `gp-${spec.key}`;
  // 2.4 C: a theme-linked colour / font follows the style kit until the user sets one
  const follows = !!spec.theme && (own === undefined || own === '');
  const themeTag = spec.theme ? (
    follows ? (
      <span className="hint small" data-testid={`${tid}-theme`}>
        (theo bộ phong cách)
      </span>
    ) : (
      <button className="btn ghost tiny" title="Bỏ màu / font riêng, dùng lại của bộ phong cách" onClick={() => onChange('')} data-testid={`${tid}-reset`}>
        Theo bộ
      </button>
    )
  ) : null;
  switch (spec.type) {
    case 'richtext':
    case 'text':
      return <RichTextField spec={spec} value={String(value ?? '')} onCommit={(v) => onChange(v)} itemKey={itemKey} rich={spec.type === 'richtext'} />;
    case 'list':
      return <RichTextField spec={spec} value={String(value ?? '')} onCommit={(v) => onChange(v)} itemKey={itemKey} rich list />;
    case 'number': {
      const n = Number(value);
      const shown = Math.round(n * 1000) / 1000;
      return (
        <div className="field" title={spec.help}>
          <span className="field-label">
            {spec.label}: {String(shown).replace('.', ',')}
            {spec.unit ? ` ${spec.unit}` : ''}
          </span>
          <input
            type="range"
            min={spec.min}
            max={spec.max}
            step={spec.step ?? 1}
            value={n}
            data-testid={tid}
            onPointerDown={() => useEditor.getState().beginGesture()}
            onPointerUp={() => useEditor.getState().endGesture(`Đổi "${spec.label}"`)}
            onKeyDown={() => useEditor.getState().beginGesture()}
            onKeyUp={() => useEditor.getState().endGesture(`Đổi "${spec.label}"`)}
            onBlur={() => useEditor.getState().endGesture(`Đổi "${spec.label}"`)}
            onChange={(e) => {
              if (!useEditor.getState().gestureBase) useEditor.getState().beginGesture();
              onChange(Number(e.target.value), true);
            }}
          />
        </div>
      );
    }
    case 'color':
      return (
        <label className="row small field" title={spec.help}>
          <input
            type="color"
            value={String(value)}
            data-testid={tid}
            onChange={(e) => {
              if (!useEditor.getState().gestureBase) useEditor.getState().beginGesture();
              onChange(e.target.value, true);
            }}
            onBlur={() => useEditor.getState().endGesture(`Đổi "${spec.label}"`)}
            style={{ width: 34, height: 24, padding: 0, border: 'none', background: 'none' }}
          />
          {spec.label} {themeTag}
        </label>
      );
    case 'bool':
      return (
        <label className="row small field" title={spec.help}>
          <input type="checkbox" checked={value === true} onChange={(e) => onChange(e.target.checked)} data-testid={tid} /> {spec.label}
        </label>
      );
    case 'select':
      return (
        <div className="field" title={spec.help}>
          <span className="field-label">{spec.label}</span>
          <select value={String(value)} onChange={(e) => onChange(e.target.value)} data-testid={tid}>
            {spec.options?.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
      );
    case 'font':
      return (
        <>
          <FontPicker value={String(value || 'Be Vietnam Pro')} onChange={(f) => onChange(f)} testId={tid} label={spec.label} />
          {themeTag && <div className="row small">{themeTag}</div>}
        </>
      );
  }
}

/** Text with a toolbar that wraps the selected words in markup ([b], [i], [hl], [del], [c=…], [s=…], [f=…]). */
function RichTextField({ spec, value, onCommit, itemKey, rich, list }: { spec: ParamSpec; value: string; onCommit: (v: string) => void; itemKey: string; rich: boolean; list?: boolean }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [color, setColor] = useState('#F2E36B');
  const [font, setFont] = useState('Playfair Display');
  useEffect(() => {
    const onEdit = (e: Event) => {
      if ((e as CustomEvent).detail && ref.current) {
        ref.current.focus();
        ref.current.select();
      }
    };
    window.addEventListener('pcgx:edit-graphic', onEdit);
    return () => window.removeEventListener('pcgx:edit-graphic', onEdit);
  }, []);
  const wrap = (open: string, close: string) => {
    const ta = ref.current;
    if (!ta) return;
    const a = ta.selectionStart;
    const b = ta.selectionEnd;
    if (a === b) return;
    const v = ta.value;
    const next = v.slice(0, a) + open + v.slice(a, b) + close + v.slice(b);
    ta.value = next;
    ta.setSelectionRange(a + open.length, b + open.length);
    onCommit(next);
  };
  const families = pickerGroups().flatMap((g) => g.families);
  return (
    <div className="field" title={spec.help}>
      <span className="field-label">{spec.label}</span>
      {rich && (
        <div className="rt-toolbar row wrap" onMouseDown={(e) => e.preventDefault()}>
          <button className="btn ghost icon tiny" title="Đậm: [b]…[/b]" onClick={() => wrap('[b]', '[/b]')}>
            <Bold size={13} />
          </button>
          <button className="btn ghost icon tiny" title="Nghiêng: [i]…[/i]" onClick={() => wrap('[i]', '[/i]')}>
            <Italic size={13} />
          </button>
          <button className="btn ghost icon tiny" title="Hộp đánh dấu: [hl]…[/hl]" onClick={() => wrap('[hl]', '[/hl]')} data-testid="rt-hl">
            <Highlighter size={13} />
          </button>
          <button className="btn ghost icon tiny" title="Gạch ngang: [del]…[/del]" onClick={() => wrap('[del]', '[/del]')}>
            <Strikethrough size={13} />
          </button>
          <button className="btn ghost icon tiny" title="Chữ to hơn: [s=1.5]…[/s]" onClick={() => wrap('[s=1.5]', '[/s]')}>
            <AArrowUp size={13} />
          </button>
          <input type="color" value={color} onChange={(e) => setColor(e.target.value)} title="Màu cho nút bên cạnh" style={{ width: 24, height: 20, padding: 0, border: 'none', background: 'none' }} />
          <button className="btn ghost icon tiny" title="Tô màu: [c=#màu]…[/c]" onClick={() => wrap(`[c=${color}]`, '[/c]')}>
            <Baseline size={13} />
          </button>
          <select value={font} onChange={(e) => setFont(e.target.value)} title="Font cho đoạn chữ đang bôi đen">
            {families.map((f) => (
              <option key={f}>{f}</option>
            ))}
          </select>
          <button className="btn ghost tiny" title="Đổi font đoạn đang bôi đen: [f=Font]…[/f]" onClick={() => wrap(`[f=${font}]`, '[/f]')}>
            Font
          </button>
        </div>
      )}
      <textarea ref={ref} rows={list ? Math.min(8, Math.max(3, value.split('\n').length + 1)) : 3} defaultValue={value} key={itemKey + value} onBlur={(e) => e.target.value !== value && onCommit(e.target.value)} data-testid={`gp-${spec.key}`} />
      {list && <span className="hint small">Mỗi dòng một mục{spec.fields?.length ? `: ${spec.fields.join(' | ')}` : ''}. Ngăn các phần bằng dấu |.</span>}
      {rich && !list && <span className="hint small">Bôi đen chữ rồi bấm nút để định dạng từng đoạn.</span>}
    </div>
  );
}

export type { GraphicClip };
