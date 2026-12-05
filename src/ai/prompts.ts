// Prompts and JSON schemas for Gemini. Output format is fixed (SPEC §6.5).
import type { SceneInfo } from '../core/types';

/** JSON Schema for the options answer (structured output). */
export const OPTIONS_SCHEMA = {
  type: 'object',
  properties: {
    options: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'Tiêu đề ngắn cho video Short' },
          hook: { type: 'string', description: 'Câu hook xuất hiện trong 3 giây đầu' },
          reason: { type: 'string', description: 'Vì sao phương án này hấp dẫn' },
          score: { type: 'number', description: 'Điểm 0-100: khả năng giữ chân người xem' },
          segments: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                start: { type: 'number', description: 'Giây bắt đầu trong video gốc' },
                end: { type: 'number', description: 'Giây kết thúc trong video gốc' },
                reason: { type: 'string', description: 'Vai trò của đoạn này' },
              },
              required: ['start', 'end', 'reason'],
            },
          },
        },
        required: ['title', 'hook', 'reason', 'score', 'segments'],
      },
    },
  },
  required: ['options'],
} as const;

export const TRANSCRIBE_SCHEMA = {
  type: 'object',
  properties: {
    language: { type: 'string' },
    segments: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          start: { type: 'number', description: 'Giây bắt đầu tính từ đầu file âm thanh' },
          end: { type: 'number', description: 'Giây kết thúc' },
          speaker: { type: 'string', description: 'S1, S2, ...' },
          text: { type: 'string' },
        },
        required: ['start', 'end', 'text'],
      },
    },
  },
  required: ['segments'],
} as const;

export const SYSTEM_EDITOR = `Bạn là biên tập viên video ngắn (YouTube Shorts, TikTok, Facebook Reels) giàu kinh nghiệm.
Nhiệm vụ: từ một video ngang dài, chọn các đoạn để ghép thành video dọc ngắn hấp dẫn.
Quy tắc bắt buộc:
- 3 giây đầu phải có hook: câu nói hoặc hình ảnh gây tò mò, bất ngờ hoặc nêu lợi ích rõ ràng.
- Mạch ý trọn vẹn, người xem hiểu được mà không cần xem video gốc. Không cắt giữa câu: start và end phải trùng mốc đầu/cuối của câu trong dữ liệu.
- Ưu tiên khoảnh khắc nhiều cảm xúc hoặc thông tin đắt giá, số liệu, lời khuyên cụ thể.
- Tổng thời lượng các đoạn của mỗi phương án sát thời lượng mục tiêu (sai lệch tối đa 10%).
- Các phương án phải khác nhau rõ rệt về nội dung.
- Mốc thời gian là số giây (số thực) tính từ đầu video gốc.
- title, hook, reason viết bằng ngôn ngữ chính của video (tiếng Việt nếu video tiếng Việt), ngắn gọn.
- score là số 0-100.
Chỉ trả về JSON đúng schema.`;

export interface SpeechPromptInput {
  transcript: string;
  scenes: SceneInfo[];
  duration: number;
  target: number;
  topic: string;
  count: number;
  allowReorder: boolean;
}

export function speechPrompt(p: SpeechPromptInput): string {
  return [
    `Thời lượng video gốc: ${p.duration.toFixed(1)} giây.`,
    `Thời lượng mục tiêu mỗi phương án: ${p.target} giây.`,
    `Số phương án cần trả về: ${p.count}.`,
    p.topic ? `Chủ đề ưu tiên: ${p.topic}.` : 'Không có chủ đề ưu tiên: chọn nội dung hấp dẫn nhất.',
    p.allowReorder
      ? 'Được phép đảo thứ tự các đoạn nếu kể chuyện tốt hơn (ví dụ đưa câu hook lên đầu). Thứ tự trong mảng segments là thứ tự phát.'
      : 'Giữ thứ tự gốc: các đoạn trong segments sắp xếp tăng dần theo thời gian.',
    '',
    'Danh sách cảnh (chuyển cảnh) dạng [bắt đầu-kết thúc]:',
    formatScenes(p.scenes),
    '',
    'Bản chép lời theo câu, mỗi dòng: [bắt đầu-kết thúc] Người nói: nội dung',
    p.transcript,
  ].join('\n');
}

export interface VisualPromptInput {
  scenes: SceneInfo[];
  duration: number;
  target: number;
  topic: string;
  count: number;
  allowReorder: boolean;
  withImages: boolean;
  withVideo: boolean;
}

