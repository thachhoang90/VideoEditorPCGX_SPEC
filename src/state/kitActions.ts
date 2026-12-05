// 2.4 C — "Bộ phong cách" of the "Đồ họa" tab: applying a kit changes the
// theme of every graphic, the subtitle style and the transitions at the cuts
// in ONE undo step (Ctrl+Z puts everything back).
import { applyKit, kitReportText, type KitApplyReport } from '../graphics/kitApply';
import { kitOf } from '../graphics/styleKit';
import { syncFontRefs } from './graphicActions';
import { toast, useEditor } from './store';
import { kitSuggestsSounds } from './soundActions';

export function applyStyleKit(kitId: string | null): KitApplyReport | null {
  const kit = kitId ? kitOf(useEditor.getState().doc, kitId) : null;
  if (kitId && !kit) {
    toast('error', `Không có bộ phong cách "${kitId}".`);
    return null;
  }
  let report: KitApplyReport | null = null;
  useEditor.getState().commit(kit ? `Áp bộ phong cách "${kit.name}"` : 'Bỏ bộ phong cách', (d) => {
    const r = applyKit(d, kit ?? null);
    report = r.report;
    return syncFontRefs(r.doc);
  });
  if (report) toast('info', kitReportText(kit ?? null, report));
  // 2.4 D: the kit has a sound set and the automatic sounds are off → suggest them
  const set = kitSuggestsSounds(useEditor.getState().doc);
  if (kit && set) toast('info', `Bộ "${kit.name}" có bộ tiếng "${set.name}". Bật "Tự gắn tiếng hiệu ứng" ở tab Âm thanh để đồ họa có tiếng (hoặc bấm "Gắn tiếng cho mọi đồ họa").`, undefined, 9000);
  return report;
}
