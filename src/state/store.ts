// Global editor state (Zustand). The project document is immutable; every
// edit goes through commit() so it lands in the undo/redo history.
import { create } from 'zustand';
import { createHistory, pushEntry, redo as hRedo, undo as hUndo, type History } from '../core/history';
import { newProject } from '../core/project';
import { syncSubtitles, syncSubtitlesInGesture } from '../core/subtitleSync';
import { followGraphics } from '../core/sfx';
import { getTrack } from '../core/tracks';
import { expandGroups, groupMembers, itemGroup, LANE_KINDS, type SelMap } from '../core/groups';
import { lockedKinds } from '../core/locks';
import type { AnalysisCache, ProjectDoc, ReviewDraft, Transcript } from '../core/types';
import type { SourceRef } from '../media/source';

export interface TaskInfo {
  id: string;
  label: string;
  /** 0..1, or null for indeterminate. */
  progress: number | null;
  detail?: string;
  cancel?: () => void;
}

export interface Toast {
  id: number;
  kind: 'info' | 'success' | 'error' | 'warning';
  text: string;
  detail?: string;
}

export type SourceStatus = 'none' | 'loading' | 'ready' | 'missing' | 'error';

/** What can be selected on the timeline. "audio" = original audio of video clips (ids = video clip ids). */
export type SelKind = 'video' | 'audio' | 'music' | 'image' | 'subtitle' | 'overlay' | 'graphic' | 'sfx';

export interface Selection {
  /** Lane shown in the properties panel. */
  kind: SelKind;
  ids: string[];
  /** Last clicked item (Shift+click range start). */
  anchor?: string;
  /** Items also selected on other lanes (Ctrl+click on another lane, groups). */
  more?: SelMap;
}

export interface EditorState {
  doc: ProjectDoc;
  history: History<ProjectDoc>;
  gestureBase: ProjectDoc | null;
  dirty: boolean;
  /** Bumped on every doc change (autosave watches it). */
  revision: number;

  sourceRef: SourceRef | null;
  sourceStatus: SourceStatus;
  sourceError?: string;

  analysis?: AnalysisCache;
  transcript?: Transcript;
  /** 2.4.x: "Kịch bản duyệt" of AI edit Video (Bước 1); saved with the project, outside the undo history. */
  review?: ReviewDraft;

  selection: Selection | null;
  viewMode: 'output' | 'source';
  pxPerSec: number;

  tasks: TaskInfo[];
  toasts: Toast[];
  dialogs: { settings: boolean; export: boolean };

  commit: (label: string, fn: (d: ProjectDoc) => ProjectDoc) => void;
  beginGesture: () => void;
  liveUpdate: (fn: (d: ProjectDoc) => ProjectDoc) => void;
  endGesture: (label: string) => void;
  cancelGesture: () => void;
  undo: () => void;
  redo: () => void;
  loadDoc: (doc: ProjectDoc, extras?: { analysis?: AnalysisCache; transcript?: Transcript; review?: ReviewDraft }) => void;
  markSaved: () => void;
}

