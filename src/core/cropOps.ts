// Document operations for the crop box (manual keyframes, zoom, mode).
import type { ClipCrop, CropMode, ProjectDoc } from './types';
import { mainClips, withMainClips } from './timeline';

const SAME_KF = 1 / 60;

/** Add or move a manual keyframe at source time t and switch the clip to manual mode. */
export function setManualKeyframe(doc: ProjectDoc, clipId: string, t: number, x: number, y: number): ProjectDoc {
  return withMainClips(
    doc,
    mainClips(doc).map((c) => {
      if (c.id !== clipId) return c;
      const kfs = c.crop.keyframes.filter((k) => Math.abs(k.t - t) > SAME_KF);
      kfs.push({ t, x: clamp01(x), y: clamp01(y) });
      kfs.sort((a, b) => a.t - b.t);
      return { ...c, crop: { ...c.crop, mode: 'manual', keyframes: kfs } };
    }),
  );
}

export function removeManualKeyframe(doc: ProjectDoc, clipId: string, t: number): ProjectDoc {
  return withMainClips(
    doc,
    mainClips(doc).map((c) =>
      c.id === clipId ? { ...c, crop: { ...c.crop, keyframes: c.crop.keyframes.filter((k) => Math.abs(k.t - t) > 1e-6) } } : c,
    ),
  );
}

export function setClipCrop(doc: ProjectDoc, clipId: string, patch: Partial<ClipCrop>): ProjectDoc {
  return withMainClips(
    doc,
    mainClips(doc).map((c) => (c.id === clipId ? { ...c, crop: { ...c.crop, ...patch } } : c)),
  );
}

export function setClipMode(doc: ProjectDoc, clipId: string, mode: CropMode): ProjectDoc {
  return setClipCrop(doc, clipId, { mode });
}

function clamp01(v: number): number {
  return Math.min(1, Math.max(0, v));
}
