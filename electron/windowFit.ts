// Pure helper of the main process (unit-tested).

/**
 * 2.4 C: window size that fits the screen's work area (laptops at 125–150 %
 * scale have about 1280 × 680 logical pixels; a fixed 1440 × 900 window went
 * past the taskbar). Big screens keep 1440 × 900.
 */
export function fitWindow(wa: { width: number; height: number }): { width: number; height: number; minWidth: number; minHeight: number; maximize: boolean } {
  const width = Math.min(1440, wa.width);
  const height = Math.min(900, wa.height);
  return { width, height, minWidth: Math.min(1100, wa.width), minHeight: Math.min(640, wa.height), maximize: wa.width < 1440 || wa.height < 900 };
}
