// 2.4 E — "AI đạo diễn đồ họa" (pure part): what is sent to the AI (prompt,
// template catalogue, words with their index and time, style kit, density),
// the JSON Schema of the answer, the answer turned into a graphics plan
// (src/graphics/plan.ts checks and clamps it), and the mock answer used by
// ?mockAI=1. No network here: the providers are in src/ai/director.ts.
import { SFX_KINDS } from '../core/sfx';
import type { GraphicParamValue, SubtitleCue, TranscriptWord } from '../core/types';
import { cueWords, cueWordTimes, TEMPLATES } from './model';
import { DENSITY_LABEL, DENSITY_RULES, parseGraphicsPlan, PLAN_RICH_MAX, PLAN_TEXT_MAX, type GraphicsPlan, type PlanDensity } from './plan';
import type { StyleKit } from './theme';
import type { ParamSpec, TemplateDef } from './types';

/** Most words sent in one request (about 20 minutes of speech). */
export const DIRECTOR_MAX_WORDS = 3000;

export interface DirectorInput {
  /** Words in timeline time (indices = what the plan refers to). */
  words: TranscriptWord[];
  /** Timeline length (s). */
  duration: number;
  kit: StyleKit | null;
  density: PlanDensity;
  /** Output frame (w:h). */
  aspect: { w: number; h: number };
  /** Names of the media library (context only). */
  media?: Array<{ name: string; kind: string }>;
  templates?: TemplateDef[];
}

// ---------------- prompt ----------------

const SKIP_KEYS = new Set(['icon', 'initials', 'replyInitials', 'trendIcon']);
const TYPE_LABEL: Record<string, string> = { text: 'chữ', richtext: 'chữ định dạng', list: 'danh sách' };

function textParams(def: TemplateDef): ParamSpec[] {
  return def.schema.params.filter((p) => (p.type === 'text' || p.type === 'richtext' || p.type === 'list') && !SKIP_KEYS.has(p.key));
}

/** One line per template: id, name, group, length, description, text parameters, presets. */
export function templateCatalog(defs: TemplateDef[] = TEMPLATES): string {
  return defs
    .map((d) => {
      const texts = textParams(d)
        .map((p) => `${p.key} (${TYPE_LABEL[p.type]}${p.type === 'list' ? `, mỗi dòng một mục${p.fields?.length ? `: ${p.fields.join(' | ')}` : ''}` : ''})`)
        .join(', ');
      const presets = (d.meta.presets ?? []).map((p) => `${p.id} = ${p.name}`).join('; ');
      const kind = d.meta.layout === 'punch' ? ' [phóng to — dùng "zooms"]' : d.meta.layout ? ' [bố cục, đổi cả khung video]' : '';
      return `- ${d.id} — ${d.meta.name}${kind} (${d.meta.group}, ${d.meta.defaultDuration} s): ${d.meta.description}${texts ? ` Tham số chữ: ${texts}.` : ''}${presets ? ` Kiểu: ${presets}.` : ''}`;
    })
    .join('\n');
}

/** Words for the prompt: "index chữ@giây" one per line. */
export function wordLines(words: TranscriptWord[], max = DIRECTOR_MAX_WORDS): string {
  return words
    .slice(0, max)
    .map((w, i) => `${i} ${w.text.replace(/\s+/g, ' ')}@${w.start.toFixed(2)}`)
    .join('\n');
}

