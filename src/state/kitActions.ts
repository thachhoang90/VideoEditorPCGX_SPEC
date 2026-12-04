// 2.4 C — "Bộ phong cách" of the "Đồ họa" tab: applying a kit changes the
// theme of every graphic, the subtitle style and the transitions at the cuts
// in ONE undo step (Ctrl+Z puts everything back).
import { applyKit, kitReportText, type KitApplyReport } from '../graphics/kitApply';
import { kitById } from '../graphics/theme';
import { syncFontRefs } from './graphicActions';
import { toast, useEditor } from './store';

export function applyStyleKit(kitId: string | null): KitApplyReport | null {
  const kit = kitId ? kitById(kitId) : null;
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
  return report;
}
