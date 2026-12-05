// 2.4 — tool manager (FFmpeg / ffprobe / yt-dlp): lookup order, versions,
// app update versions, proxy / loudness / denoise command lines. The last
// block runs the real ffmpeg of this machine (skipped when there is none):
// 2-pass loudnorm must land at −14 LUFS ± 1, the proxy must be H.264.
import { describe, expect, it } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  audioPostArgs,
  compareAppVersions,
  compareYtdlp,
  DENOISE_FILTER,
  envVar,
  explainFfmpeg,
  loudnormApplyFilter,
  loudnormMeasureFilter,
  LOUDNESS_CHECK_FILTER,
  parseTruePeak,
  truePeakTrim,
  TRUE_PEAK_MAX,
  measureArgs,
  parseDuration,
  parseEbur128,
  parseLatestYml,
  parseLoudnorm,
  parseProgressSeconds,
  parseToolVersion,
  proxyArgs,
  proxyFileName,
  shortVersion,
  toolCandidates,
  ytdlpMergeArgs,
  YT_MERGED_FORMAT,
} from '../../electron/toolsCore';

const dirs = { env: {}, bundledDir: 'C:\\app\\resources\\tools', dataDir: 'C:\\Users\\u\\AppData\\Roaming\\pcgx\\bin', platform: 'win32' };

describe('tìm công cụ', () => {
  it('FFmpeg: bản đi kèm trước, rồi thư mục dữ liệu, rồi PATH', () => {
    const c = toolCandidates('ffmpeg', dirs);
    expect(c.map((x) => x.origin)).toEqual(['bundled', 'data', 'system']);
    expect(c[0].path.endsWith('ffmpeg.exe')).toBe(true);
  });
  it('yt-dlp: bản trong thư mục dữ liệu trước (bản tự cập nhật), rồi bản đi kèm', () => {
    expect(toolCandidates('yt-dlp', dirs).map((x) => x.origin)).toEqual(['data', 'bundled', 'system']);
  });
  it('biến môi trường đứng đầu (chế độ thử); bản lite không có thư mục đi kèm', () => {
    const c = toolCandidates('ffprobe', { ...dirs, bundledDir: null, env: { PCGX_FFPROBE: '/x/ffprobe' } });
    expect(c.map((x) => x.origin)).toEqual(['env', 'data', 'system']);
    expect(envVar('yt-dlp')).toBe('PCGX_YTDLP');
    expect(envVar('ffmpeg')).toBe('PCGX_FFMPEG');
  });
  it('Linux / macOS: không có đuôi .exe', () => {
    expect(toolCandidates('ffmpeg', { ...dirs, platform: 'linux', bundledDir: '/opt/app/tools', dataDir: '/home/u/.config/pcgx/bin' })[0].path).toMatch(/[\\/]ffmpeg$/);
  });
});

describe('phiên bản', () => {
  it('đọc phiên bản từ đầu ra của công cụ', () => {
    expect(parseToolVersion('ffmpeg', 'ffmpeg version 8.1.1-essentials_build-www.gyan.dev Copyright (c) 2000-2026')).toBe('8.1.1-essentials_build-www.gyan.dev');
    expect(parseToolVersion('ffprobe', 'ffprobe version n8.1.1 Copyright')).toBe('n8.1.1');
    expect(parseToolVersion('yt-dlp', '2026.11.23\n')).toBe('2026.11.23');
    expect(parseToolVersion('yt-dlp', 'Traceback')).toBeNull();
    expect(shortVersion('8.1.1-essentials_build-www.gyan.dev')).toBe('8.1.1');
    expect(shortVersion('n8.1.1')).toBe('8.1.1');
    expect(shortVersion('N-118000-gabc')).toBe('N-118000-gabc');
  });
  it('so phiên bản yt-dlp (ngày, có bản nightly)', () => {
    expect(compareYtdlp('2026.11.23', '2026.10.30')).toBe(1);
    expect(compareYtdlp('2026.11.23', '2026.11.23.123456')).toBe(-1);
    expect(compareYtdlp('2026.01.02', '2026.1.2')).toBe(0);
    expect(compareYtdlp(null, '2026.01.01')).toBe(-1);
  });
  it('so phiên bản app và đọc latest.yml', () => {
    expect(compareAppVersions('2.4.0', '2.3.8')).toBe(1);
    expect(compareAppVersions('v2.3.8', '2.3.8')).toBe(0);
    expect(compareAppVersions('2.4.0-beta.1', '2.4.0')).toBe(-1);
    expect(compareAppVersions('2.10.0', '2.9.9')).toBe(1);
    expect(parseLatestYml("version: 2.4.0\nfiles:\n  - url: Video-Editor-PCGX-Setup-2.4.0.exe\n    sha512: abc\npath: x\n")).toBe('2.4.0');
    expect(parseLatestYml("version: '2.4.1-beta.2'\n")).toBe('2.4.1-beta.2');
    expect(parseLatestYml('<html>Not Found</html>')).toBeNull();
  });
});