export const DIRECTOR_SYSTEM = `Bạn là đạo diễn đồ họa chuyển động cho video nói chuyện (YouTube, TikTok, Facebook Reels), làm việc như một biên tập viên CapCut chuyên nghiệp.
Nhiệm vụ: đọc lời nói (từng từ có số thứ tự và thời điểm) rồi lên kế hoạch đồ họa minh họa: tiêu đề, thẻ ý chính, số liệu, danh sách, câu trích, nhãn, phóng to vào lúc nhấn mạnh, tiếng hiệu ứng.
Quy tắc bắt buộc:
1. Chỉ dùng mẫu có trong danh sách, đúng mã (template) và đúng tên tham số.
2. Thời điểm theo từ: "word" là số thứ tự của từ mà đồ họa xuất hiện (đúng lúc người nói nói ý đó), "wordEnd" là từ cuối mà đồ họa còn ở lại (thường 2–4 giây sau).
3. Chữ trên đồ họa NGẮN: tiêu đề ≤ 8 từ, nhãn và ý ≤ 6 từ, danh sách ≤ 5 dòng mỗi dòng ≤ 5 từ. Tóm ý, không chép nguyên câu. Viết đúng chính tả tiếng Việt có dấu. Không bịa số liệu: chỉ dùng số người nói nhắc tới.
4. Đồ họa đầu tiên là một tiêu đề hook trong 3 giây đầu.
5. Người nói thường ở giữa khung: đặt "position" top hoặc bottom cho thẻ và chữ, tránh che mặt.
6. "emphasis" của từng đồ họa: 1–2 từ khóa trong chữ của nó để tô màu nhấn. "emphasis" chung: số thứ tự các từ khóa quan trọng trong lời nói để phụ đề tô màu.
7. "zooms": phóng to vào khung ở các câu nhấn mạnh (từ "word" tới "wordEnd"), zoom 1.1–1.3.
8. "sfx": whoosh khi chuyển ý hoặc tiêu đề, pop cho nhãn và chip, ding cho số liệu, cash cho giá tiền, type cho chữ gõ, sparkle cho điểm sáng, click cho con trỏ; hoặc auto (tiếng gợi ý của mẫu), none (không tiếng).
9. "priority": 3 = bắt buộc (ý chính, số liệu), 2 = nên có, 1 = trang trí. Tuân theo mật độ được yêu cầu.
10. Tham số "params" là danh sách { key, value } (value luôn là chuỗi). Chỉ ghi tham số chữ và những tham số thật cần đổi.`;

/** The user part of the request. */
export function buildDirectorPrompt(input: DirectorInput): string {
  const r = DENSITY_RULES[input.density];
  const kit = input.kit;
  const words = input.words;
  const portrait = input.aspect.h > input.aspect.w;
  const media = (input.media ?? []).slice(0, 40);
  const lines = [
    `Video ${portrait ? 'dọc' : 'ngang'} ${input.aspect.w}:${input.aspect.h}, dài ${input.duration.toFixed(1)} giây, ${words.length} từ${words.length > DIRECTOR_MAX_WORDS ? ` (gửi ${DIRECTOR_MAX_WORDS} từ đầu)` : ''}.`,
    `Mật độ "${DENSITY_LABEL[input.density]}": khoảng ${r.perMin} đồ họa mỗi phút (không tính phóng to), hai đồ họa cách nhau ít nhất ${r.gap} giây, tối đa ${r.layers} đồ họa cùng lúc, tối đa ${r.zoomsPerMin} lần phóng to mỗi phút.`,
    kit
      ? `Bộ phong cách: "${kit.name}" — ${kit.description} Ưu tiên các mẫu: ${kit.preferred.map((p) => p.replace(':', ' kiểu ')).join(', ')}. Màu và font lấy theo bộ, không ghi tham số màu / font.`
      : 'Chưa chọn bộ phong cách: dùng giao diện mặc định, không ghi tham số màu / font.',
    media.length ? `Thư viện của dự án (chỉ để hiểu ngữ cảnh, kế hoạch chỉ dùng mẫu đồ họa): ${media.map((m) => `${m.name} (${m.kind})`).join(', ')}.` : '',
    '',
    'DANH SÁCH MẪU ĐỒ HỌA:',
    templateCatalog(input.templates),
    '',
    'LỜI NÓI (số thứ tự, từ, giây bắt đầu):',
    wordLines(words),
  ];
  return lines.filter((l, i) => l !== '' || i > 3).join('\n');
}

// ---------------- answer ----------------

const paramList = {
  type: 'array',
  items: {
    type: 'object',
    properties: { key: { type: 'string' }, value: { type: 'string' } },
    required: ['key', 'value'],
  },
};

