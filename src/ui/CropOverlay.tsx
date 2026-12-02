// Draggable crop box shown in "Xem khung gốc" mode.
import { useRef } from 'react';
import { usePlayback } from '../state/playback';
import { useEditor } from '../state/store';
import { engine } from '../media/player';
import { setManualKeyframe, setClipCrop } from '../core/cropOps';
import { baseCropSize } from '../core/crop';
import { mainClips, updateClips } from '../core/timeline';
import { FREE_ASPECT_ID } from '../config/aspects';

type DragKind = 'move' | 'corner' | 'w' | 'h';

export function CropOverlay({ boxW }: { boxW: number; boxH?: number }) {
  const crop = usePlayback((s) => s.crop);
  const clipId = usePlayback((s) => s.clipId);
  const src = useEditor((s) => s.doc.source);
  const aspect = useEditor((s) => s.doc.aspect);
  const mode = useEditor((s) => mainClips(s.doc).find((c) => c.id === clipId)?.crop.mode);
  const drag = useRef<{ kind: DragKind; x0: number; y0: number; rect: NonNullable<typeof crop>; sign: number; clipId: string; t: number } | null>(null);
  if (!src || !crop) return null;
  const k = boxW / src.width;
  const free = aspect.preset === FREE_ASPECT_ID;
  const fit = mode === 'fit-blur';

  const begin = (e: React.PointerEvent, kind: DragKind, sign = 1) => {
    if (fit && kind !== 'w' && kind !== 'h') return;
    e.stopPropagation();
    e.preventDefault();
    engine.pause();
    const cur = engine.current();
    if (!cur) return;
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { kind, x0: e.clientX, y0: e.clientY, rect: crop, sign, clipId: cur.clip.id, t: cur.sourceTime };
    useEditor.getState().beginGesture();
  };

  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = (e.clientX - d.x0) / k;
    const dy = (e.clientY - d.y0) / k;
    const st = useEditor.getState();
    // Several clips selected (including this one): the change applies to the whole group.
    const group = st.selection?.kind === 'video' && st.selection.ids.length > 1 && st.selection.ids.includes(d.clipId) ? st.selection.ids : null;
    if (d.kind === 'move') {
      const cx = Math.min(1, Math.max(0, (d.rect.x + d.rect.w / 2 + dx) / src.width));
      const cy = Math.min(1, Math.max(0, (d.rect.y + d.rect.h / 2 + dy) / src.height));
      if (group) st.liveUpdate((doc) => updateClips(doc, group, (c) => ({ ...c, crop: { ...c.crop, mode: 'manual', keyframes: [{ t: c.sourceStart, x: cx, y: cy }] } })));
      else st.liveUpdate((doc) => setManualKeyframe(doc, d.clipId, d.t, cx, cy));
    } else if (d.kind === 'corner') {
      const base = baseCropSize(src.width, src.height, aspect.w, aspect.h);
      const newW = Math.max(40, d.rect.w + 2 * dx * d.sign);
      const zoom = Math.min(4, Math.max(1, base.w / newW));
      if (group) st.liveUpdate((doc) => updateClips(doc, group, (c) => ({ ...c, crop: { ...c.crop, zoom } })));
      else st.liveUpdate((doc) => setClipCrop(doc, d.clipId, { zoom }));
    } else if (d.kind === 'w') {
      const newW = Math.min(src.width, Math.max(40, d.rect.w + 2 * dx * d.sign));
      const ratio = newW / d.rect.h;
      if (ratio >= 0.2 && ratio <= 5) st.liveUpdate((doc) => ({ ...doc, aspect: { preset: FREE_ASPECT_ID, w: round2(ratio * 16), h: 16 } }));
    } else if (d.kind === 'h') {
      const newH = Math.min(src.height, Math.max(40, d.rect.h + 2 * dy * d.sign));
      const ratio = d.rect.w / newH;
      if (ratio >= 0.2 && ratio <= 5) st.liveUpdate((doc) => ({ ...doc, aspect: { preset: FREE_ASPECT_ID, w: round2(ratio * 16), h: 16 } }));
    }
  };

  const end = () => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    const sel = useEditor.getState().selection;
    const n = sel?.kind === 'video' && sel.ids.includes(d.clipId) ? sel.ids.length : 1;
    const label = (d.kind === 'move' ? 'Kéo khung cắt' : d.kind === 'corner' ? 'Đổi mức zoom' : 'Đổi tỉ lệ tự do') + (n > 1 && d.kind !== 'w' && d.kind !== 'h' ? ` (${n} đoạn)` : '');
    useEditor.getState().endGesture(label);
  };

  const style = { left: crop.x * k, top: crop.y * k, width: crop.w * k, height: crop.h * k };
  const hs = 12;
  return (
    <div
      className="crop-box"
      style={{ ...style, cursor: fit ? 'default' : 'move' }}
      onPointerDown={(e) => begin(e, 'move')}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
      data-testid="crop-box"
      title={fit ? 'Chế độ Vừa khung + nền mờ: toàn bộ khung gốc được đặt trên nền mờ' : 'Kéo để đặt khung cắt (tạo keyframe thủ công)'}
    >
      <div className="label">
        {fit ? 'Vừa khung + nền mờ' : mode === 'manual' ? 'Thủ công' : mode === 'center' ? 'Giữa khung' : 'Theo chủ thể'} · {Math.round(crop.w)}×{Math.round(crop.h)}
      </div>
      {!fit &&
        ([
          [-1, -1],
          [1, -1],
          [-1, 1],
          [1, 1],
        ] as const).map(([sx, sy]) => (
          <div
            key={`${sx}${sy}`}
            className="handle"
            style={{
              left: sx < 0 ? -hs / 2 : undefined,
              right: sx > 0 ? -hs / 2 : undefined,
              top: sy < 0 ? -hs / 2 : undefined,
              bottom: sy > 0 ? -hs / 2 : undefined,
              cursor: sx === sy ? 'nwse-resize' : 'nesw-resize',
            }}
            onPointerDown={(e) => begin(e, 'corner', sx)}
            onPointerMove={move}
            onPointerUp={end}
            title="Kéo góc để zoom"
          />
        ))}
      {free && (
        <>
          <div className="edge" style={{ left: -4, top: 12, bottom: 12, width: 8, cursor: 'ew-resize' }} onPointerDown={(e) => begin(e, 'w', -1)} onPointerMove={move} onPointerUp={end} />
          <div className="edge" style={{ right: -4, top: 12, bottom: 12, width: 8, cursor: 'ew-resize' }} onPointerDown={(e) => begin(e, 'w', 1)} onPointerMove={move} onPointerUp={end} />
          <div className="edge" style={{ top: -4, left: 12, right: 12, height: 8, cursor: 'ns-resize' }} onPointerDown={(e) => begin(e, 'h', -1)} onPointerMove={move} onPointerUp={end} />
          <div className="edge" style={{ bottom: -4, left: 12, right: 12, height: 8, cursor: 'ns-resize' }} onPointerDown={(e) => begin(e, 'h', 1)} onPointerMove={move} onPointerUp={end} />
        </>
      )}
    </div>
  );
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