export function visualPrompt(p: VisualPromptInput): string {
  return [
    'Video này gần như không có lời nói. Hãy chọn đoạn dựa trên hình ảnh, chuyển động và âm thanh.',
    `Thời lượng video gốc: ${p.duration.toFixed(1)} giây. Thời lượng mục tiêu mỗi phương án: ${p.target} giây. Số phương án: ${p.count}.`,
    p.topic ? `Chủ đề ưu tiên: ${p.topic}.` : '',
    p.allowReorder ? 'Được phép đảo thứ tự các đoạn nếu kể chuyện tốt hơn.' : 'Giữ thứ tự gốc (tăng dần theo thời gian).',
    'Hook trong 3 giây đầu phải là hình ảnh ấn tượng nhất. Mỗi đoạn nên nằm trọn trong một cảnh.',
    p.withVideo ? 'Video đính kèm là bản 360p của toàn bộ video gốc, mốc thời gian trùng với video gốc.' : '',
    p.withImages ? 'Mỗi cảnh có một ảnh thumbnail đính kèm ngay sau dòng mô tả cảnh.' : '',
    '',
    'Danh sách cảnh: [bắt đầu-kết thúc] chuyển động (0-1), năng lượng âm thanh (0-1):',
  ]
    .filter(Boolean)
    .join('\n');
}

export function sceneLine(i: number, s: SceneInfo): string {
  return `Cảnh ${i + 1}: [${s.start.toFixed(2)}-${s.end.toFixed(2)}] chuyển động ${s.motion.toFixed(2)}, âm thanh ${s.energy.toFixed(2)}`;
}

function formatScenes(scenes: SceneInfo[]): string {
  if (!scenes.length) return '(không có dữ liệu cảnh)';
  // keep the prompt compact for long videos
  return scenes.map((s) => `[${s.start.toFixed(1)}-${s.end.toFixed(1)}]`).join(' ');
}

export function transcribePrompt(language: string): string {
  return [
    'Chép lời toàn bộ file âm thanh đính kèm.',
    language && language !== 'auto' ? `Ngôn ngữ: ${language}.` : 'Tự nhận ngôn ngữ.',
    'Chia thành các đoạn ngắn (một câu hoặc một cụm ý, tối đa khoảng 10 giây).',
    'start và end là số giây (số thực) tính từ đầu file, càng chính xác càng tốt.',
    'speaker ghi S1, S2... nếu phân biệt được người nói.',
    'Không bỏ sót, không tóm tắt. Chỉ trả về JSON đúng schema.',
  ].join('\n');
}

// ---------------- 2.3.6: Tối ưu video có thoại ----------------

export const CLEANUP_SCHEMA = {
  type: 'object',
  properties: {
    topic: { type: 'string', description: 'Chủ đề chính của bài nói, một dòng ngắn (tiếng Việt)' },
    sections: {
      type: 'array',
      description: 'Các phần nội dung chính theo thứ tự (câu hỏi / ý lớn), dùng làm tiêu đề mục cho người dựng',
      items: {
        type: 'object',
        properties: {
          start: { type: 'number', description: 'Giây bắt đầu phần này (mốc lời đầu tiên được GIỮ của phần)' },
          title: { type: 'string', description: 'Tiêu đề ngắn của phần, ví dụ câu hỏi được trả lời' },
        },
        required: ['start', 'title'],
      },
    },
    cuts: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          start: { type: 'number', description: 'Giây bắt đầu đoạn cần bỏ (theo mốc trong bản chép lời)' },
          end: { type: 'number', description: 'Giây kết thúc đoạn cần bỏ' },
          reason: {
            type: 'string',
            enum: ['retake', 'stumble', 'filler', 'repeat', 'offscript'],
            description:
              'retake = câu/ý nói lại (bỏ lần trước, giữ lần sau cùng); stumble = nói vấp, nói hỏng giữa chừng; filler = à, ừ, ừm, ờ...; repeat = lặp từ; offscript = lời ngoài nội dung: hậu trường, trao đổi kịch bản với người quay, đọc/nhắc câu hỏi, đếm "3-2-1", "cắt", "làm lại", "được chưa"',
          },
          text: { type: 'string', description: 'Phần lời bị bỏ' },
        },
        required: ['start', 'end', 'reason'],
      },
    },
  },
  required: ['cuts'],
} as const;

export const SYSTEM_CLEANUP = `Bạn là biên tập viên dựng video nói chuyện (vlog, bài giảng, review, tư vấn sức khỏe) chuyên làm sạch lời.
Nhiệm vụ: đọc bản chép lời có mốc thời gian và chỉ ra các đoạn cần CẮT BỎ để video gọn, liền mạch:
- retake: người nói nói lại cùng một câu/ý (thu lại vì nói chưa tốt). Bỏ các lần trước, GIỮ lần nói sau cùng vì thường chuẩn nhất. Một lần nói hỏng có thể dài nhiều câu: bỏ trọn từ đầu lần hỏng đến ngay trước lần nói lại.
- stumble: nói vấp, nói hỏng nửa chừng rồi sửa lại, câu bỏ dở.
- filler: tiếng đệm vô nghĩa (à, ừ, ừm, ờ, ơ, kiểu như...) khi đứng riêng; cả "à", "ạ", "thì", "là" khi chỉ để ngập ngừng giữa câu ("cái này là à giữ ấm"), không phải khi mang nghĩa ("dạ, vâng ạ", "nếu… thì…"). Mỗi tiếng đệm là một mục riêng, start/end đúng mốc của chính từ đó, dù nằm sát chữ khác.
- repeat: lặp từ liền nhau ("tôi tôi", "cái này cái này", "thực thực tế") — bỏ lần đầu.
- offscript: lời không thuộc nội dung gửi người xem: hậu trường, trao đổi kịch bản với người quay, người quay đọc câu hỏi, đếm "3-2-1", "cắt", "làm lại nhé", "được chưa", nhận xét sau khi nói xong.
Quy tắc: không cắt nội dung có ý nghĩa; không cắt giữa một từ; start/end lấy đúng mốc đầu/cuối từ trong dữ liệu; không liệt kê khoảng lặng (app tự xử lý); nếu không có gì cần cắt thì trả mảng rỗng.
Ngoài danh sách cắt, ghi topic (chủ đề) và sections: các phần nội dung chính theo thứ tự (ví dụ mỗi câu hỏi được trả lời là một phần), start = mốc lời đầu tiên được giữ của phần, title ngắn gọn. Chỉ trả về JSON đúng schema.`;

