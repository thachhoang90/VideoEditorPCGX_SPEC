// 2.4 B — font library of the graphics: checks that every candidate font (OFL
// Google Fonts from Fontsource) has all the Vietnamese letters in every style
// the app ships, drops the ones that do not, and writes
//   src/fonts/catalog.generated.ts   (the files Vite bundles, with unicode ranges)
//   docs/font-check.md               (the report, in Vietnamese)
// Usage: node scripts/fonts-catalog.mjs   (exit code 1 if fewer than 20 fonts pass)
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const fontkit = require('fontkit');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Candidates: package, group in the picker; static fonts list the weights
 * shipped. Bebas Neue and Caveat (devDependencies) have no Vietnamese subset:
 * they stay in the list to show the check dropping a font.
 */
const CANDIDATES = [
  // sans
  { pkg: '@fontsource/be-vietnam-pro', group: 'Không chân', weights: [400, 500, 600, 700, 800, 900], italic: [400, 700] },
  { pkg: '@fontsource-variable/inter', group: 'Không chân' },
  { pkg: '@fontsource-variable/roboto', group: 'Không chân' },
  { pkg: '@fontsource-variable/montserrat', group: 'Không chân' },
  { pkg: '@fontsource-variable/nunito', group: 'Không chân' },
  { pkg: '@fontsource-variable/lexend', group: 'Không chân' },
  { pkg: '@fontsource-variable/josefin-sans', group: 'Không chân' },
  { pkg: '@fontsource-variable/quicksand', group: 'Không chân' },
  // display
  { pkg: '@fontsource/anton', group: 'Tiêu đề', weights: [400] },
  { pkg: '@fontsource-variable/oswald', group: 'Tiêu đề' },
  { pkg: '@fontsource/bungee', group: 'Tiêu đề', weights: [400] },
  { pkg: '@fontsource/lobster', group: 'Tiêu đề', weights: [400] },
  { pkg: '@fontsource/paytone-one', group: 'Tiêu đề', weights: [400] },
  { pkg: '@fontsource/chakra-petch', group: 'Tiêu đề', weights: [400, 700], italic: [700] },
  { pkg: '@fontsource/bebas-neue', group: 'Tiêu đề', weights: [400] },
  // serif
  { pkg: '@fontsource-variable/playfair-display', group: 'Có chân' },
  { pkg: '@fontsource-variable/lora', group: 'Có chân' },
  { pkg: '@fontsource-variable/merriweather', group: 'Có chân' },
  { pkg: '@fontsource/cormorant-garamond', group: 'Có chân', weights: [500, 700], italic: [500, 700] },
  { pkg: '@fontsource-variable/eb-garamond', group: 'Có chân' },
  // handwriting
  { pkg: '@fontsource-variable/dancing-script', group: 'Viết tay' },
  { pkg: '@fontsource/pacifico', group: 'Viết tay', weights: [400] },
  { pkg: '@fontsource/patrick-hand', group: 'Viết tay', weights: [400] },
  { pkg: '@fontsource/charm', group: 'Viết tay', weights: [400, 700] },
  { pkg: '@fontsource/itim', group: 'Viết tay', weights: [400] },
  { pkg: '@fontsource-variable/caveat', group: 'Viết tay' },
  { pkg: '@fontsource/great-vibes', group: 'Viết tay', weights: [400] },
];

// Every Vietnamese letter (lower and upper case) + digits and common punctuation.
const VI_LOWER = 'aàáảãạăằắẳẵặâầấẩẫậbcdđeèéẻẽẹêềếểễệghiìíỉĩịklmnoòóỏõọôồốổỗộơờớởỡợpqrstuùúủũụưừứửữựvxyỳýỷỹỵ';
const REQUIRED = Array.from(new Set([...VI_LOWER, ...VI_LOWER.toUpperCase(), ...'0123456789.,!?:;"\'()-%&']));
const SUBSETS = ['latin', 'vietnamese'];