describe('lệnh FFmpeg', () => {
  it('tiến độ và thời lượng', () => {
    expect(parseProgressSeconds('out_time_us=12500000')).toBe(12.5);
    expect(parseProgressSeconds('out_time=00:01:02.500000')).toBeCloseTo(62.5);
    expect(parseProgressSeconds('progress=continue')).toBeNull();
    expect(parseDuration('  Duration: 00:03:00.04, start: 0.000000')).toBeCloseTo(180.04);
  });
  it('tên bản proxy: cùng file → cùng tên; khác ngày sửa → khác tên', () => {
    const a = proxyFileName('/v/Quay màn hình (1).MOV', 1000, 1700000000000);
    expect(a).toMatch(/^Quay_màn_hình_1_-[0-9a-f]{16}\.proxy\.mp4$/);
    expect(proxyFileName('/v/Quay màn hình (1).MOV', 1000, 1700000000000)).toBe(a);
    expect(proxyFileName('/v/Quay màn hình (1).MOV', 1000, 1700000001000)).not.toBe(a);
  });
  it('proxy H.264: giữ cỡ (≤ 4K), 8-bit 4:2:0, AAC, faststart, báo tiến độ', () => {
    const a = proxyArgs('in.mov', 'out.mp4');
    expect(a.join(' ')).toContain('-c:v libx264');
    expect(a.join(' ')).toContain("scale='min(3840,iw)':-2");
    expect(a.join(' ')).toContain('format=yuv420p');
    expect(a).toContain('0:a:0?');
    expect(a.slice(-3)).toEqual(['-progress', 'pipe:1', 'out.mp4']);
  });
  it('chuẩn hóa âm lượng 2 lượt: đo rồi áp với số đo, tuyến tính', () => {
    expect(loudnormMeasureFilter(false)).toBe('loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json');
    expect(loudnormMeasureFilter(true).startsWith(`${DENOISE_FILTER},loudnorm`)).toBe(true);
    const log = `[Parsed_loudnorm_0 @ 0x1]\n{\n\t"input_i" : "-23.41",\n\t"input_tp" : "-6.02",\n\t"input_lra" : "3.10",\n\t"input_thresh" : "-33.55",\n\t"output_i" : "-14.2",\n\t"normalization_type" : "dynamic",\n\t"target_offset" : "0.21"\n}\n`;
    const m = parseLoudnorm(log)!;
    expect(m).toEqual({ input_i: '-23.41', input_tp: '-6.02', input_lra: '3.10', input_thresh: '-33.55', target_offset: '0.21' });
    const f = loudnormApplyFilter(m, false);
    expect(f).toContain('measured_I=-23.41');
    expect(f).toContain('offset=0.21');
    expect(f).toContain('linear=true');
    // 2.4 E: a steady sound measures LRA 0, which FFmpeg reads as "not measured" (dynamic mode)
    expect(loudnormApplyFilter({ ...m, input_lra: '0.00' }, false)).toContain('measured_LRA=0.1:');
    expect(f).toContain('measured_LRA=3.1:');
    expect(parseLoudnorm('{"input_i" : "-inf"}')).toBeNull();
    expect(parseLoudnorm('nothing')).toBeNull();
  });
  it('ghi lại tiếng của file xuất: hình chép nguyên, AAC 48 kHz', () => {
    const a = audioPostArgs('x.mp4', 'y.mp4', 'anull', 192000).join(' ');
    expect(a).toContain('-c:v copy');
    expect(a).toContain('-ar 48000');
    expect(a).toContain('-b:a 192k');
    expect(measureArgs('x.mp4', 'ebur128').slice(-3)).toEqual(['-f', 'null', '-']);
  });
  it('đọc độ to tích hợp từ ebur128, giải thích lỗi FFmpeg bằng tiếng Việt', () => {
    expect(parseEbur128('t: 1 M: -20 S: -20 I: -30.0 LUFS\n[Parsed_ebur128_0] Summary:\n\n  Integrated loudness:\n    I:         -14.1 LUFS\n')).toBe(-14.1);
    expect(explainFfmpeg('Error: No space left on device')).toMatch(/Ổ đĩa đầy/);
    expect(explainFfmpeg("Stream map '0:a:0' matches no streams.")).toMatch(/không có luồng âm thanh/);
    expect(explainFfmpeg('???')).toMatch(/FFmpeg báo lỗi/);
  });
  it('2.4 D: đọc đỉnh thật từ ebur128, tính mức hạ để đỉnh ≤ −1 dBTP', () => {
    const log = '[Parsed_ebur128_0] Summary:\n\n  Integrated loudness:\n    I:         -14.2 LUFS\n    Threshold: -24.3 LUFS\n\n  True peak:\n    Peak:        -0.6 dBFS\n';
    expect(parseTruePeak(log)).toBe(-0.6);
    expect(parseEbur128(log)).toBe(-14.2);
    expect(parseTruePeak('Summary:\n  True peak:\n    Peak:       -inf dBFS\n')).toBeNull();
    expect(TRUE_PEAK_MAX).toBe(-1);
    expect(truePeakTrim(-0.6)).toBe(-0.6);
    expect(truePeakTrim(0.4)).toBe(-1.6);
    expect(truePeakTrim(-1)).toBe(0);
    expect(truePeakTrim(-3)).toBe(0);
    expect(truePeakTrim(undefined)).toBe(0);
  });
  it('yt-dlp tải hình + tiếng tốt nhất (≤ 1080p) rồi ghép bằng FFmpeg của app', () => {
    expect(YT_MERGED_FORMAT).toBe('bv*+ba/b');
    expect(ytdlpMergeArgs('C:\\app\\ffmpeg.exe')).toEqual(['-S', 'res:1080,fps,vcodec:h264,acodec:aac', '--merge-output-format', 'mp4', '--ffmpeg-location', 'C:\\app\\ffmpeg.exe']);
  });
});

