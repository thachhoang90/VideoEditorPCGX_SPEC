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
