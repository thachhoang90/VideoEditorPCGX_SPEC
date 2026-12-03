#!/usr/bin/env node
// Fake yt-dlp for the Electron smoke test (no network): answers --version and
// "downloads" by copying tests/fixtures/zoom_12s.mp4 to the -o template,
// printing what yt-dlp prints with --print title --print after_move:filepath.
const fs = require('fs');
const path = require('path');
const args = process.argv.slice(2);
if (args.includes('--version')) {
  console.log('2099.01.01-fake');
  process.exit(0);
}
const url = args[args.length - 1];
if (!/youtu/.test(url)) {
  console.error('ERROR: Unsupported URL');
  process.exit(1);
}
const out = args[args.indexOf('-o') + 1].replace('%(ext)s', 'mp4');
console.log('Video mẫu (giả lập)');
for (const p of [10, 55, 100]) console.log(`[download]  ${p.toFixed(1)}% of   1.00MiB`);
fs.copyFileSync(path.resolve(__dirname, 'fixtures/zoom_12s.mp4'), out);
console.log(out);