export function cleanupPrompt(lines: string): string {
  return ['Bản chép lời theo cụm từ, mỗi dòng: [bắt đầu-kết thúc] nội dung (mốc tính bằng giây từ đầu video).', '', lines].join('\n');
}

// ---------------- 2.3.6: AI học phong cách ----------------

export const STYLE_SCHEMA = {
  type: 'object',
  properties: {
    subtitles: {
      type: 'object',
      properties: {
        found: { type: 'boolean', description: 'Video có phụ đề / chữ chạy theo lời nói không' },
        position: { type: 'string', enum: ['trên', 'giữa', 'dưới'] },
        posY: { type: 'number', description: 'Tâm khối chữ theo chiều dọc, 0 = mép trên, 1 = mép dưới' },
        sizePct: { type: 'number', description: 'Chiều cao chữ HOA của một dòng chia cho chiều cao khung hình, ví dụ 0.05 (đo cẩn thận, phụ đề thường 0.03-0.08)' },
        color: { type: 'string', description: 'Màu của CHỮ (không phải màu nền) dạng #RRGGBB' },
        outline: { type: 'boolean' },
        outlineColor: { type: 'string', description: '#RRGGBB' },
        box: { type: 'boolean', description: 'Có nền/khung màu sau chữ' },
        boxColor: { type: 'string', description: 'Màu của nền/khung sau chữ dạng #RRGGBB (ví dụ vàng #FFD400), bỏ trống nếu không có nền' },
        wordsPerLine: { type: 'number', description: 'Số chữ (từ) trung bình mỗi dòng' },
        linesPerCue: { type: 'number', description: 'Số dòng mỗi lần hiện' },
        uppercase: { type: 'boolean' },
        emphasis: { type: 'string', description: 'Cách nhấn từ khóa, ví dụ "đổi màu vàng", "phóng to", "không nhấn"' },
        emphasisColor: { type: 'string', description: '#RRGGBB nếu có' },
        fontStyle: { type: 'string', description: 'Kiểu chữ: đậm/mảnh, có chân/không chân, bo tròn…' },
        animation: { type: 'string', description: 'Hiệu ứng xuất hiện nếu đoán được (bật lên, karaoke, gõ chữ…)' },
      },
      required: ['found'],
    },
    hook: { type: 'string', description: 'Vài giây đầu làm gì để giữ người xem (mô tả cách làm, không chép lời)' },
    broll: { type: 'string', description: 'Kiểu cảnh xen (B-roll) nếu có: ảnh minh họa, cận cảnh, chữ to…' },
    overall: { type: 'string', description: 'Một câu tóm tắt phong cách dựng' },
    tips: { type: 'array', items: { type: 'string' }, description: '3-5 gợi ý ngắn để dựng video mới theo phong cách này' },
  },
  required: ['subtitles', 'hook', 'overall', 'tips'],
} as const;

export const SYSTEM_STYLE = `Bạn là biên tập viên video ngắn. Nhiệm vụ: nhìn các khung hình của một video mẫu (kèm số liệu đo sẵn) và mô tả PHONG CÁCH DỰNG để người dùng áp dụng cho video của họ.
Chỉ mô tả cách làm (vị trí, cỡ, màu, nhịp, kiểu hiệu ứng). TUYỆT ĐỐI không chép lại nguyên văn chữ, lời thoại, tên riêng hay nội dung của video mẫu.
Mốc posY, sizePct là tỉ lệ theo khung hình (0-1). Màu dạng #RRGGBB. Viết tiếng Việt, ngắn gọn. Chỉ trả về JSON đúng schema.`;

export function stylePrompt(o: { frames: Array<{ t: number }>; seconds: number; numbers: string }): string {
  return [
    `Video mẫu dài ${o.seconds.toFixed(0)} giây (đã xem). Số liệu đo được:`,
    o.numbers,
    '',
    `Các khung hình đính kèm lần lượt tại giây: ${o.frames.map((f) => f.t.toFixed(1)).join(', ')} (3 khung đầu thuộc phần hook).`,
  ].join('\n');
}
