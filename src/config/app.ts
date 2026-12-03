// App-wide constants. User-facing settings live in src/storage/settings.ts.

export const APP_NAME = 'Video Editor PCGX - thsky';

/** Author mark shown in the user guide and at the bottom of Cài đặt (2.3.6). */
export const AUTHOR = 'ThachHoang';
export function authorLine(): string {
  return `V${__APP_VERSION__} by ${AUTHOR}`;
}

export const TARGET_DURATIONS = [15, 30, 45, 60, 90, 180];

export const ANALYSIS = {
  /** Max frames per second processed for scene / motion analysis. */
  sceneFps: 15,
  /** Subject tracking samples per second (spec: 2–4). */
  trackFps: 3,
  /** Person detector at most this many times per second (only when no face). */
  personFps: 0.5,
  /** Small analysis canvas size (≥ 128×129 px so Chrome keeps it GPU-backed). */
  canvasW: 256,
  canvasH: 144,
  /** Detection input size. */
  detectW: 384,
  detectH: 216,
  /** Thumbnail size. */
  thumbW: 128,
  thumbH: 72,
  /** Audio analysis rate (values per second). */
  audioRate: 50,
  /** Smoothing: dead zone as fraction of frame width. */
  deadZone: 0.05,
  /** Smoothing: max pan speed (fraction of frame width per second). */
  maxPanSpeed: 0.35,
  /** Minimum duration for a "two people far apart" flag. */
  wideMinDuration: 2,
};

export const ELEVENLABS = {
  baseUrl: 'https://api.elevenlabs.io',
  modelId: 'scribe_v2',
};

export const GEMINI = {
  baseUrl: 'https://generativelanguage.googleapis.com',
  /** Default model: current Flash model per Google docs at build time (2026-12). */
  defaultModel: 'gemini-3.8-flash',
  /** Fallback when the main model is overloaded (503) or rate-limited (429). */
  defaultFallbackModel: 'gemini-3.5-flash-lite',
  /** Inline request payload limit we allow before switching to the Files API. */
  inlineLimitBytes: 15 * 1024 * 1024,
};

export const AUTOSAVE_INTERVAL_MS = 30_000;
