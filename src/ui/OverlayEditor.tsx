// 2.4 — properties of "Video phủ" clips (screen recordings, B-roll, pictures
// with a frame): keyframed position / size / rotation / opacity, entrance and
// exit presets, frame (macOS window, phone), rounded corners, border, shadow,
// 3D tilt, own volume and speed, layer. Several selected clips are edited
// together (each at its own time under the playhead).
import { useState } from 'react';
import { Layers, Trash, Diamond, ChevronLeft, ChevronRight, BringToFront, SendToBack, Eraser } from 'lucide-react';
import { useEditor, toast, type Selection } from '../state/store';
import { usePlayback } from '../state/playback';
import { engine } from '../media/player';
import { useAssets } from '../media/assets';
import { assetById, items, moveOverlays, updateItems, withOverlayRows } from '../core/tracks';
import {
  addKeyframe,
  applyEnter,
  applyExit,
  clearKeyframes,
  EASE_LABEL,
  ENTER_LABEL,
  FRAME_LABEL,
  keyframeIndexAt,
  MAX_OVERLAY_ROWS,
  overlayDuration,
  overlayTrimBounds,
  poseAt,
  removeKeyframe,
  setKeyframeEase,
  setOverlaySpeed,
  setPoseAt,
  trimOverlay,
  type EnterPreset,
} from '../core/overlay';
import type { OverlayClip, OverlayEase, OverlayFrame, OverlayPose } from '../core/types';
import { PropSection, SliderField, SpeedControl, TimeField } from './fields';
import { deleteSelected } from './editActions';

const FRAMES: OverlayFrame[] = ['none', 'mac', 'phone'];
const PRESETS = Object.keys(ENTER_LABEL) as EnterPreset[];
const EASES = Object.keys(EASE_LABEL) as OverlayEase[];

function pct(v: number): string {
  return `${Math.round(v * 100)}%`;
}

