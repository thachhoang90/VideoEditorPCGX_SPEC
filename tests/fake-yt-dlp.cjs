#!/usr/bin/env node
// Fake yt-dlp for the Electron smoke test (no network): answers --version and
// -U, and "downloads" by copying tests/fixtures/zoom_12s.mp4 to -P <dir> /
// -o <template>. 2.3.8: the behaviour is chosen by the file named in
// $FAKE_YTDLP_MODE_FILE (read at every call, so one app run can try several):
//   ok    – single file with picture + sound (default)
//   split – no single-file format: picture (bv*) and sound (ba) separately
//   bot   – YouTube asks for the "not a robot" check
// Every call's arguments are appended to $FAKE_YTDLP_LOG (one JSON per line).
const fs = require('fs');
const path = require('path');
const args = process.argv.slice(2);
if (process.env.FAKE_YTDLP_LOG) fs.appendFileSync(process.env.FAKE_YTDLP_LOG, JSON.stringify({ args, runAsNode: process.env.ELECTRON_RUN_AS_NODE || '' }) + '\n');
if (args.includes('--version')) {
  console.log('2099.01.01');
  process.exit(0);
}
if (args.includes('-U')) {
  console.log('yt-dlp is up to date (2099.01.01)');
  process.exit(0);
}
let mode = 'ok';
try {
  if (process.env.FAKE_YTDLP_MODE_FILE) mode = fs.readFileSync(process.env.FAKE_YTDLP_MODE_FILE, 'utf8').trim() || 'ok';
} catch {
  /* default */
}
const url = args[args.length - 1];
if (!/youtu/.test(url)) {
  console.error('ERROR: Unsupported URL');
  process.exit(1);
}
const fmt = args[args.indexOf('-f') + 1] || '';
const dir = args.includes('-P') ? args[args.indexOf('-P') + 1] : '';
const tpl = args[args.indexOf('-o') + 1];
if (mode === 'bot') {
  console.error('WARNING: [youtube] abcdefghijk: some warning');
  console.error("ERROR: [youtube] abcdefghijk: Sign in to confirm you’re not a bot. Use --cookies-from-browser or --cookies for the authentication.");
  process.exit(1);
}
if (mode === 'split' && fmt.startsWith('b[')) {
  console.error('ERROR: [youtube] abcdefghijk: Requested format is not available. Use --list-formats for a list of available formats');
  process.exit(1);
}
const ext = fmt.startsWith('ba') ? 'm4a' : 'mp4';
const out = path.join(dir, tpl.replace('%(ext)s', ext));
console.log('Video mẫu (giả lập)');
for (const p of [10, 55, 100]) console.log(`[download]  ${p.toFixed(1)}% of   1.00MiB`);
fs.copyFileSync(path.resolve(__dirname, 'fixtures/zoom_12s.mp4'), out);
