// Image / logo boxes over the output preview: drag to move, corner to resize.
import { useRef } from 'react';
import { usePlayback } from '../state/playback';
import { select, useEditor } from '../state/store';
import { useAssets } from '../media/assets';
import { assetById, getTrack, imagesInDrawOrder, items, updateItems } from '../core/tracks';
import { imageRect } from '../core/overlays';
import { engine } from '../media/player';
import type { ImageClip } from '../core/types';

export function ImageOverlay({ boxW, boxH }: { boxW: number; boxH: number }) {
  const time = usePlayback((s) => s.time);
  const doc = useEditor((s) => s.doc);
  const sel = useEditor((s) => s.selection);
  useAssets((s) => s.map);
  const drag = useRef<{ id: string; mode: 'move' | 'size'; x0: number; y0: number; clip: ImageClip; sign: number } | null>(null);
  if (getTrack(doc, 'image')?.hidden) return null;
  // DOM order = draw order, so the image on the top row also gets the pointer first
  const active = imagesInDrawOrder(items(doc, 'image').filter((c) => c.start <= time && time < c.start + c.duration));
  if (!active.length) return null;

  const begin = (e: React.PointerEvent, clip: ImageClip, mode: 'move' | 'size', sign = 1) => {
    e.stopPropagation();
    e.preventDefault();
    engine.pause();
    select('image', [clip.id]);
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { id: clip.id, mode, x0: e.clientX, y0: e.clientY, clip, sign };
    useEditor.getState().beginGesture();
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = (e.clientX - d.x0) / boxW;
    const dy = (e.clientY - d.y0) / boxH;
    if (d.mode === 'move') {
      useEditor.getState().liveUpdate((doc2) => updateItems(doc2, 'image', [d.id], { x: Math.min(1.2, Math.max(-0.2, d.clip.x + dx)), y: Math.min(1.2, Math.max(-0.2, d.clip.y + dy)) }));
    } else {
      useEditor.getState().liveUpdate((doc2) => updateItems(doc2, 'image', [d.id], { w: Math.min(3, Math.max(0.03, d.clip.w + 2 * dx * d.sign)) }));
    }
  };
  const end = () => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    useEditor.getState().endGesture(d.mode === 'move' ? 'Di chuyển ảnh' : 'Đổi cỡ ảnh');
  };

  return (
    <>
      {active.map((c) => {
        const a = assetById(doc, c.assetId);
        const r = imageRect(c, a?.width ?? 1, a?.height ?? 1, boxW, boxH);
        const selected = sel?.kind === 'image' && sel.ids.includes(c.id);
        return (
          <div
            key={c.id}
            className={`img-box ${selected ? 'selected' : ''}`}
            style={{ left: r.x, top: r.y, width: r.w, height: r.h }}
            onPointerDown={(e) => begin(e, c, 'move')}
            onPointerMove={move}
            onPointerUp={end}
            onPointerCancel={end}
            title={`${a?.name ?? 'Ảnh'} — kéo để di chuyển, kéo góc để đổi cỡ`}
            data-testid="img-box"
          >
            {selected &&
              ([-1, 1] as const).map((sx) => (
                <div
                  key={sx}
                  className="handle"
                  style={{ [sx < 0 ? 'left' : 'right']: -6, bottom: -6, cursor: sx < 0 ? 'nesw-resize' : 'nwse-resize' }}
                  onPointerDown={(e) => begin(e, c, 'size', sx)}
                  onPointerMove={move}
                  onPointerUp={end}
                />
              ))}
          </div>
        );
      })}
    </>
  );
}
