// Aspect ratio presets. Add new presets (e.g. 1:1, 4:5) here; the UI and
// export resolution logic pick them up automatically.

export interface AspectPreset {
  id: string;
  label: string;
  w: number;
  h: number;
}

export const ASPECT_PRESETS: AspectPreset[] = [
  { id: '9:16', label: '9:16', w: 9, h: 16 },
  { id: '3:4', label: '3:4', w: 3, h: 4 },
  // { id: '1:1', label: '1:1', w: 1, h: 1 },
  // { id: '4:5', label: '4:5', w: 4, h: 5 },
];

export const FREE_ASPECT_ID = 'free';
export const DEFAULT_ASPECT = { preset: '9:16', w: 9, h: 16 } as const;

export function findPreset(id: string): AspectPreset | undefined {
  return ASPECT_PRESETS.find((p) => p.id === id);
}
