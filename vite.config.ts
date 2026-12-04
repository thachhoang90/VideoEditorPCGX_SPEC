/// <reference types="vitest/config" />
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { build as esbuild } from 'esbuild';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };

/**
 * 2.4 B: the HTML graphics runtime (src/graphics/runtime/main.ts) bundled to
 * one IIFE script, exported as a string by "virtual:graphics-runtime". The app
 * puts it inline in the host page of the preview iframe (srcdoc) and of the
 * offscreen export window: no file to fetch, so no CORS from an opaque origin.
 */
function graphicsRuntime(): Plugin {
  const id = 'virtual:graphics-runtime';
  const resolved = '\0' + id;
  const entry = fileURLToPath(new URL('./src/graphics/runtime/main.ts', import.meta.url));
  return {
    name: 'graphics-runtime',
    resolveId(s) {
      return s === id ? resolved : null;
    },
    async load(s) {
      if (s !== resolved) return null;
      const r = await esbuild({ entryPoints: [entry], bundle: true, write: false, format: 'iife', minify: true, target: 'chrome120', charset: 'utf8', legalComments: 'none', metafile: true });
      for (const f of Object.keys(r.metafile!.inputs)) this.addWatchFile(path.resolve(f));
      const code = r.outputFiles![0].text.replace(/<\/script/gi, '<\\/script');
      return `export default ${JSON.stringify(code)};`;
    },
  };
}

// BASE_PATH is set by the GitHub Pages workflow to "/<repo-name>/".
// The Electron build is served from app://bundle/ so it uses "/".
export default defineConfig(({ mode }) => ({
  base: mode === 'electron' ? '/' : process.env.BASE_PATH || '/',
  plugins: [react(), graphicsRuntime()],
  worker: { format: 'es' },
  build: {
    target: 'es2022',
    outDir: 'dist',
    sourcemap: false,
    chunkSizeWarningLimit: 4000,
  },
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  test: {
    include: ['tests/unit/**/*.test.ts'],
    environment: 'node',
  },
}));
