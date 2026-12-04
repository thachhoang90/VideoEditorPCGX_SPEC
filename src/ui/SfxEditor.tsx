// 2.4 D — properties of the selected sound effects: kind, variant, length,
// brightness (generated sounds), volume, the graphic it follows.
import { ChevronLeft, ChevronRight, Dices, Link2Off, Play, Trash, Volume2 } from 'lucide-react';
import { genSound, MAX_SFX_SEED, SFX_INFO, SFX_KINDS, soundLabel, withSound } from '../core/sfx';
import { items, updateItems } from '../core/tracks';
import type { GenSound, SfxClip, SfxKind } from '../core/types';
import { graphicLabel } from '../graphics/model';
import { listen } from '../state/soundActions';
import { useEditor, type Selection } from '../state/store';
import { deleteSelected } from './editActions';
import { PropSection, SliderField } from './fields';

const fmt = (v: number, d = 2) => v.toFixed(d).replace('.', ',');

export function SfxEditor({ sel }: { sel: Selection }) {
  const st = useEditor.getState;
  const doc = useEditor((s) => s.doc);
  const list = items(doc, 'sfx').filter((c) => sel.ids.includes(c.id));
  if (!list.length) return <div className="hint">Không còn mục nào được chọn.</div>;
  const c0 = list[0];
  const multi = list.length > 1;
  const gen = 'gen' in c0.sound ? c0.sound : null;
  const upd = (fn: Partial<SfxClip> | ((c: SfxClip) => SfxClip), live: boolean, label: string) =>
    live ? st().liveUpdate((d) => updateItems(d, 'sfx', sel.ids, fn)) : st().commit(multi ? `${label} (${list.length} tiếng)` : label, (d) => updateItems(d, 'sfx', sel.ids, fn));
  /** New generated sound for the clip(s) of the same kind (others keep theirs). */
  const setGen = (patch: Partial<GenSound>, live: boolean, label: string) =>
    upd((c) => ('gen' in c.sound ? withSound(c, genSound(patch.gen ?? c.sound.gen, { ...c.sound, ...patch, len: patch.gen && !patch.len ? SFX_INFO[patch.gen].len : patch.len ?? c.sound.len })) : c), live, label);
  const g = c0.graphicId ? items(doc, 'graphic').find((x) => x.id === c0.graphicId) : undefined;
  return (
    <div data-testid="sfx-editor">
      <div className="row small" style={{ marginBottom: 8 }}>
        <span className="sel-badge">
          <Volume2 size={12} /> {multi ? `${list.length} tiếng hiệu ứng` : soundLabel(c0.sound)}
        </span>
        <div className="grow" />
        {!multi && (
          <button className="btn ghost small" onClick={() => void listen(c0.sound, c0.volume)} title="Nghe thử cả tiếng" data-testid="sfx-listen">
            <Play size={13} /> Nghe
          </button>
        )}
      </div>
      {gen && !multi && (
        <PropSection title="Tiếng" testId="sec-sfx-sound">
          <div className="field">
            <span className="field-label">Loại tiếng</span>
            <select value={gen.gen} onChange={(e) => setGen({ gen: e.target.value as SfxKind }, false, 'Đổi loại tiếng')} data-testid="sfx-kind">
              {SFX_KINDS.map((k) => (
                <option key={k} value={k}>
                  {SFX_INFO[k].label}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <span className="field-label">Biến thể</span>
            <span className="row" style={{ gap: 4 }}>
              <button className="btn ghost icon tiny" onClick={() => setGen({ seed: gen.seed <= 1 ? MAX_SFX_SEED : gen.seed - 1 }, false, 'Đổi biến thể')} aria-label="Biến thể trước">
                <ChevronLeft size={13} />
              </button>
              <span data-testid="sfx-variant" style={{ minWidth: 34, textAlign: 'center' }}>
                {gen.seed}
              </span>
              <button className="btn ghost icon tiny" onClick={() => setGen({ seed: gen.seed >= MAX_SFX_SEED ? 1 : gen.seed + 1 }, false, 'Đổi biến thể')} aria-label="Biến thể sau" data-testid="sfx-variant-next">
                <ChevronRight size={13} />
              </button>
              <button className="btn ghost small" onClick={() => setGen({ seed: 1 + Math.floor(Math.random() * MAX_SFX_SEED) }, false, 'Đổi biến thể')} title="Biến thể ngẫu nhiên">
                <Dices size={13} /> Ngẫu nhiên
              </button>
            </span>
          </div>
          <SliderField
            label={`Độ dài: ${fmt(gen.len)} giây`}
            min={SFX_INFO[gen.gen].minLen}
            max={SFX_INFO[gen.gen].maxLen}
            step={0.01}
            value={gen.len}
            onLive={(v) => setGen({ len: v }, true, 'Đổi độ dài tiếng')}
            commitLabel="Đổi độ dài tiếng"
            testId="sfx-len"
          />
          <SliderField
            label={`Độ sáng: ${Math.round(gen.bright * 100)}% (${gen.bright < 0.35 ? 'trầm' : gen.bright > 0.65 ? 'sáng, cao' : 'vừa'})`}
            min={0}
            max={1}
            step={0.01}
            value={gen.bright}
            onLive={(v) => setGen({ bright: v }, true, 'Đổi độ sáng tiếng')}
            commitLabel="Đổi độ sáng tiếng"
            testId="sfx-bright"
          />
          <p className="hint">{SFX_INFO[gen.gen].hint}. Cùng thông số luôn ra cùng một tiếng (xem trước = file xuất).</p>
        </PropSection>
      )}
      <SliderField
        label={`Âm lượng: ${list.every((c) => c.volume === c0.volume) ? `${Math.round(c0.volume * 100)}%` : 'khác nhau'}`}
        min={0}
        max={2}
        step={0.01}
        value={c0.volume}
        onLive={(v) => upd({ volume: v }, true, 'Đổi âm lượng tiếng')}
        commitLabel="Đổi âm lượng tiếng"
        testId="sfx-volume"
      />
      {!multi && (
        <div className="hint" data-testid="sfx-info">
          Bắt đầu {fmt(c0.start)} s · dài {fmt(c0.duration)} s{c0.offset > 0 ? ` · bỏ ${fmt(c0.offset)} s đầu` : ''}
        </div>
      )}
      {c0.graphicId && !multi && (
        <div className="banner info sfx-follow" data-testid="sfx-follow">
          {g ? (
            <>
              Đi theo đồ họa <b>{graphicLabel(g)}</b> (lúc {c0.at === 'out' ? 'ẩn đi' : 'hiện ra'}): kéo / cắt đồ họa thì tiếng đi theo, xóa đồ họa thì xóa tiếng.
            </>
          ) : (
            'Đồ họa gắn với tiếng này không còn.'
          )}{' '}
          <button className="btn small" onClick={() => upd((c) => ({ ...c, graphicId: undefined, at: undefined }), false, 'Tách tiếng khỏi đồ họa')} data-testid="sfx-unlink">
            <Link2Off size={13} /> Tách khỏi đồ họa
          </button>
        </div>
      )}
      <button className="btn" onClick={deleteSelected} style={{ marginTop: 8 }}>
        <Trash size={14} /> Xóa
      </button>
    </div>
  );
}
