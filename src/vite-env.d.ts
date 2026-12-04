/// <reference types="vite/client" />

declare const __APP_VERSION__: string;

declare module 'virtual:graphics-runtime' {
  /** The graphics runtime bundled as one IIFE script (vite.config.ts). */
  const code: string;
  export default code;
}