export function OverlayEditor({ sel }: { sel: Selection }) {
  const st = useEditor.getState;
  const doc = useEditor((s) => s.doc);
  const time = usePlayback((s) => s.time);
  const rts = useAssets((s) => s.map);
  const [preset, setPreset] = useState<EnterPreset>('slide-up');
  const [presetDur, setPresetDur] = useState(0.5);
  const list = items(doc, 'overlay').filter((c) => sel.ids.includes(c.id));
  if (!list.length) return <div className="hint">Không còn video phủ nào được chọn.</div>;
  const ids = list.map((c) => c.id);
  const c0 = list[0];
  const multi = list.length > 1;
  const asset = assetById(doc, c0.assetId);
  const isVideo = asset?.kind === 'video';
  const dur0 = overlayDuration(c0);
  const local0 = Math.min(Math.max(0, time - c0.start), dur0);
  const inside = time >= c0.start - 1e-6 && time <= c0.start + dur0 + 1e-6;
  const pose = poseAt(c0, local0);
  const kfIdx = keyframeIndexAt(c0, local0);
  const localOf = (c: OverlayClip) => Math.min(Math.max(0, usePlayback.getState().time - c.start), overlayDuration(c));
  const n = multi ? ` (${list.length} video phủ)` : '';

  const upd = (fn: (c: OverlayClip) => OverlayClip, live: boolean, label: string) =>
    live ? st().liveUpdate((d) => updateItems(d, 'overlay', ids, fn)) : st().commit(label + n, (d) => updateItems(d, 'overlay', ids, fn));
  const style = (patch: Partial<OverlayClip>, live: boolean, label: string) => upd((c) => ({ ...c, ...patch }), live, label);
  const setPose = (patch: Partial<OverlayPose>, live: boolean, label: string) => upd((c) => setPoseAt(c, localOf(c), patch), live, label);
  const kfLabel = c0.keyframes.length ? ' (keyframe tại kim phát)' : '';

  const jumpKf = (dir: 1 | -1) => {
    const ts = c0.keyframes.map((k) => c0.start + k.t);
    const t = usePlayback.getState().time;
    const target = dir > 0 ? ts.find((x) => x > t + 1e-3) : [...ts].reverse().find((x) => x < t - 1e-3);
    if (target !== undefined) {
      engine.pause();
      engine.seek(target);
    }
  };
  const layer = (delta: 1 | -1) => {
    const before = list.map((c) => c.row).join();
    st().commit(delta > 0 ? 'Đưa video phủ lên lớp trên' : 'Đưa video phủ xuống lớp dưới', (d) => moveOverlays(d, ids, 0, delta));
    const after = items(st().doc, 'overlay').filter((c) => ids.includes(c.id)).map((c) => c.row).join();
    if (before === after) toast('info', delta > 0 ? 'Không còn lớp trống phía trên ở thời điểm này.' : 'Lớp dưới đang có video phủ trùng thời gian (hoặc đã ở lớp dưới cùng).');
  };
  const rows = items(doc, 'overlay').reduce((m, c) => Math.max(m, c.row + 1), 1);

  return (
    <div data-testid="overlay-editor">
      <div className="row small" style={{ marginBottom: 8 }}>
        <span className="sel-badge">
          <Layers size={12} /> {multi ? `${list.length} video phủ` : asset?.name ?? 'Video phủ'}
        </span>
        {!multi && rts[c0.assetId]?.proxy && <span className="hint">proxy H.264</span>}
      </div>
      {!multi && (
        <div className="row">
          <TimeField label="Bắt đầu" value={c0.start} fps={30} onCommit={(v) => st().commit('Đổi thời điểm video phủ', (d) => moveOverlays(d, ids, Math.max(0, v) - c0.start, 0))} testId="ov-start" />
          <TimeField
            label="Thời lượng"
            value={dur0}
            fps={30}
            onCommit={(v) =>
              st().commit('Đổi thời lượng video phủ', (d) => {
                const c = items(d, 'overlay').find((x) => x.id === c0.id)!;
                const next = trimOverlay(c, 'end', Math.max(0.1, v) - overlayDuration(c), isVideo, asset?.duration ?? c.sourceEnd, overlayTrimBounds(items(d, 'overlay'), c.id));
                return withOverlayRows(updateItems(d, 'overlay', [c.id], () => next), [c.id]);
              })
            }
            testId="ov-duration"
          />
        </div>
      )}

      <PropSection title="Vị trí, cỡ, keyframe" testId="ov-pose">
        <div className="row wrap" style={{ marginBottom: 6 }}>
          <button
            className={`btn small ${kfIdx >= 0 ? 'on' : ''}`}
            disabled={!inside || multi}
            onClick={() => (kfIdx >= 0 ? st().commit('Xóa keyframe', (d) => updateItems(d, 'overlay', [c0.id], (c: OverlayClip) => removeKeyframe(c, localOf(c)))) : st().commit('Thêm keyframe', (d) => updateItems(d, 'overlay', [c0.id], (c: OverlayClip) => addKeyframe(c, localOf(c)))))}
            title={kfIdx >= 0 ? 'Xóa keyframe tại kim phát' : 'Thêm keyframe tại kim phát (giữ nguyên vị trí hiện tại). Sau đó đổi vị trí/cỡ ở thời điểm khác để tạo chuyển động.'}
            data-testid="ov-kf-toggle"
          >
            <Diamond size={12} fill={kfIdx >= 0 ? 'currentColor' : 'none'} /> {kfIdx >= 0 ? 'Xóa keyframe' : 'Thêm keyframe'}
          </button>
          <button className="btn ghost icon tiny" disabled={multi || !c0.keyframes.length} onClick={() => jumpKf(-1)} title="Keyframe trước">
            <ChevronLeft size={14} />
          </button>
          <button className="btn ghost icon tiny" disabled={multi || !c0.keyframes.length} onClick={() => jumpKf(1)} title="Keyframe sau">
            <ChevronRight size={14} />
          </button>
          <button className="btn ghost small" disabled={!c0.keyframes.length} onClick={() => upd((c) => clearKeyframes(c, localOf(c)), false, 'Xóa mọi keyframe')} title="Xóa mọi keyframe, giữ vị trí đang thấy" data-testid="ov-kf-clear">
            <Eraser size={12} /> Xóa hết
          </button>
        </div>
        <div className="hint" style={{ marginBottom: 6 }} data-testid="ov-kf-info">
          {c0.keyframes.length ? `${c0.keyframes.length} keyframe. ` : 'Chưa có keyframe: vị trí cố định. '}
          {!inside ? 'Kim phát đang ở ngoài đoạn này — các thay đổi áp vào điểm gần nhất.' : c0.keyframes.length ? 'Đổi vị trí/cỡ sẽ tạo hoặc sửa keyframe tại kim phát.' : ''}
        </div>
        {kfIdx >= 0 && !multi && kfIdx < c0.keyframes.length - 1 && (
          <div className="field">
            <span className="field-label">Kiểu chuyển động từ keyframe này</span>
            <div className="chips">
              {EASES.map((e) => (
                <button key={e} className={`chip ${(c0.keyframes[kfIdx].ease ?? 'ease') === e ? 'on' : ''}`} onClick={() => st().commit('Đổi kiểu chuyển động', (d) => updateItems(d, 'overlay', [c0.id], (c: OverlayClip) => setKeyframeEase(c, localOf(c), e)))}>
                  {EASE_LABEL[e]}
                </button>
              ))}
            </div>
          </div>
        )}
        <SliderField label={`Kích thước: ${pct(pose.w)} bề ngang${kfLabel}`} min={0.05} max={1.5} step={0.005} value={pose.w} onLive={(v) => setPose({ w: v }, true, '')} commitLabel={`Đổi cỡ video phủ${n}`} testId="ov-w" />
        <SliderField label={`Vị trí ngang: ${pct(pose.x)}`} min={-0.5} max={1.5} step={0.005} value={pose.x} onLive={(v) => setPose({ x: v }, true, '')} commitLabel={`Đổi vị trí video phủ${n}`} testId="ov-x" />
        <SliderField label={`Vị trí dọc: ${pct(pose.y)}`} min={-0.5} max={1.5} step={0.005} value={pose.y} onLive={(v) => setPose({ y: v }, true, '')} commitLabel={`Đổi vị trí video phủ${n}`} testId="ov-y" />
        <SliderField label={`Xoay: ${Math.round(pose.rotation)}°`} min={-180} max={180} step={1} value={pose.rotation} onLive={(v) => setPose({ rotation: v }, true, '')} commitLabel={`Xoay video phủ${n}`} testId="ov-rot" />
        <SliderField label={`Độ đậm: ${pct(pose.opacity)}`} min={0} max={1} step={0.01} value={pose.opacity} onLive={(v) => setPose({ opacity: v }, true, '')} commitLabel={`Đổi độ đậm video phủ${n}`} testId="ov-opacity" />
        <div className="row wrap">
          <button className="btn small" onClick={() => setPose({ x: 0.5, y: 0.5, w: 1, rotation: 0 }, false, 'Video phủ vừa khung')}>
            Vừa khung
          </button>
          <button className="btn small" onClick={() => setPose({ x: 0.5, y: 0.5 }, false, 'Video phủ ra giữa')}>
            Ra giữa
          </button>
          <button className="btn small" onClick={() => setPose({ x: 0.5, y: 0.3 }, false, 'Video phủ nửa trên')}>
            Nửa trên
          </button>
          <button className="btn small" onClick={() => setPose({ x: 0.74, y: 0.78, w: 0.42, rotation: 0 }, false, 'Video phủ góc dưới phải')}>
            Góc dưới phải
          </button>
        </div>
        <p className="hint">Kéo khung trên màn xem trước để di chuyển, kéo góc để đổi cỡ (tạo keyframe nếu đoạn đã có keyframe).</p>
      </PropSection>

      <PropSection title="Hiệu ứng vào / ra" testId="ov-anim">
        <div className="row wrap">
          <select value={preset} onChange={(e) => setPreset(e.target.value as EnterPreset)} data-testid="ov-preset" aria-label="Kiểu hiệu ứng">
            {PRESETS.map((p) => (
              <option key={p} value={p}>
                {ENTER_LABEL[p]}
              </option>
            ))}
          </select>
          <select value={presetDur} onChange={(e) => setPresetDur(Number(e.target.value))} aria-label="Thời lượng hiệu ứng">
            {[0.3, 0.5, 0.8, 1.2].map((d) => (
              <option key={d} value={d}>
                {String(d).replace('.', ',')} giây
              </option>
            ))}
          </select>
        </div>
        <div className="row wrap" style={{ marginTop: 6 }}>
          <button className="btn small" onClick={() => upd((c) => applyEnter(c, preset, presetDur), false, `Hiệu ứng vào: ${ENTER_LABEL[preset]}`)} data-testid="ov-enter">
            Áp hiệu ứng vào
          </button>
          <button className="btn small" onClick={() => upd((c) => applyExit(c, preset, presetDur), false, `Hiệu ứng ra: ${ENTER_LABEL[preset]}`)} data-testid="ov-exit">
            Áp hiệu ứng ra
          </button>
        </div>
        <p className="hint">Hiệu ứng là các keyframe ở đầu / cuối đoạn: chỉnh tiếp được như keyframe thường. Sau khi cắt mép đoạn, áp lại hiệu ứng ra.</p>
      </PropSection>

      <PropSection title="Khung & kiểu" testId="ov-style">
        <div className="chips" style={{ marginBottom: 6 }}>
          {FRAMES.map((f) => (
            <button key={f} className={`chip ${c0.frame === f ? 'on' : ''}`} onClick={() => style({ frame: f }, false, `Khung: ${FRAME_LABEL[f]}`)} data-testid={`ov-frame-${f}`}>
              {FRAME_LABEL[f]}
            </button>
          ))}
        </div>
        {c0.frame === 'mac' && (
          <div className="row wrap" style={{ marginBottom: 6 }}>
            <div className="chips">
              <button className={`chip ${c0.frameTheme !== 'light' ? 'on' : ''}`} onClick={() => style({ frameTheme: 'dark' }, false, 'Khung tối')}>
                Tối
              </button>
              <button className={`chip ${c0.frameTheme === 'light' ? 'on' : ''}`} onClick={() => style({ frameTheme: 'light' }, false, 'Khung sáng')}>
                Sáng
              </button>
            </div>
            <input
              type="text"
              placeholder="Tiêu đề cửa sổ (tùy chọn)"
              defaultValue={c0.frameTitle ?? ''}
              key={`${c0.id}:${c0.frameTitle ?? ''}`}
              maxLength={80}
              onBlur={(e) => e.target.value !== (c0.frameTitle ?? '') && style({ frameTitle: e.target.value || undefined }, false, 'Đổi tiêu đề cửa sổ')}
              onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
              data-testid="ov-frame-title"
              style={{ flex: 1, minWidth: 120 }}
            />
          </div>
        )}
        {c0.frame === 'none' && (
          <SliderField label={`Bo góc: ${pct(c0.radius * 2)}`} min={0} max={0.5} step={0.005} value={c0.radius} onLive={(v) => style({ radius: v }, true, '')} commitLabel={`Đổi bo góc${n}`} testId="ov-radius" />
        )}
        <SliderField label={`Viền: ${(c0.border * 1000).toFixed(0)}‰ bề ngang`} min={0} max={0.02} step={0.0005} value={c0.border} onLive={(v) => style({ border: v }, true, '')} commitLabel={`Đổi viền${n}`} testId="ov-border" />
        {c0.border > 0 && (
          <label className="row small" style={{ marginBottom: 6 }}>
            Màu viền <input type="color" value={c0.borderColor} onChange={(e) => style({ borderColor: e.target.value }, false, 'Đổi màu viền')} style={{ width: 32, height: 22, padding: 0, border: 'none', background: 'none' }} data-testid="ov-border-color" />
          </label>
        )}
        <SliderField label={`Bóng đổ: ${pct(c0.shadow)}`} min={0} max={1} step={0.01} value={c0.shadow} onLive={(v) => style({ shadow: v }, true, '')} commitLabel={`Đổi bóng đổ${n}`} testId="ov-shadow" />
      </PropSection>

      <PropSection title="Nghiêng 3D" testId="ov-tilt" onReset={() => style({ tiltX: 0, tiltY: 0 }, false, 'Bỏ nghiêng 3D')}>
        <SliderField label={`Nghiêng trái/phải: ${Math.round(c0.tiltY)}°`} min={-45} max={45} step={1} value={c0.tiltY} onLive={(v) => style({ tiltY: v }, true, '')} commitLabel={`Nghiêng 3D${n}`} testId="ov-tilt-y" />
        <SliderField label={`Ngả trước/sau: ${Math.round(c0.tiltX)}°`} min={-45} max={45} step={1} value={c0.tiltX} onLive={(v) => style({ tiltX: v }, true, '')} commitLabel={`Nghiêng 3D${n}`} testId="ov-tilt-x" />
        <div className="row wrap">
          <button className="btn small" onClick={() => style({ tiltX: 0, tiltY: 18 }, false, 'Nghiêng sang trái')}>
            Quay sang trái
          </button>
          <button className="btn small" onClick={() => style({ tiltX: 0, tiltY: -18 }, false, 'Nghiêng sang phải')}>
            Quay sang phải
          </button>
          <button className="btn small" onClick={() => style({ tiltX: 14, tiltY: 0 }, false, 'Ngả ra sau')}>
            Ngả ra sau
          </button>
        </div>
      </PropSection>

      {isVideo && (
        <PropSection title="Âm thanh & tốc độ" testId="ov-audio">
          {asset?.hasAudio ? (
            <SliderField label={`Âm lượng: ${pct(c0.volume)}`} min={0} max={2} step={0.01} value={c0.volume} onLive={(v) => style({ volume: v }, true, '')} commitLabel={`Đổi âm lượng video phủ${n}`} testId="ov-volume" />
          ) : (
            <p className="hint">Video này không có tiếng.</p>
          )}
          <SpeedControl
            value={c0.speed}
            mixed={multi && !list.every((c) => c.speed === c0.speed)}
            onCommit={(v, live) => {
              const fn = (d: typeof doc) => withOverlayRows(updateItems(d, 'overlay', ids, (c: OverlayClip) => setOverlaySpeed(c, v)), ids);
              if (live) st().liveUpdate(fn);
              else st().commit(`Đổi tốc độ video phủ${n}`, fn);
            }}
          />
        </PropSection>
      )}

      <div className="field">
        <span className="field-label" data-testid="ov-layer">
          Lớp: {multi ? `${Math.min(...list.map((c) => c.row)) + 1}–${Math.max(...list.map((c) => c.row)) + 1}` : c0.row + 1} / {rows} (lớp trên nằm đè lớp dưới)
        </span>
        <div className="row wrap">
          <button className="btn small" disabled={list.every((c) => c.row >= MAX_OVERLAY_ROWS - 1)} onClick={() => layer(1)}>
            <BringToFront size={13} /> Lên lớp trên
          </button>
          <button className="btn small" disabled={list.every((c) => c.row <= 0)} onClick={() => layer(-1)}>
            <SendToBack size={13} /> Xuống lớp dưới
          </button>
        </div>
      </div>
      <button className="btn" onClick={deleteSelected}>
        <Trash size={14} /> Xóa
      </button>
    </div>
  );
}