export const useEditor = create<EditorState>((set, get) => ({
  doc: newProject(),
  history: createHistory<ProjectDoc>(),
  gestureBase: null,
  dirty: false,
  revision: 0,
  sourceRef: null,
  sourceStatus: 'none',
  selection: null,
  viewMode: 'output',
  pxPerSec: 20,
  tasks: [],
  toasts: [],
  dialogs: { settings: false, export: false },

  commit: (label, fn) => {
    const { doc, history } = get();
    // Subtitles follow the video when clips are cut, moved or re-timed;
    // 2.4 D: sound effects follow their graphic (moved, trimmed, deleted).
    const next = followGraphics(doc, syncSubtitles(doc, fn(doc)));
    if (next === doc) return;
    set({
      doc: next,
      history: pushEntry(history, { label, before: doc, after: next }),
      dirty: true,
      revision: get().revision + 1,
    });
  },
  beginGesture: () => {
    if (!get().gestureBase) set({ gestureBase: get().doc });
  },
  liveUpdate: (fn) => {
    const cur = get().doc;
    let next = fn(cur);
    if (next === cur) return;
    const base = get().gestureBase;
    next = base ? syncSubtitlesInGesture(base, cur, next) : syncSubtitles(cur, next);
    // drags rebuild the document from the gesture start; sliders edit the current one
    next = followGraphics(base && getTrack(next, 'sfx') === getTrack(base, 'sfx') ? base : cur, next);
    set({ doc: next });
  },
  endGesture: (label) => {
    const { gestureBase, doc, history } = get();
    if (!gestureBase) return;
    set({
      gestureBase: null,
      history: pushEntry(history, { label, before: gestureBase, after: doc }),
      dirty: gestureBase !== doc ? true : get().dirty,
      revision: get().revision + (gestureBase !== doc ? 1 : 0),
    });
  },
  cancelGesture: () => {
    const { gestureBase } = get();
    if (gestureBase) set({ doc: gestureBase, gestureBase: null });
  },
  undo: () => {
    // A gesture left open (e.g. keyboard-driven slider) is committed first.
    if (get().gestureBase) get().endGesture('Chỉnh sửa');
    const r = hUndo(get().history);
    if (r.doc) {
      set({ doc: r.doc, history: r.history, dirty: true, revision: get().revision + 1 });
      toast('info', `Hoàn tác: ${r.label}`);
    }
  },
  redo: () => {
    if (get().gestureBase) get().endGesture('Chỉnh sửa');
    const r = hRedo(get().history);
    if (r.doc) {
      set({ doc: r.doc, history: r.history, dirty: true, revision: get().revision + 1 });
      toast('info', `Làm lại: ${r.label}`);
    }
  },
  loadDoc: (doc, extras) => {
    set({
      doc,
      history: createHistory<ProjectDoc>(),
      gestureBase: null,
      dirty: false,
      revision: get().revision + 1,
      analysis: extras?.analysis,
      transcript: extras?.transcript,
      review: extras?.review,
      selection: null,
    });
  },
  markSaved: () => set({ dirty: false }),
}));

// ---- tasks & toasts helpers (usable outside React) ----

