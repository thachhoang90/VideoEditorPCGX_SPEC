// 2.4 E (việc 0): the subtitle on the preview can be clicked, dragged to a new
// place and resized from its corners, like images and overlay videos. The
// subtitle look is one style for the whole track, so moving / resizing it
// changes every cue (posX / posY / size of the style). One undo step per drag.
// The box is measured with the same layout as the drawing (core/overlays.ts).
import { useRef, useState } from 'react';
import { usePlayback } from '../state/playback';
import { select, toast, useEditor } from '../state/store';
import { cueAt, getTrack, items, setSubtitleStyle, subtitleStyle } from '../core/tracks';
import { SUB_POS_MAX, SUB_POS_MIN, SUB_SIZE_MAX, SUB_SIZE_MIN, subtitleLayout, subtitlePosX, type Ctx2D } from '../core/overlays';
import { isLaneLocked } from '../core/locks';
import { engine } from '../media/player';
import type { SubtitleStyle } from '../core/types';

let measureCtx: Ctx2D | null = null;
function measurer(): Ctx2D | null {
  if (!measureCtx) measureCtx = (document.createElement('canvas').getContext('2d') as Ctx2D | null) ?? null;
  return measureCtx;
}

/** Centred within this much (fraction of the width) snaps to the middle. */
const SNAP_X = 0.015;
let lastLockHint = 0;

export function SubtitleBox({ boxW, boxH }: { boxW: number; boxH: number }) {
  const time = usePlayback((s) => s.time);
  const doc = useEditor((s) => s.doc);
  const sel = useEditor((s) => s.selection);
  const [snapped, setSnapped] = useState(false);
  const drag = useRef<{ mode: 'move' | 'size'; x0: number; y0: number; style: SubtitleStyle; w0: number; h0: number; sx: number; sy: number } | null>(null);
  const track = getTrack(doc, 'subtitle');
  if (!track || track.hidden) return null;
  const cue = cueAt(items(doc, 'subtitle'), time);
  const ctx = measurer();
  if (!cue || !cue.text.trim() || !ctx || boxW < 10 || boxH < 10) return null;
  const style = subtitleStyle(doc);
  const L = subtitleLayout(ctx, cue.text, style, boxW, boxH);
  const locked = isLaneLocked(doc, 'subtitle');
  const selected = sel?.kind === 'subtitle' && sel.ids.includes(cue.id);

  const begin = (e: React.PointerEvent, mode: 'move' | 'size', sx = 1, sy = 1) => {
    e.stopPropagation();
    e.preventDefault();
    if (locked) {
      const now = Date.now();
      if (now - lastLockHint > 2000) {
        lastLockHint = now;
        toast('info', 'Làn Phụ đề đang khóa. Bấm ổ khóa ở đầu làn để mở.');
      }
      return;
    }
    engine.pause();
    select('subtitle', [cue.id]);
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { mode, x0: e.clientX, y0: e.clientY, style, w0: Math.max(8, L.box.w), h0: Math.max(8, L.box.h), sx, sy };
    useEditor.getState().beginGesture();
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x0;
    const dy = e.clientY - d.y0;
    if (d.mode === 'move') {
      let x = Math.min(SUB_POS_MAX, Math.max(SUB_POS_MIN, subtitlePosX(d.style) + dx / boxW));
      const snap = Math.abs(x - 0.5) < SNAP_X;
      if (snap) x = 0.5;
      setSnapped(snap);
      const y = Math.min(SUB_POS_MAX, Math.max(SUB_POS_MIN, d.style.posY + dy / boxH));
      useEditor.getState().liveUpdate((doc2) => setSubtitleStyle(doc2, { posX: Math.round(x * 1000) / 1000, posY: Math.round(y * 1000) / 1000 }));
    } else {
      // corners grow the block around its centre
      const f = ((d.w0 + 2 * d.sx * dx) / d.w0 + (d.h0 + 2 * d.sy * dy) / d.h0) / 2;
      const size = Math.min(SUB_SIZE_MAX, Math.max(SUB_SIZE_MIN, d.style.size * f));
      useEditor.getState().liveUpdate((doc2) => setSubtitleStyle(doc2, { size: Math.round(size * 10000) / 10000 }));
    }
  };
  const end = () => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    setSnapped(false);
    useEditor.getState().endGesture(d.mode === 'move' ? 'Di chuyển phụ đề' : 'Đổi cỡ phụ đề');
  };

  return (
    <>
      {snapped && <div className="sub-guide" style={{ left: boxW / 2 }} data-testid="sub-guide" />}
      <div
        className={`img-box sub-box ${selected ? 'selected' : ''} ${locked ? 'locked' : ''}`}
        style={{ left: L.box.x, top: L.box.y, width: L.box.w, height: L.box.h }}
        onPointerDown={(e) => begin(e, 'move')}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={end}
        title={locked ? 'Làn Phụ đề đang khóa' : 'Phụ đề — kéo để di chuyển, kéo góc để đổi cỡ chữ (áp dụng cho mọi dòng phụ đề)'}
        data-testid="sub-box"
      >
        {selected &&
          !locked &&
          ([
            [-1, -1],
            [1, -1],
            [-1, 1],
            [1, 1],
          ] as const).map(([sx, sy]) => (
            <div
              key={`${sx}${sy}`}
              className="handle"
              style={{ [sx < 0 ? 'left' : 'right']: -6, [sy < 0 ? 'top' : 'bottom']: -6, cursor: sx * sy < 0 ? 'nesw-resize' : 'nwse-resize' }}
              onPointerDown={(e) => begin(e, 'size', sx, sy)}
              onPointerMove={move}
              onPointerUp={end}
              onPointerCancel={end}
              data-testid="sub-handle"
            />
          ))}
      </div>
    </>
  );
}
