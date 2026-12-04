// 2.4 — tools shipped with the Windows installer (not with the portable "lite"):
//   ffmpeg.exe, ffprobe.exe  FFmpeg 8.1.1 "essentials" static build by gyan.dev
//                            (GPL v3), from the GyanD/codexffmpeg GitHub mirror
//   yt-dlp.exe               yt-dlp (Unlicense); the app copies it to its data
//                            folder on first use and updates that copy itself
// Pinned versions, verified by SHA-256. Output: build/tools/win/ with the three
// programs, their licences (licenses/) and tools.json (versions, sources,
// hashes). Downloads are cached in build/tools/cache/.
// Usage: node scripts/fetch-tools.mjs   (needs curl; unzip on Linux / macOS,
// the built-in tar on Windows)
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const TOOLS = {
  ffmpeg: {
    version: '8.1.1',
    build: '8.1.1-essentials_build-www.gyan.dev',
    url: 'https://github.com/GyanD/codexffmpeg/releases/download/8.1.1/ffmpeg-8.1.1-essentials_build.zip',
    sha256: '6f58ce889f59c311410f7d2b18895b33c03456463486f3b1ebc93d97a0f54541',
    folder: 'ffmpeg-8.1.1-essentials_build',
    license: 'GPL-3.0-or-later (bản build có libx264, libx265…)',
    source: 'https://github.com/FFmpeg/FFmpeg/commit/239f2c733d',
    homepage: 'https://www.gyan.dev/ffmpeg/builds/',
  },
  ytdlp: {
    version: '2026.11.23',
    url: 'https://github.com/yt-dlp/yt-dlp/releases/download/2026.11.23/yt-dlp.exe',
    sha256: '622ed48023cac1daa52a3bf3a6ac38f03514de214b5f0fa069389fd0f6d17e5c',
    licenseUrl: 'https://raw.githubusercontent.com/yt-dlp/yt-dlp/2026.11.23/LICENSE',
    // Python, curl-cffi, mutagen (GPL-2.0+), certifi (MPL-2.0)… inside the PyInstaller .exe
    thirdPartyUrl: 'https://raw.githubusercontent.com/yt-dlp/yt-dlp/2026.11.23/THIRD_PARTY_LICENSES.txt',
    license: 'Unlicense',
    source: 'https://github.com/yt-dlp/yt-dlp/tree/2026.11.23',
  },
};

const self = fileURLToPath(import.meta.url);
const root = path.resolve(path.dirname(self), '..');
const out = path.join(root, 'build/tools/win');
const cache = path.join(root, 'build/tools/cache');

function sha256(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex');
}

function download(url, file, hash) {
  if (existsSync(file) && (!hash || sha256(file) === hash)) return file;
  console.log(`Tải ${url}`);
  const tmp = `${file}.part`;
  execFileSync('curl', ['-fL', '--retry', '4', '--retry-delay', '3', '--silent', '--show-error', '-o', tmp, url], { stdio: 'inherit' });
  const got = hash ? sha256(tmp) : null;
  if (hash && got !== hash) {
    rmSync(tmp, { force: true });
    throw new Error(`SHA-256 không khớp cho ${url}\n  cần ${hash}\n  nhận ${got}`);
  }
  rmSync(file, { force: true });
  copyFileSync(tmp, file);
  rmSync(tmp, { force: true });
  return file;
}

function unzip(zip, members, dest) {
  if (process.platform === 'win32') execFileSync('tar', ['-xf', zip, '-C', dest, ...members], { stdio: 'inherit' });
  else execFileSync('unzip', ['-o', '-q', zip, ...members, '-d', dest], { stdio: 'inherit' });
}