let toastId = 0;
export function toast(kind: Toast['kind'], text: string, detail?: string, ms = kind === 'error' ? 9000 : 3500): void {
  const id = ++toastId;
  useEditor.setState((s) => ({ toasts: [...s.toasts.slice(-4), { id, kind, text, detail }] }));
  setTimeout(() => {
    useEditor.setState((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
  }, ms);
}

export function dismissToast(id: number): void {
  useEditor.setState((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
}

let taskSeq = 0;
export function startTask(label: string, cancel?: () => void): TaskHandle {
  const id = `task${++taskSeq}`;
  useEditor.setState((s) => ({ tasks: [...s.tasks, { id, label, progress: null, cancel }] }));
  return {
    id,
    update(progress: number | null, detail?: string) {
      useEditor.setState((s) => ({
        tasks: s.tasks.map((t) => (t.id === id ? { ...t, progress, detail: detail ?? t.detail } : t)),
      }));
    },
    setLabel(label2: string) {
      useEditor.setState((s) => ({ tasks: s.tasks.map((t) => (t.id === id ? { ...t, label: label2 } : t)) }));
    },
    done() {
      useEditor.setState((s) => ({ tasks: s.tasks.filter((t) => t.id !== id) }));
    },
  };
}

export interface TaskHandle {
  id: string;
  update: (progress: number | null, detail?: string) => void;
  setLabel: (label: string) => void;
  done: () => void;
}

export function setDialog(name: keyof EditorState['dialogs'], open: boolean): void {
  useEditor.setState((s) => ({ dialogs: { ...s.dialogs, [name]: open } }));
}

// ---- selection helpers ----

export function select(kind: SelKind, ids: string[], anchor?: string, more?: SelMap): void {
  // 2.4 E: items of locked lanes are never selected (a group keeps its other lanes)
  const lk = lockedKinds(useEditor.getState().doc);
  if (lk.size) {
    if (more) more = Object.fromEntries(Object.entries(more).filter(([k]) => !lk.has(k as SelKind))) as SelMap;
    if (lk.has(kind)) {
      const next = LANE_KINDS.find((k) => k !== kind && more?.[k]?.length);
      if (!next) {
        useEditor.setState({ selection: null });
        return;
      }
      const ids2 = more![next]!;
      const rest = { ...more };
      delete rest[next];
      select(next, ids2, undefined, rest);
      return;
    }
  }
  const m = more && Object.keys(more).some((k) => (more as Record<string, string[]>)[k]?.length) ? more : undefined;
  useEditor.setState({ selection: ids.length ? { kind, ids: Array.from(new Set(ids)), anchor: anchor ?? ids[ids.length - 1], more: m } : null });
}

/** Plain click without drag: the item alone, or its whole group. */
export function selectItem(kind: SelKind, id: string): void {
  const doc = useEditor.getState().doc;
  const g = itemGroup(doc, kind, id);
  if (!g) {
    select(kind, [id], id);
    return;
  }
  const gm = groupMembers(doc, g);
  if (kind === 'audio') {
    gm.audio = gm.video;
    delete gm.video;
  }
  selectMap(gm, kind);
}

/** Every selected item by lane (primary lane + other lanes). */
export function selectionMap(sel: Selection | null | undefined): SelMap {
  if (!sel) return {};
  const out: SelMap = {};
  for (const k of LANE_KINDS) {
    const ids = [...(k === sel.kind ? sel.ids : []), ...(sel.more?.[k] ?? [])];
    if (ids.length) out[k] = Array.from(new Set(ids));
  }
  return out;
}

/** Select a whole map (primary lane = the one given, else the first non-empty). */
export function selectMap(m: SelMap, primary?: SelKind): void {
  const kind = primary && m[primary]?.length ? primary : LANE_KINDS.find((k) => m[k]?.length);
  if (!kind) {
    useEditor.setState({ selection: null });
    return;
  }
  const more: SelMap = {};
  for (const k of LANE_KINDS) if (k !== kind && m[k]?.length) more[k] = m[k];
  select(kind, m[kind]!, undefined, more);
}

export function clearSelection(): void {
  if (useEditor.getState().selection) useEditor.setState({ selection: null });
}

export function selectedIds(kind: SelKind): string[] {
  return selectionMap(useEditor.getState().selection)[kind] ?? [];
}

/**
 * Click logic shared by every lane: plain click selects one item,
 * Ctrl/Cmd toggles, Shift selects the range from the anchor (lane order).
 */
export function clickSelect(kind: SelKind, id: string, order: string[], mods: { ctrl: boolean; shift: boolean }): void {
  const sel = useEditor.getState().selection;
  const same = sel && sel.kind === kind ? sel : null;
  // Ctrl+click on another lane: add to (or remove from) a multi-lane selection
  if (mods.ctrl && !mods.shift && sel && sel.kind !== kind) {
    const more = { ...(sel.more ?? {}) };
    const cur = more[kind] ?? [];
    more[kind] = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
    select(sel.kind, sel.ids, sel.anchor, expandGroups(useEditor.getState().doc, more));
    return;
  }
  if (mods.shift && same?.anchor && order.includes(same.anchor)) {
    const a = order.indexOf(same.anchor);
    const b = order.indexOf(id);
    const range = order.slice(Math.min(a, b), Math.max(a, b) + 1);
    select(kind, mods.ctrl ? [...same.ids, ...range] : range, same.anchor);
    return;
  }
  if (mods.ctrl) {
    const ids = same ? (same.ids.includes(id) ? same.ids.filter((x) => x !== id) : [...same.ids, id]) : [id];
    select(kind, ids, id);
    return;
  }
  const all = selectionMap(sel);
  if ((all[kind] ?? []).includes(id) && LANE_KINDS.reduce((n, k) => n + (all[k]?.length ?? 0), 0) > 1) return; // keep group for dragging
  // a grouped item selects its whole group
  const doc = useEditor.getState().doc;
  const g = itemGroup(doc, kind, id);
  if (g) {
    const gm = groupMembers(doc, g);
    if (kind === 'audio') {
      gm.audio = gm.video;
      delete gm.video;
    }
    selectMap(gm, kind);
    return;
  }
  select(kind, [id], id);
}

