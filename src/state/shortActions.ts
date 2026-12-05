// "Chuyển Short thủ công" (offline) — and shared helpers for the AI flow.
import { base64ToU8 } from '../core/bytes';
import { manualShort, type ManualInputs } from '../core/manualShort';
import { randomSeed } from '../core/rng';
import { replaceWithSegments, timelineDuration } from '../core/timeline';
import { withShortAspect } from '../core/project';
import type { ManualShortParams } from '../core/types';
import { engine } from '../media/player';
import { analysisBeforeShort, isAnalysing } from './analysisActions';
import { toast, useEditor } from './store';
import { usePlayback } from './playback';
import { announceLearnedStyle, withLearnedStyle } from './learnedStyleActions';

/** Analysis data in the shape the selection algorithms need. */
export function analysisInputs(): ManualInputs | null {
  const { doc, analysis } = useEditor.getState();
  if (!doc.source) return null;
  const energy = analysis?.audio ? { data: base64ToU8(analysis.audio.energy), rate: analysis.audio.rate } : undefined;
  const motion = analysis?.reframe?.samples.map((s) => ({ t: s.t, m: s.motion }));
  return {
    duration: doc.source.duration,
    scenes: analysis?.scenes ?? [],
    silences: analysis?.audio?.silences ?? [],
    energy,
    motion,
  };
}

export function runManualShort(): void {
  const st = useEditor.getState();
  const inp = analysisInputs();
  if (!inp) {
    toast('error', 'Chưa có video nguồn.');
    return;
  }
  const params: ManualShortParams = { ...st.doc.manualShort, targetDuration: st.doc.short.targetDuration };
  if (!st.analysis?.done.video || !st.analysis?.done.audio) {
    toast(
      'warning',
      isAnalysing()
        ? 'Phân tích chưa xong: dùng phần đã có, điểm cắt và điểm chuyển cảnh có thể chưa đầy đủ.'
        : 'Chưa có kết quả phân tích: chọn đoạn không dựa trên chuyển cảnh/khoảng lặng.',
    );
  }
  const segs = manualShort(params, inp);
  if (!segs.length) {
    toast('error', 'Không chọn được đoạn nào. Hãy giảm "bỏ qua đầu/cuối" hoặc độ dài mỗi đoạn.');
    return;
  }
  st.commit('Chuyển Short thủ công', (d) =>
    // 2.4 E (việc 0): the ticked parts of the learnt style, same undo step
    withLearnedStyle(
      {
        ...replaceWithSegments(withShortAspect(d), segs, 'auto'),
        manualShort: params,
        activeAiOptionId: undefined,
      },
      st.transcript?.words ?? null,
    ),
  );
  announceLearnedStyle();
  useEditor.setState({ selection: null });
  engine.pause();
  engine.seek(0);
  usePlayback.setState({ time: 0 });
  const dur = timelineDuration(useEditor.getState().doc);
  toast('success', `Đã xếp ${segs.length} đoạn (${dur.toFixed(1).replace('.', ',')} giây, seed ${params.seed}) lên timeline. Bạn có thể sửa tiếp.`);
}

let preparing = false;

/** Button "Chuyển Short thủ công": offers to analyse the video first. */
export async function runManualShortWithAnalysis(): Promise<void> {
  if (preparing) return;
  preparing = true;
  try {
    if (!(await analysisBeforeShort('Chuyển Short thủ công'))) return;
  } finally {
    preparing = false;
  }
  runManualShort();
}

export function reshuffleManualShort(): void {
  const seed = randomSeed();
  useEditor.getState().commit('Đổi seed', (d) => ({ ...d, manualShort: { ...d.manualShort, seed } }));
  runManualShort();
}