function pkgDir(pkg) {
  return path.join(ROOT, 'node_modules', pkg);
}

/** Faces shipped for a candidate: [{ weight, style, files: [{ subset, file }] }]. */
function facesOf(c, meta) {
  const dir = path.join(pkgDir(c.pkg), 'files');
  const variable = c.pkg.startsWith('@fontsource-variable/');
  const out = [];
  if (variable) {
    const w = meta.variable?.wght;
    const weight = w ? `${w.min} ${w.max}` : '400';
    for (const style of ['normal', 'italic']) {
      if (!meta.styles.includes(style)) continue;
      const files = SUBSETS.map((s) => ({ subset: s, file: `${meta.id}-${s}-wght-${style}.woff2` }));
      if (style === 'italic' && !files.every((f) => existsSync(path.join(dir, f.file)))) continue;
      out.push({ weight, style, files });
    }
  } else {
    for (const w of c.weights) out.push({ weight: String(w), style: 'normal', files: SUBSETS.map((s) => ({ subset: s, file: `${meta.id}-${s}-${w}-normal.woff2` })) });
    for (const w of c.italic ?? []) out.push({ weight: String(w), style: 'italic', files: SUBSETS.map((s) => ({ subset: s, file: `${meta.id}-${s}-${w}-italic.woff2` })) });
  }
  return out;
}

const report = [];
const passed = [];
for (const c of CANDIDATES) {
  const dir = pkgDir(c.pkg);
  if (!existsSync(dir)) {
    report.push({ c, family: c.pkg, ok: false, why: 'chưa cài gói' });
    continue;
  }
  const meta = JSON.parse(readFileSync(path.join(dir, 'metadata.json'), 'utf8'));
  const pj = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8'));
  const ranges = JSON.parse(readFileSync(path.join(dir, 'unicode.json'), 'utf8'));
  const license = meta.license?.type ?? pj.license;
  const row = { c, family: meta.family, version: pj.version, license, ok: true, why: '', faces: [], bytes: 0 };
  if (license !== 'OFL-1.1' && license !== 'Apache-2.0') {
    row.ok = false;
    row.why = `giấy phép ${license}`;
  }
  if (!meta.subsets.includes('vietnamese')) {
    row.ok = false;
    row.why = 'không có bộ ký tự tiếng Việt';
  }
  if (row.ok) {
    for (const face of facesOf(c, meta)) {
      const chars = new Set();
      for (const f of face.files) {
        const p = path.join(dir, 'files', f.file);
        if (!existsSync(p)) {
          row.ok = false;
          row.why = `thiếu file ${f.file}`;
          break;
        }
        row.bytes += readFileSync(p).length;
        const font = fontkit.openSync(p);
        for (const cp of font.characterSet) chars.add(cp);
      }
      if (!row.ok) break;
      const missing = REQUIRED.filter((ch) => !chars.has(ch.codePointAt(0)));
      if (missing.length) {
        row.ok = false;
        row.why = `kiểu ${face.weight} ${face.style} thiếu ${missing.length} ký tự: ${missing.slice(0, 12).join(' ')}`;
        break;
      }
      row.faces.push({ ...face, files: face.files.map((f) => ({ ...f, range: ranges[f.subset] })) });
    }
  }
  report.push(row);
  if (row.ok) passed.push(row);
}

