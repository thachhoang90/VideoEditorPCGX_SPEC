// 2.4 — "Video phủ" boxes over the output preview: drag to move, corner to
// resize. When the clip has keyframes, the change goes into the keyframe at
// the playhead (auto keyframe), like the sliders of the properties panel.
import { useRef } from 'react';
import { usePlayback } from '../state/playback';
import { select, useEditor } from '../state/store';
import { useAssets } from '../media/assets';
import { assetById, getTrack, items, updateItems } from '../core/tracks';
import { isOverlayActive, overlayDuration, overlayHitRect, overlaysInDrawOrder, poseAt, setPoseAt } from '../core/overlay';
import { engine } from '../media/player';
import type { OverlayClip, OverlayPose } from '../core/types';

export function OverlayBoxes({ boxW, boxH }: { boxW: number; boxH: number }) {
  const time = usePlayback((s) => s.time);
  const doc = useEditor((s) => s.doc);
  const sel = useEditor((s) => s.selection);
  useAssets((s) => s.map);
  const drag = useRef<{ id: string; mode: 'move' | 'size'; x0: number; y0: number; pose: OverlayPose; local: number; sign: number } | null>(null);
  if (getTrack(doc, 'overlay')?.hidden) return null;
  const active = overlaysInDrawOrder(items(doc, 'overlay').filter((c) => isOverlayActive(c, time)));
  if (!active.length) return null;

  const begin = (e: React.PointerEvent, clip: OverlayClip, mode: 'move' | 'size', sign = 1) => {
    e.stopPropagation();
    e.preventDefault();
    engine.pause();
    select('overlay', [clip.id]);
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    const local = Math.min(Math.max(0, usePlayback.getState().time - clip.start), overlayDuration(clip));
    drag.current = { id: clip.id, mode, x0: e.clientX, y0: e.clientY, pose: poseAt(clip, local), local, sign };
    useEditor.getState().beginGesture();
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = (e.clientX - d.x0) / boxW;
    const dy = (e.clientY - d.y0) / boxH;
    const patch: Partial<OverlayPose> = d.mode === 'move' ? { x: d.pose.x + dx, y: d.pose.y + dy } : { w: Math.max(0.03, d.pose.w + 2 * dx * d.sign) };
    useEditor.getState().liveUpdate((doc2) => updateItems(doc2, 'overlay', [d.id], (c: OverlayClip) => setPoseAt(c, d.local, patch)));
  };
  const end = () => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    useEditor.getState().endGesture(d.mode === 'move' ? 'Di chuyển video phủ' : 'Đổi cỡ video phủ');
  };

  return (
    <>
      {active.map((c) => {
        const a = assetById(doc, c.assetId);
        const pose = poseAt(c, time - c.start);
        if (pose.opacity <= 0.001) return null;
        const r = overlayHitRect(c, pose, a?.width ?? 16, a?.height ?? 9, boxW, boxH);
        const selected = sel?.kind === 'overlay' && sel.ids.includes(c.id);
        return (
          <div
            key={c.id}
            className={`img-box ov-box ${selected ? 'selected' : ''}`}
            style={{ left: r.x, top: r.y, width: r.w, height: r.h, transform: pose.rotation ? `rotate(${pose.rotation}deg)` : undefined }}
            onPointerDown={(e) => begin(e, c, 'move')}
            onPointerMove={move}
            onPointerUp={end}
            onPointerCancel={end}
            title={`${a?.name ?? 'Video phủ'} — kéo để di chuyển, kéo góc để đổi cỡ${c.keyframes.length ? ' (sửa keyframe tại kim phát)' : ''}`}
            data-testid="ov-box"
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