const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;

describe.skipIf(!hasFfmpeg)('chạy FFmpeg thật', () => {
  const ff = (args: string[]) => spawnSync('ffmpeg', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

  it('loudnorm 2 lượt đưa tiếng nhỏ (≈ −30 LUFS) về −14 LUFS ± 1, có lọc ồn', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'pcgx-loud-'));
    try {
      const src = path.join(dir, 'quiet.mp4');
      // voice-like sound with hiss: 220 Hz tone, tremolo, quiet pink noise
      execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=160x90:r=10:d=8', '-f', 'lavfi', '-i', 'sine=f=220:d=8,tremolo=f=3:d=0.7,volume=0.03', '-f', 'lavfi', '-i', 'anoisesrc=c=pink:a=0.004:d=8', '-filter_complex', '[1:a][2:a]amix=inputs=2:normalize=0[a]', '-map', '0:v', '-map', '[a]', '-c:v', 'libx264', '-c:a', 'aac', '-shortest', src]);
      const before = parseEbur128(ff(['-hide_banner', '-nostats', '-i', src, '-map', '0:a:0', '-af', 'ebur128', '-f', 'null', '-']).stderr)!;
      const m = parseLoudnorm(ff(measureArgs(src, loudnormMeasureFilter(true))).stderr);
      expect(m).not.toBeNull();
      const out = path.join(dir, 'out.mp4');
      const r = ff(audioPostArgs(src, out, loudnormApplyFilter(m!, true), 192000));
      expect(r.status).toBe(0);
      const after = parseEbur128(ff(['-hide_banner', '-nostats', '-i', out, '-map', '0:a:0', '-af', 'ebur128', '-f', 'null', '-']).stderr)!;
      expect(before).toBeLessThan(-24);
      expect(Math.abs(after - -14)).toBeLessThan(1);
      // the picture is copied as is
      const probe = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=codec_name', '-of', 'csv=p=0', out], { encoding: 'utf8' }).trim();
      expect(probe).toBe('h264');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);

  it('2.4 D: giọng + tiếng hiệu ứng to → −14 LUFS ± 1 và đỉnh thật ≤ −1 dBTP (có lượt hạ đỉnh khi cần)', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'pcgx-tp-'));
    try {
      const src = path.join(dir, 'sfx.mp4');
      // voice-like tone (3 s on / 1 s off) + a sharp 1.8 kHz "pop" every 1,3 s near full scale
      const expr = "0.12*sin(2*PI*220*t)*(0.6+0.4*sin(2*PI*3*t))*lt(mod(t\\,4)\\,3)+0.7*sin(2*PI*1800*t)*exp(-60*mod(t\\,1.3))*lt(mod(t\\,1.3)\\,0.08)";
      execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=160x90:r=10:d=12', '-f', 'lavfi', '-i', `aevalsrc=exprs='${expr}':s=48000:d=12`, '-map', '0:v', '-map', '1:a', '-c:v', 'libx264', '-c:a', 'aac', '-b:a', '192k', '-shortest', src]);
      const m = parseLoudnorm(ff(measureArgs(src, loudnormMeasureFilter(false))).stderr)!;
      const filter = loudnormApplyFilter(m, false);
      const out = path.join(dir, 'out.mp4');
      expect(ff(audioPostArgs(src, out, filter, 192000)).status).toBe(0);
      let check = ff(measureArgs(out, LOUDNESS_CHECK_FILTER)).stderr;
      const trim = truePeakTrim(parseTruePeak(check));
      if (trim < 0) {
        // the same steps as electron/tools.ts audioPost
        expect(ff(audioPostArgs(src, out, `${filter},volume=${trim}dB`, 192000)).status).toBe(0);
        check = ff(measureArgs(out, LOUDNESS_CHECK_FILTER)).stderr;
      }
      const I = parseEbur128(check)!;
      const tp = parseTruePeak(check)!;
      expect(Math.abs(I - -14)).toBeLessThan(1);
      expect(tp).toBeLessThanOrEqual(TRUE_PEAK_MAX);
      // the trim pass itself: a "hot" file (pops at full scale, true peak above −1 dBTP once encoded)
      const hot = path.join(dir, 'hot.mp4');
      const hotExpr = "0.3*sin(2*PI*220*t)+0.98*sin(2*PI*2500*t)*exp(-40*mod(t\\,1.1))*lt(mod(t\\,1.1)\\,0.1)";
      execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=160x90:r=10:d=6', '-f', 'lavfi', '-i', `aevalsrc=exprs='${hotExpr}':s=48000:d=6`, '-map', '0:v', '-map', '1:a', '-c:v', 'libx264', '-c:a', 'aac', '-b:a', '192k', '-shortest', hot]);
      const hotTp = parseTruePeak(ff(measureArgs(hot, LOUDNESS_CHECK_FILTER)).stderr)!;
      expect(hotTp).toBeGreaterThan(TRUE_PEAK_MAX);
      const hotOut = path.join(dir, 'hot-out.mp4');
      expect(ff(audioPostArgs(hot, hotOut, `anull,volume=${truePeakTrim(hotTp)}dB`, 192000)).status).toBe(0);
      expect(parseTruePeak(ff(measureArgs(hotOut, LOUDNESS_CHECK_FILTER)).stderr)!).toBeLessThanOrEqual(TRUE_PEAK_MAX);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 90_000);

  it('proxy của video HEVC là H.264 cùng cỡ, giữ tiếng', () => {
    const hevc = path.resolve('tests/fixtures/sample_hevc.mp4');
    if (spawnSync('ffprobe', ['-v', 'error', hevc]).status !== 0) return;
    const dir = mkdtempSync(path.join(tmpdir(), 'pcgx-proxy-'));
    try {
      const out = path.join(dir, 'p.mp4');
      const r = ff(proxyArgs(hevc, out));
      expect(r.status).toBe(0);
      const progress = r.stdout.split('\n').map(parseProgressSeconds).filter((x) => x !== null);
      expect(progress.length).toBeGreaterThan(0);
      const info = (f: string) => execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=codec_name,width,height,pix_fmt', '-of', 'csv=p=0', f], { encoding: 'utf8' }).trim();
      const [codecIn, wIn, hIn] = info(hevc).split(',');
      const [codec, w, h, pix] = info(out).split(',');
      expect(codecIn).toBe('hevc');
      expect([codec, w, h, pix]).toEqual(['h264', wIn, hIn, 'yuv420p']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);
});
