// Panel sizes chosen by the user (2.3.8): width of the left and right columns
// around the preview and the timeline height. Kept in localStorage, never in
// the project file.
import { create } from 'zustand';

export interface LayoutSizes {
  leftW: number;
  rightW: number;
  timelineH: number;
}

export const DEFAULT_LAYOUT: LayoutSizes = { leftW: 300, rightW: 290, timelineH: 340 };
export const LAYOUT_LIMITS = {
  side: { min: 220, max: 680 },
  timeline: { min: 180, max: 720 },
  /** The preview column never gets narrower than this. */
  centerMin: 320,
  /** Room kept above the timeline for the top bar and the preview. */
  previewMinH: 220,
};

const KEY = 'pcgx.layout.v1';

function load(): LayoutSizes {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null;
    if (!raw) return { ...DEFAULT_LAYOUT };
    const j = JSON.parse(raw) as Partial<LayoutSizes>;
    const n = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
    return { leftW: n(j.leftW, DEFAULT_LAYOUT.leftW), rightW: n(j.rightW, DEFAULT_LAYOUT.rightW), timelineH: n(j.timelineH, DEFAULT_LAYOUT.timelineH) };
  } catch {
    return { ...DEFAULT_LAYOUT };
  }
}

export const useLayout = create<LayoutSizes>(() => load());

useLayout.subscribe((s) => {
  try {
    localStorage.setItem(KEY, JSON.stringify({ leftW: s.leftW, rightW: s.rightW, timelineH: s.timelineH }));
  } catch {
    /* private mode: sizes just are not remembered */
  }
});

/**
 * Sizes that fit a window of appW × appH: each side column within its limits
 * and the preview keeps at least `centerMin` px (the side being dragged wins
 * over the other one only down to the other's minimum).
 */
export function fitLayout(s: LayoutSizes, appW: number, appH: number, prefer: 'left' | 'right' = 'left'): LayoutSizes {
  const { side, timeline, centerMin, previewMinH } = LAYOUT_LIMITS;
  const clamp = (v: number, lo: number, hi: number) => Math.round(Math.min(hi, Math.max(lo, v)));
  let leftW = clamp(s.leftW, side.min, side.max);
  let rightW = clamp(s.rightW, side.min, side.max);
  const room = Math.max(0, appW - centerMin);
  if (leftW + rightW > room) {
    if (prefer === 'left') rightW = Math.max(side.min, room - leftW);
    else leftW = Math.max(side.min, room - rightW);
    if (leftW + rightW > room) {
      // still too wide: shrink both proportionally down to their minimum
      const k = room / (leftW + rightW);
      leftW = Math.max(side.min, Math.round(leftW * k));
      rightW = Math.max(side.min, Math.round(rightW * k));
    }
  }
  const timelineH = clamp(s.timelineH, timeline.min, Math.max(timeline.min, Math.min(timeline.max, appH - 48 - previewMinH)));
  return { leftW, rightW, timelineH };
}

export function setLayout(patch: Partial<LayoutSizes>): void {
  useLayout.setState(patch);
}

export function resetLayout(which: keyof LayoutSizes): void {
  useLayout.setState({ [which]: DEFAULT_LAYOUT[which] } as Partial<LayoutSizes>);
}
