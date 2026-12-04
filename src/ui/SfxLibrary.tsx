// 2.4 D — "Tiếng hiệu ứng" in the "Âm thanh" tab: the generated sounds (listen,
// variants, click = add at the playhead, drag = drop on the lane), automatic
// sounds for graphics (switch, sound set, "Gắn tiếng cho mọi đồ họa") and the
// user's own sounds.
import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, FolderOpen, Play, Square, Trash2, Volume2, Wand2 } from 'lucide-react';
import { genSound, MAX_SFX_SEED, SFX_INFO, SFX_KINDS } from '../core/sfx';
import type { SfxKind, SfxSound } from '../core/types';
import { SFX_SETS, sfxSetById } from '../audio/sfxSets';
import { kitById } from '../graphics/theme';
import {
  addSfxAt,
  attachAllSounds,
  currentSfxSet,
  importSoundFiles,
  kitSuggestsSounds,
  listen,
  loadUserSounds,
  removeUserSound,
  setAutoSfx,
  setSfxSet,
  SFX_DND_TYPE,
  soundKey,
  useSfxListen,
  userSoundRef,
  useSounds,
} from '../state/soundActions';
import { usePlayback } from '../state/playback';
import { useEditor } from '../state/store';

function dragSound(ev: React.DragEvent, sound: SfxSound) {
  ev.dataTransfer.setData(SFX_DND_TYPE, JSON.stringify(sound));
  ev.dataTransfer.effectAllowed = 'copy';
}

function PlayBtn({ sound, testId }: { sound: SfxSound; testId: string }) {
  const on = useSfxListen((s) => s.key === soundKey(sound));
  return (
    <button className="btn ghost icon tiny" onClick={() => void listen(sound)} title={on ? 'Dừng' : 'Nghe thử'} aria-label={on ? 'Dừng' : 'Nghe thử'} data-testid={testId}>
      {on ? <Square size={12} /> : <Play size={12} />}
    </button>
  );
}

function GenRow({ kind, disabled }: { kind: SfxKind; disabled: boolean }) {
  const [seed, setSeed] = useState(1);
  const info = SFX_INFO[kind];
  const sound = genSound(kind, { seed });
  const step = (d: number) => setSeed((s) => ((s - 1 + d + MAX_SFX_SEED) % MAX_SFX_SEED) + 1);
  return (
    <div className="sfx-row" data-testid={`sfx-row-${kind}`}>
      <PlayBtn sound={sound} testId={`sfx-play-${kind}`} />
      <button
        className="sfx-name"
        draggable={!disabled}
        onDragStart={(e) => dragSound(e, sound)}
        onClick={() => addSfxAt(sound, usePlayback.getState().time)}
        disabled={disabled}
        title={`${info.hint}. Bấm để thêm tại kim phát, hoặc kéo xuống làn Tiếng hiệu ứng.`}
        data-testid={`sfx-${kind}`}
      >
        {info.label}
      </button>
      <span className="sfx-seed" title="Biến thể: cùng loại tiếng, nghe hơi khác">
        <button className="btn ghost icon tiny" onClick={() => step(-1)} aria-label="Biến thể trước">
          <ChevronLeft size={12} />
        </button>
        <span data-testid={`sfx-seed-${kind}`}>{seed}</span>
        <button className="btn ghost icon tiny" onClick={() => step(1)} aria-label="Biến thể sau" data-testid={`sfx-next-${kind}`}>
          <ChevronRight size={12} />
        </button>
      </span>
    </div>
  );
}