/** JSON Schema of the answer (structured output; free-form objects are written as key / value lists). */
export function directorSchema(defs: TemplateDef[] = TEMPLATES): object {
  return {
    type: 'object',
    properties: {
      items: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            template: { type: 'string', enum: defs.filter((d) => d.meta.layout !== 'punch').map((d) => d.id) },
            preset: { type: 'string', description: 'Mã kiểu của mẫu, bỏ trống nếu dùng mặc định' },
            word: { type: 'integer', description: 'Số thứ tự từ mà đồ họa xuất hiện' },
            wordEnd: { type: 'integer', description: 'Số thứ tự từ cuối mà đồ họa còn ở lại' },
            params: { ...paramList, description: 'Tham số chữ của mẫu' },
            emphasis: { type: 'array', items: { type: 'string' }, description: 'Từ khóa trong chữ của đồ họa để tô màu nhấn' },
            position: { type: 'string', enum: ['top', 'middle', 'bottom'] },
            layout: { type: 'string', enum: ['none', 'blur'], description: 'blur = làm mờ video nền khi thẻ hiện' },
            sfx: { type: 'string', enum: [...SFX_KINDS, 'auto', 'none'] },
            priority: { type: 'integer', description: '1..3' },
            note: { type: 'string', description: 'Vì sao đặt đồ họa này (ngắn)' },
          },
          required: ['template', 'word', 'params'],
        },
      },
      zooms: {
        type: 'array',
        items: {
          type: 'object',
          properties: { word: { type: 'integer' }, wordEnd: { type: 'integer' }, zoom: { type: 'number' } },
          required: ['word'],
        },
      },
      emphasis: { type: 'array', items: { type: 'object', properties: { word: { type: 'integer' } }, required: ['word'] } },
    },
    required: ['items'],
  };
}

/** The AI answer (params as key / value lists) as a graphics plan (structure only). */
export function directorAnswerToPlan(text: string): { plan: GraphicsPlan | null; error?: string } {
  let raw: unknown;
  try {
    raw = JSON.parse(text.replace(/^```(?:json)?\s*|\s*```\s*$/g, ''));
  } catch {
    return { plan: null, error: 'AI trả về dữ liệu không phải JSON hợp lệ.' };
  }
  if (!raw || typeof raw !== 'object' || !Array.isArray((raw as { items?: unknown }).items)) return { plan: null, error: 'AI trả về kế hoạch thiếu danh sách đồ họa.' };
  const r = raw as { items: Array<Record<string, unknown>>; zooms?: unknown; emphasis?: unknown };
  const items = r.items.map((it) => {
    const out: Record<string, unknown> = { ...it };
    if (Array.isArray(it.params)) {
      const p: Record<string, GraphicParamValue> = {};
      for (const kv of it.params as Array<{ key?: unknown; value?: unknown }>) {
        if (typeof kv?.key === 'string' && (typeof kv.value === 'string' || typeof kv.value === 'number' || typeof kv.value === 'boolean')) p[kv.key] = kv.value;
      }
      out.params = p;
    }
    if (it.layout === 'none') delete out.layout;
    if (it.preset === '') delete out.preset;
    return out;
  });
  const res = parseGraphicsPlan({ items, zooms: r.zooms, emphasis: r.emphasis });
  if (res.plan) for (const it of res.plan.items) it.auto = 'ai';
  return res;
}

// ---------------- words from the subtitles ----------------

/**
 * Words with times from the subtitle cues (timeline time) when there is no
 * transcript: the cue's words, timed from the timeline words when they match,
 * else spread over the cue by length.
 */
export function wordsFromCues(cues: Array<Pick<SubtitleCue, 'start' | 'end' | 'text'>>, timelineWords?: TranscriptWord[] | null): TranscriptWord[] {
  const out: TranscriptWord[] = [];
  for (const c of cues) {
    const ws = cueWords(c.text);
    const times = cueWordTimes(c, timelineWords);
    ws.forEach((w, i) => {
      const t = times[i];
      if (!t) return;
      out.push({ text: w.text, start: Math.round((c.start + t.start) * 1000) / 1000, end: Math.round((c.start + t.end) * 1000) / 1000 });
    });
  }
  return out.sort((a, b) => a.start - b.start);
}

// ---------------- mock answer (?mockAI=1) ----------------

const MOCK_ORDER = ['tieu-de-lon', 'chu:hop-vang', 'chip', 'so-lieu', 'checklist', 'nhan-dan', 'the-trich-dan', 'mui-ten-buoc', 'thong-bao', 'vong-phan-tram'];
const NUM_KEYS = new Set(['value', 'price', 'old', 'likes']);
const MOCK_SFX = ['whoosh', 'pop', 'ding', 'auto', 'pop', 'none'];

/** Groups of word indices ending at a full stop or a pause (a sentence). */
function sentences(words: TranscriptWord[]): number[][] {
  const out: number[][] = [];
  let cur: number[] = [];
  words.forEach((w, i) => {
    const prev = words[cur[cur.length - 1]];
    if (prev && w.start - prev.end > 0.6) {
      out.push(cur);
      cur = [];
    }
    cur.push(i);
    if (/[.!?…]$/.test(w.text) || cur.length >= 10) {
      out.push(cur);
      cur = [];
    }
  });
  if (cur.length) out.push(cur);
  return out;
}

