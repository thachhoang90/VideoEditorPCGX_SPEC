// 2.4 C — apply a style kit to a project (pure; the action in
// src/state/kitActions.ts wraps it in ONE undo step):
// - the project's theme = the kit's theme (every template reads it);
// - the graphics' colour / font parameters linked to the theme go back to
//   "theo bộ phong cách" (empty), so every graphic follows the new kit;
// - the subtitle style takes the kit's preset, colours and fonts;
// - the kit's transition ("mờ → nét") goes on the cuts of the main video that
//   have none (marked auto: 'kit', replaced when a kit is applied again;
//   transitions set by hand, by "Làm mượt điểm cắt" or by "Áp dụng phong
//   cách" stay).
// kit = null takes the kit away (stage B look, DEFAULT_THEME).
import type { ClipTransition, GraphicClip, ProjectDoc } from '../core/types';
import { clipDuration, isImageClip, mainClips, withMainClips } from '../core/timeline';
import { getTrack, setSubtitleStyle, withTrack } from '../core/tracks';
import { templateById } from './model';
import type { StyleKit } from './theme';

export interface KitApplyReport {
  graphics: number;
  params: number;
  transitions: number;
  subtitles: boolean;
  /** 2.4 E.3: the automatic graphic sounds were turned on. */
  autoSfx?: boolean;
}

/** Theme-linked parameters of a graphic set to a value of their own. */
export function themedOverrides(c: GraphicClip): string[] {
  const def = templateById(c.templateId);
  if (!def) return [];
  return def.schema.params.filter((p) => p.theme && c.params[p.key] !== undefined && c.params[p.key] !== '').map((p) => p.key);
}

export function applyKit(doc: ProjectDoc, kit: StyleKit | null): { doc: ProjectDoc; report: KitApplyReport } {
  const report: KitApplyReport = { graphics: 0, params: 0, transitions: 0, subtitles: false };
  let d: ProjectDoc = { ...doc };
  if (kit) {
    d.theme = { ...kit.theme };
    d.styleKit = kit.id;
    if (kit.autoSfx && !d.audio?.autoSfx) {
      d.audio = { ...d.audio, autoSfx: true };
      report.autoSfx = true;
    }
  } else {
    delete d.theme;
    delete d.styleKit;
  }

  // graphics: theme-linked parameters follow the kit again
  if (getTrack(d, 'graphic')) {
    d = withTrack(d, 'graphic', (t) => ({
      ...t,
      clips: t.clips.map((c) => {
        const keys = themedOverrides(c);
        if (!keys.length) return c;
        report.graphics++;
        report.params += keys.length;
        const params = { ...c.params };
        for (const k of keys) delete params[k];
        return { ...c, params };
      }),
    }));
  }

  // subtitles: preset, colours, fonts of the kit
  if (kit && getTrack(d, 'subtitle')) {
    d = setSubtitleStyle(d, { ...kit.subtitle });
    report.subtitles = true;
  }

  // transitions at the cuts of the main video
  let changed = false;
  const clips = mainClips(d).map((c) => {
    if (c.transitionIn?.auto !== 'kit') return c;
    changed = true;
    const nc = { ...c };
    delete nc.transitionIn;
    return nc;
  });
  if (kit) {
    for (let i = 1; i < clips.length; i++) {
      const prev = clips[i - 1];
      const c = clips[i];
      if (c.transitionIn || isImageClip(c) || isImageClip(prev)) continue;
      if (Math.abs(c.start - (prev.start + clipDuration(prev))) > 0.05) continue;
      const dur = Math.round(Math.min(kit.transition.dur, clipDuration(c) * 0.45) * 100) / 100;
      if (dur < 0.08) continue;
      const tr: ClipTransition = { kind: kit.transition.kind, dur, auto: 'kit' };
      clips[i] = { ...c, transitionIn: tr };
      report.transitions++;
      changed = true;
    }
  }
  if (changed) d = withMainClips(d, clips);
  return { doc: d, report };
}

/** One line for the toast after applying a kit. */
export function kitReportText(kit: StyleKit | null, r: KitApplyReport): string {
  if (!kit) return `Đã bỏ bộ phong cách: đồ họa về giao diện mặc định${r.params ? `, ${r.params} màu/font riêng của ${r.graphics} đồ họa về theo mặc định` : ''}.`;
  const parts = [`Đã áp bộ "${kit.name}"`];
  if (r.subtitles) parts.push('phụ đề đổi kiểu');
  if (r.transitions) parts.push(`${r.transitions} điểm cắt chuyển cảnh mờ → nét`);
  if (r.params) parts.push(`${r.params} màu/font riêng của ${r.graphics} đồ họa về theo bộ`);
  if (r.autoSfx) parts.push('bật tự gắn tiếng hiệu ứng (video mẫu có tiếng khi đồ họa hiện)');
  return `${parts.join(', ')}. Ctrl+Z để hoàn tác.`;
}