function AutoBox({ disabled }: { disabled: boolean }) {
  const auto = useEditor((s) => !!s.doc.audio?.autoSfx);
  const chosen = useEditor((s) => s.doc.audio?.sfxSet);
  const kit = useEditor((s) => s.doc.styleKit);
  const suggest = useEditor((s) => kitSuggestsSounds(s.doc));
  const nGraphics = useEditor((s) => s.doc.tracks.find((t) => t.kind === 'graphic')?.clips.length ?? 0);
  const kitSetName = sfxSetById(kitById(kit)?.sfxSet)?.name;
  const effective = useEditor((s) => currentSfxSet(s.doc));
  return (
    <div className="sfx-auto" data-testid="sfx-auto">
      {suggest && (
        <div className="banner info sfx-suggest" data-testid="kit-sfx-suggest">
          Bộ phong cách <b>{kitById(kit)?.name}</b> đi kèm bộ tiếng <b>{suggest.name}</b>.{' '}
          <button className="btn small" onClick={() => setAutoSfx(true)} data-testid="kit-sfx-on">
            Bật tự gắn tiếng
          </button>
        </div>
      )}
      <label className="check" title="Khi thêm một đồ họa, tự thêm tiếng mẫu gợi ý (khớp lúc đồ họa bay vào / ẩn đi). Tiếng tự gắn đi theo đồ họa khi kéo, xóa theo khi xóa đồ họa.">
        <input type="checkbox" checked={auto} onChange={(e) => setAutoSfx(e.target.checked)} data-testid="auto-sfx" /> Tự gắn tiếng hiệu ứng khi thêm đồ họa
      </label>
      <div className="row" style={{ gap: 6, alignItems: 'center' }}>
        <span className="hint" style={{ margin: 0 }}>
          Bộ tiếng
        </span>
        <select className="grow" value={chosen ?? ''} onChange={(e) => setSfxSet(e.target.value || undefined)} data-testid="sfx-set" title={effective.description}>
          <option value="">{kitSetName ? `Theo bộ phong cách (${kitSetName})` : 'Theo bộ phong cách (Chuẩn)'}</option>
          {SFX_SETS.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </div>
      <button className="btn" onClick={() => attachAllSounds()} disabled={disabled || !nGraphics} title="Thêm tiếng cho mọi đồ họa chưa có tiếng, theo bộ tiếng đang chọn. Ctrl+Z một lần để bỏ." data-testid="attach-all-sfx">
        <Wand2 size={14} /> Gắn tiếng cho mọi đồ họa
      </button>
    </div>
  );
}

function MySounds({ disabled }: { disabled: boolean }) {
  const list = useSounds((s) => s.user);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    void loadUserSounds();
  }, []);
  return (
    <div className="sfx-mine" data-testid="my-sounds">
      <div className="sub-title">
        <Volume2 size={13} /> Tiếng của bạn <span className="hint">({list.length})</span>
        <div className="grow" />
        <button className="btn ghost small" onClick={() => input.current?.click()} title="Nhập file .wav, .mp3, .m4a (tối đa 30 giây). File được giữ trong app trên máy này." data-testid="import-sound">
          <FolderOpen size={13} /> Nhập tiếng
        </button>
      </div>
      <input
        ref={input}
        type="file"
        accept=".wav,.mp3,.m4a,audio/wav,audio/mpeg,audio/mp4"
        multiple
        style={{ display: 'none' }}
        data-testid="sound-input"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = '';
          if (files.length) void importSoundFiles(files);
        }}
      />
      {!list.length && <p className="hint">Chưa có. Tiếng nhập được giữ trong app (như font đã nhập); dự án chỉ ghi tên và mã hash, mở trên máy khác sẽ báo thiếu.</p>}
      {list.map((u) => {
        const sound = userSoundRef(u);
        return (
          <div key={u.hash} className="sfx-row" data-testid="my-sound">
            <PlayBtn sound={sound} testId="my-sound-play" />
            <button className="sfx-name" draggable={!disabled} onDragStart={(e) => dragSound(e, sound)} onClick={() => addSfxAt(sound, usePlayback.getState().time)} disabled={disabled} title="Bấm để thêm tại kim phát, hoặc kéo xuống làn Tiếng hiệu ứng" data-testid="my-sound-add">
              {u.name}
            </button>
            <span className="hint" style={{ margin: 0 }}>
              {u.duration.toFixed(1).replace('.', ',')} s
            </span>
            <button className="btn ghost icon tiny" onClick={() => void removeUserSound(u.hash)} title="Xóa khỏi thư mục tiếng (dự án đang dùng sẽ báo thiếu)" aria-label="Xóa" data-testid="my-sound-remove">
              <Trash2 size={12} />
            </button>
          </div>
        );
      })}
    </div>
  );
}

export function SfxLibrary() {
  const hasSource = useEditor((s) => !!s.doc.source);
  return (
    <div className="sub-library sfx-library" data-testid="sfx-library">
      <div className="sub-title">
        Tiếng hiệu ứng <span className="hint">(tạo bằng thuật toán, không bản quyền)</span>
      </div>
      <p className="hint" style={{ marginTop: 0 }}>
        ▶ để nghe. Bấm tên để thêm tại kim phát, hoặc kéo xuống làn <b>Tiếng hiệu ứng</b>. Mũi tên đổi biến thể.
      </p>
      <AutoBox disabled={!hasSource} />
      <div className="sfx-list">
        {SFX_KINDS.map((k) => (
          <GenRow key={k} kind={k} disabled={!hasSource} />
        ))}
      </div>
      <MySounds disabled={!hasSource} />
    </div>
  );
}