// ---------- src/fonts/catalog.generated.ts ----------
const imports = [];
const fams = [];
let n = 0;
for (const r of passed) {
  const faces = r.faces.map((face) => {
    const files = face.files.map((f) => {
      const v = `f${n++}`;
      imports.push(`import ${v} from '${r.c.pkg}/files/${f.file}?url';`);
      return `{ url: ${v}, range: ${JSON.stringify(f.range)} }`;
    });
    return `      { weight: ${JSON.stringify(face.weight)}, style: ${JSON.stringify(face.style)}, files: [${files.join(', ')}] }`;
  });
  fams.push(`  {\n    family: ${JSON.stringify(r.family)},\n    group: ${JSON.stringify(r.c.group)},\n    variable: ${r.c.pkg.startsWith('@fontsource-variable/')},\n    license: ${JSON.stringify(r.license)},\n    pkg: ${JSON.stringify(`${r.c.pkg}@${r.version}`)},\n    faces: [\n${faces.join(',\n')},\n    ],\n  }`);
}
const ts = `// Generated by scripts/fonts-catalog.mjs — do not edit. ${passed.length} fonts with every
// Vietnamese letter in every shipped style (see docs/font-check.md).
${imports.join('\n')}
import type { CatalogFamily } from './types';

export const FONT_CATALOG: CatalogFamily[] = [
${fams.join(',\n')},
];
`;
writeFileSync(path.join(ROOT, 'src/fonts/catalog.generated.ts'), ts);

// ---------- docs/font-check.md ----------
const kb = (b) => `${Math.round(b / 1024)} KB`;
const lines = [
  '# Kiểm tra font tiếng Việt (2.4 giai đoạn B)',
  '',
  `Sinh bởi \`node scripts/fonts-catalog.mjs\`. Mỗi font ứng viên (Google Fonts qua Fontsource) được mở bằng fontkit. Với từng kiểu chữ app đóng gói (độ đậm, nghiêng), script gộp hai tập ký tự \`latin\` + \`vietnamese\` rồi kiểm tra đủ **${REQUIRED.length} ký tự**: mọi chữ cái tiếng Việt thường và hoa (ă â đ ê ô ơ ư và 5 dấu thanh), chữ số, dấu câu thường gặp. Thiếu một ký tự ở một kiểu là loại cả font.`,
  '',
  `Kết quả: **${passed.length}/${report.length} font đạt**, tổng file đóng gói ${kb(passed.reduce((a, r) => a + r.bytes, 0))}.`,
  '',
  '| Font | Nhóm | Kiểu đóng gói | Giấy phép | Gói | Kết quả |',
  '|---|---|---|---|---|---|',
  ...report.map((r) => `| ${r.family} | ${r.c.group} | ${(r.faces ?? []).map((f) => `${f.weight}${f.style === 'italic' ? ' nghiêng' : ''}`).join(', ') || '—'} | ${r.license ?? '?'} | \`${r.c.pkg}@${r.version ?? '?'}\` | ${r.ok ? 'Đạt' : `**Loại**: ${r.why}`} |`),
  '',
];
writeFileSync(path.join(ROOT, 'docs/font-check.md'), lines.join('\n'));

// ---------- public/licenses/fonts-OFL.txt ----------
// The SIL Open Font License asks that the copyright notice and the licence
// travel with the fonts: one file with each bundled font's LICENSE, copied by
// Vite into the build (web and app.asar).
const notices = [
  'Font chữ đóng gói trong Video Editor PCGX - thsky (2.4 giai đoạn B).',
  'Mỗi font dùng theo SIL Open Font License 1.1; văn bản giấy phép đầy đủ của từng font ở dưới.',
  'Nguồn: Google Fonts qua Fontsource (https://fontsource.org).',
  '',
];
for (const r of passed) {
  notices.push('='.repeat(78), `${r.family} — ${r.c.pkg}@${r.version} — ${r.license}`, '='.repeat(78), readFileSync(path.join(ROOT, 'node_modules', r.c.pkg, 'LICENSE'), 'utf8').trim(), '');
}
mkdirSync(path.join(ROOT, 'public/licenses'), { recursive: true });
writeFileSync(path.join(ROOT, 'public/licenses/fonts-OFL.txt'), notices.join('\n'));

for (const r of report) console.log(`${r.ok ? 'OK  ' : 'LOẠI'} ${r.family}${r.ok ? '' : ` — ${r.why}`}`);
console.log(`${passed.length}/${report.length} font đạt.`);
if (passed.length < 20) process.exit(1);
