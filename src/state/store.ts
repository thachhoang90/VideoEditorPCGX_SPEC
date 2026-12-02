// Global editor state (Zustand). The project document is immutable; every
// edit goes through commit() so it lands in the undo/redo history.
import { create } from 'zustand';
import { createHistory, pushEntry, redo as hRedo, undo as hUndo, type History } from '../core/history';
import { newProject } from '../core/project';
import { syncSubtitles, syncSubtitlesInGesture } from '../core/subtitleSync';
import type { AnalysisCache, ProjectDoc, Transcript } from '../core/types';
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
export type SelKind = 'video' | 'audio' | 'music' | 'image' | 'subtitle';

export interface Selection {
  kind: SelKind;
  ids: string[];
  /** Last clicked item (Shift+click range start). */
  anchor?: string;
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
  loadDoc: (doc: ProjectDoc, extras?: { analysis?: AnalysisCache; transcript?: Transcript }) => void;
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
    // Subtitles follow the video when clips are cut, moved or re-timed.
    const next = syncSubtitles(doc, fn(doc));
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

export function select(kind: SelKind, ids: string[], anchor?: string): void {
  useEditor.setState({ selection: ids.length ? { kind, ids: Array.from(new Set(ids)), anchor: anchor ?? ids[ids.length - 1] } : null });
}

export function clearSelection(): void {
  if (useEditor.getState().selection) useEditor.setState({ selection: null });
}

export function selectedIds(kind: SelKind): string[] {
  const sel = useEditor.getState().selection;
  return sel && sel.kind === kind ? sel.ids : [];
}

/**
 * Click logic shared by every lane: plain click selects one item,
 * Ctrl/Cmd toggles, Shift selects the range from the anchor (lane order).
 */
export function clickSelect(kind: SelKind, id: string, order: string[], mods: { ctrl: boolean; shift: boolean }): void {
  const sel = useEditor.getState().selection;
  const same = sel && sel.kind === kind ? sel : null;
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
  if (same && same.ids.includes(id) && same.ids.length > 1) return; // keep group for dragging
  select(kind, [id], id);
}

