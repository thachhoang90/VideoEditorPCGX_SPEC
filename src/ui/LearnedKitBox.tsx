// 2.4 E.3 — the style kit learnt from the reference video (.style.json v3):
// palette, fonts, subtitle preset, templates, density, sound effects, and the
// two ways to use it: change the look only, or change the look and let the AI
// director place graphics with the kit's templates and density.
import { Clapperboard, Palette } from 'lucide-react';
import { mockMode } from '../ai/mock';
import type { StyleFormula } from '../core/styleMath';
import { DENSITY_TEXT, kitFromFormula, LEARNED_KIT_ID, PRESET_LABEL, templateName } from '../graphics/styleKit';
import { applyStyleKit } from '../state/kitActions';
import { DIRECTOR_TASK, directorAvailable, runGraphicsDirector } from '../state/directorActions';
import { closeStyleLearn } from '../state/styleActions';
import { useEditor } from '../state/store';
import { useSettings } from '../storage/settings';

const pct = (v: number) => `${Math.round(v * 100)}%`;
const ROLE_LABEL: Array<[keyof NonNullable<StyleFormula['kit']>['colors'], string]> = [
  ['bg', 'Nền'],
  ['card', 'Thẻ'],
  ['cardText', 'Chữ trên thẻ'],
  ['accent', 'Nhấn'],
  ['accent2', 'Nhấn 2'],
];

/** Apply the learnt kit (one undo step); with the director: kit + graphics draft in one step. */
export async function applyLearnedKit(withDirector: boolean, fromDialog: boolean): Promise<void> {
  const f = useEditor.getState().doc.learnedStyle?.formula;
  const k = f?.kit;
  if (!f || !k) return;
  if (!withDirector) {
    applyStyleKit(LEARNED_KIT_ID);
    return;
  }
  if (fromDialog) closeStyleLearn();
  const density = k.density.sampled && k.density.withGraphics ? k.density.level : useSettings.getState().settings.directorDensity;
  await runGraphicsDirector({ kitId: LEARNED_KIT_ID, density });
}

export function LearnedKitBox({ testPrefix, fromDialog = false }: { testPrefix: string; fromDialog?: boolean }) {
  const formula = useEditor((s) => s.doc.learnedStyle?.formula);
  const ready = useEditor((s) => s.sourceStatus === 'ready' && !!s.doc.source);
  const busy = useEditor((s) => s.tasks.some((t) => t.label === DIRECTOR_TASK));
  const applied = useEditor((s) => s.doc.styleKit === LEARNED_KIT_ID);
  useSettings((s) => s.keys.gemini);
  const kit = kitFromFormula(formula);
  const k = formula?.kit;
  if (!kit || !k) return null;
  const avail = directorAvailable();
  const read = k.density.sampled > 0 && k.density.withGraphics > 0;
  const dirTip = !avail.ok ? avail.reason : !ready ? 'Nạp video trước.' : 'Đổi màu, font, kiểu phụ đề theo bộ rồi để AI đặt đồ họa theo mẫu hay dùng và mật độ của video mẫu (một bước Hoàn tác).';
  return (
    <div className="learned-kit" data-testid={`${testPrefix}-kit`}>
      <div className="field-label row" style={{ marginBottom: 2 }}>
        <Palette size={13} /> Bộ phong cách học được
      </div>
      {k.basedOn && (
        <div className="hint" style={{ margin: '0 0 4px' }} data-testid={`${testPrefix}-kit-near`}>
          Gần với bộ có sẵn "{k.basedOn.name}" (giống {pct(k.basedOn.similarity)}){k.reader ? ` · đọc khung: ${k.reader}` : ' · chỉ đo màu, chưa có AI đọc khung'}
        </div>
      )}
      <div className="learned-kit-roles" data-testid={`${testPrefix}-kit-colors`}>
        {ROLE_LABEL.map(([r, label]) => (
          <span key={r} className="learned-kit-role" title={`${label}: ${k.colors[r]}${k.snapped.includes(r) ? ' (AI gọi tên, mã màu đo được)' : ''}`}>
            <i style={{ background: k.colors[r] }} />
            {label}
          </span>
        ))}
      </div>
      <div className="learned-kit-palette" title="Các cụm màu đo được trên khung có đồ họa (rộng = chiếm nhiều)">
        {k.palette.map((p) => (
          <i key={p.hex} style={{ background: p.hex, flexGrow: Math.max(0.04, p.share) }} title={`${p.hex} · ${pct(p.share)}`} />
        ))}
      </div>
      <p className="hint" style={{ margin: '4px 0' }}>
        Tiêu đề <b style={{ fontFamily: `"${k.fonts.title}"`, fontStyle: k.fonts.titleItalic ? 'italic' : undefined }}>{k.fonts.title}</b>, chữ thường <b>{k.fonts.body}</b>; phụ đề {PRESET_LABEL[k.subtitlePreset].toLowerCase()}.{' '}
        {read ? (
          <>
            Hay dùng {k.templates.slice(0, 3).map((t) => `${templateName(t.id)} (${pct(t.share)})`).join(', ') || 'mẫu chưa rõ'}; ~{k.density.perMinute.toString().replace('.', ',')} đồ họa/phút (mật độ {DENSITY_TEXT[k.density.level]}).
          </>
        ) : (
          'Chưa biết mẫu và mật độ đồ họa (cần AI đọc khung hình).'
        )}{' '}
        {k.sfx.present ? 'Có tiếng hiệu ứng.' : 'Không có tiếng hiệu ứng.'}
      </p>
      <div className="row wrap" style={{ gap: 6 }}>
        <button className="btn small" onClick={() => void applyLearnedKit(false, fromDialog)} title="Đổi màu, font của mọi đồ họa và kiểu phụ đề theo bộ này (Hoàn tác được)" data-testid={`${testPrefix}-kit-theme`}>
          <Palette size={13} /> {applied ? 'Áp lại bộ phong cách' : 'Áp dụng bộ phong cách'}
        </button>
        <button className="btn small primary" disabled={!ready || busy || !avail.ok} onClick={() => void applyLearnedKit(true, fromDialog)} title={dirTip} data-testid={`${testPrefix}-kit-director`}>
          <Clapperboard size={13} /> Áp dụng + AI đạo diễn đồ họa{mockMode() ? ' (giả lập)' : ''}
        </button>
      </div>
    </div>
  );
}