/**
 * Deterministic answer in the AI format for the tests and demos: graphics on
 * the sentences (style kit's templates first), zooms, stressed words, and a
 * few deliberate mistakes the checker must catch (unknown template, word out
 * of range, text too long, wrong parameter).
 */
export function mockDirectorAnswer(input: DirectorInput): string {
  const defs = input.templates ?? TEMPLATES;
  const words = input.words;
  const r = DENSITY_RULES[input.density];
  const order = [...(input.kit?.preferred ?? []), ...MOCK_ORDER].filter((ref, i, a) => a.indexOf(ref) === i && defs.some((d) => d.id === ref.split(':')[0] && !d.meta.layout));
  const sents = sentences(words);
  // aim a little above the density so the checker has something to drop
  const want = Math.max(1, Math.ceil((r.perMin * Math.max(input.duration, 20)) / 60) + 2);
  const step = Math.max(1, Math.floor(sents.length / want));
  const items: Array<Record<string, unknown>> = [];
  let k = 0;
  for (let s = 0; s < sents.length && items.length < want; s += step) {
    const idx = sents[s];
    const [tid, preset] = (k === 0 ? 'tieu-de-lon' : order[k % order.length]).split(':');
    const def = defs.find((d) => d.id === tid);
    if (!def) continue;
    const texts = idx.map((i) => words[i].text.replace(/[.,!?…]+$/, ''));
    const params: Array<{ key: string; value: string }> = [];
    let first = true;
    for (const p of textParams(def)) {
      if (NUM_KEYS.has(p.key)) params.push({ key: p.key, value: `${(k + 1) * 12}%` });
      else if (first) {
        first = false;
        const v = p.type === 'list' ? [texts.slice(0, 2), texts.slice(2, 4), texts.slice(4, 6)].map((x) => x.join(' ')).filter(Boolean).join('\n') : texts.slice(0, p.type === 'richtext' ? 6 : 4).join(' ');
        params.push({ key: p.key, value: v || `Ý ${k + 1}` });
      }
    }
    const it: Record<string, unknown> = {
      template: tid,
      word: idx[0],
      wordEnd: idx[Math.min(idx.length - 1, 7)],
      params,
      emphasis: texts.length > 1 ? [texts[1]] : [],
      position: k % 2 ? 'bottom' : 'top',
      sfx: MOCK_SFX[k % MOCK_SFX.length],
      priority: k === 0 ? 3 : 2,
      note: k === 0 ? 'Tiêu đề hook mở đầu' : `Minh họa ý ${k + 1}`,
    };
    if (preset) it.preset = preset;
    if (k % 4 === 3 && def.schema.params.some((p) => p.key === 'bgBlur')) it.layout = 'blur';
    items.push(it);
    k++;
  }
  // deliberate mistakes
  items.push({ template: 'mau-khong-co', word: 0, params: [] });
  items.push({ template: 'chip', word: words.length + 50, params: [{ key: 'chips', value: 'Ngoài lời nói' }] });
  if (words.length > 4) {
    items.push({
      template: 'nhan-dan',
      word: Math.min(words.length - 1, 3),
      params: [
        { key: 'text', value: 'Một câu quá dài cho một nhãn đánh dấu mà người xem không thể đọc kịp trong một cái liếc mắt' },
        { key: 'size', value: '9999' },
        { key: 'khongCo', value: '1' },
      ],
      priority: 1,
    });
  }
  const zooms = sents
    .filter((_, i) => i % 3 === 1)
    .slice(0, Math.max(1, Math.round((r.zoomsPerMin * Math.max(input.duration, 20)) / 60)))
    .map((idx) => ({ word: idx[0], wordEnd: idx[idx.length - 1], zoom: 1.2 }));
  const emphasis = sents.filter((_, i) => i % 2 === 0).map((idx) => ({ word: idx[Math.min(1, idx.length - 1)] }));
  return JSON.stringify({ items, zooms, emphasis });
}

/** Text limits shown to the AI and used by the checker (for the help text). */
export const DIRECTOR_TEXT_LIMITS = { text: PLAN_TEXT_MAX, rich: PLAN_RICH_MAX };