export function fetchTools() {
  mkdirSync(cache, { recursive: true });
  rmSync(out, { recursive: true, force: true });
  mkdirSync(path.join(out, 'licenses'), { recursive: true });

  // FFmpeg
  const f = TOOLS.ffmpeg;
  const zip = download(f.url, path.join(cache, path.basename(f.url)), f.sha256);
  const tmp = path.join(cache, 'unzip');
  rmSync(tmp, { recursive: true, force: true });
  mkdirSync(tmp, { recursive: true });
  const members = ['bin/ffmpeg.exe', 'bin/ffprobe.exe', 'LICENSE', 'README.txt'].map((m) => `${f.folder}/${m}`);
  unzip(zip, members, tmp);
  copyFileSync(path.join(tmp, f.folder, 'bin/ffmpeg.exe'), path.join(out, 'ffmpeg.exe'));
  copyFileSync(path.join(tmp, f.folder, 'bin/ffprobe.exe'), path.join(out, 'ffprobe.exe'));
  copyFileSync(path.join(tmp, f.folder, 'LICENSE'), path.join(out, 'licenses/FFmpeg-LICENSE-GPLv3.txt'));
  copyFileSync(path.join(tmp, f.folder, 'README.txt'), path.join(out, 'licenses/FFmpeg-build-README.txt'));
  rmSync(tmp, { recursive: true, force: true });

  // yt-dlp
  const y = TOOLS.ytdlp;
  copyFileSync(download(y.url, path.join(cache, `yt-dlp-${y.version}.exe`), y.sha256), path.join(out, 'yt-dlp.exe'));
  copyFileSync(download(y.licenseUrl, path.join(cache, `yt-dlp-${y.version}-LICENSE`)), path.join(out, 'licenses/yt-dlp-LICENSE-Unlicense.txt'));
  copyFileSync(download(y.thirdPartyUrl, path.join(cache, `yt-dlp-${y.version}-THIRD_PARTY_LICENSES.txt`)), path.join(out, 'licenses/yt-dlp-THIRD_PARTY_LICENSES.txt'));

  const manifest = {
    note: 'Công cụ đi kèm bản cài đặt Video Editor PCGX (không có trong bản portable lite). Chạy như chương trình riêng; app không liên kết thư viện của chúng.',
    ffmpeg: { version: f.build, files: ['ffmpeg.exe', 'ffprobe.exe'], license: f.license, licenseFile: 'licenses/FFmpeg-LICENSE-GPLv3.txt', sourceCode: f.source, build: f.homepage, download: f.url, sha256Zip: f.sha256 },
    'yt-dlp': { version: y.version, files: ['yt-dlp.exe'], license: y.license, licenseFile: 'licenses/yt-dlp-LICENSE-Unlicense.txt', thirdParty: 'licenses/yt-dlp-THIRD_PARTY_LICENSES.txt', sourceCode: y.source, download: y.url, sha256: y.sha256 },
  };
  writeFileSync(path.join(out, 'tools.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  writeFileSync(
    path.join(out, 'licenses/README.txt'),
    [
      'Công cụ đi kèm Video Editor PCGX (bản cài đặt)',
      '',
      `FFmpeg ${f.build} (ffmpeg.exe, ffprobe.exe)`,
      `  Giấy phép: GNU GPL phiên bản 3 (FFmpeg-LICENSE-GPLv3.txt). Cấu hình build: FFmpeg-build-README.txt.`,
      `  Mã nguồn đúng phiên bản: ${f.source}`,
      `  Bản build: ${f.homepage} (mirror: ${f.url})`,
      '',
      `yt-dlp ${y.version} (yt-dlp.exe)`,
      `  Giấy phép: Unlicense (yt-dlp-LICENSE-Unlicense.txt). Mã nguồn: ${y.source}`,
      '  File .exe đóng gói bằng PyInstaller, có kèm Python và các thư viện khác (mutagen GPL-2.0+, certifi MPL-2.0,',
      '  curl-cffi MIT…): xem yt-dlp-THIRD_PARTY_LICENSES.txt.',
      '  App chép yt-dlp.exe vào thư mục dữ liệu và tự cập nhật bản đó (yt-dlp -U).',
      '',
      'Video Editor PCGX gọi các chương trình này như tiến trình riêng, không liên kết mã của chúng.',
      '',
    ].join('\r\n'),
  );
  const size = ['ffmpeg.exe', 'ffprobe.exe', 'yt-dlp.exe'].reduce((s, n) => s + statSync(path.join(out, n)).size, 0);
  console.log(`Đã chuẩn bị ${out} (${(size / 1048576).toFixed(0)} MB): FFmpeg ${f.build}, yt-dlp ${y.version}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === self) fetchTools();
