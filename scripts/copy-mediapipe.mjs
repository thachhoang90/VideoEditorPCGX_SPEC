// Copy MediaPipe Tasks Vision wasm files from node_modules into public/mediapipe
// so the app (web and portable) loads them locally, never from a CDN.
import { cpSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'node_modules', '@mediapipe', 'tasks-vision', 'wasm');
const dst = join(root, 'public', 'mediapipe');
if (!existsSync(src)) {
  console.error('Không tìm thấy @mediapipe/tasks-vision/wasm. Hãy chạy npm install.');
  process.exit(1);
}
mkdirSync(dst, { recursive: true });
for (const f of ['vision_wasm_module_internal.js', 'vision_wasm_module_internal.wasm']) {
  cpSync(join(src, f), join(dst, f));
}
console.log('Đã copy MediaPipe wasm vào public/mediapipe');
