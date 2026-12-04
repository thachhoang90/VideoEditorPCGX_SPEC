// 2.4 B — host page of the graphics runtime: the same HTML for the preview
// iframe (srcdoc, sandboxed) and the offscreen export window (data: URL).
import RUNTIME from 'virtual:graphics-runtime';

export function hostHtml(): string {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="color-scheme" content="normal"></head><body><div id="stage"></div><div id="seq"></div><script>${RUNTIME}</script></body></html>`;
}
