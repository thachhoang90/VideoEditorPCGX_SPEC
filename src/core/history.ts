// Command history for undo/redo. Each entry stores the document before and
// after a command; documents are immutable so entries share structure.

export interface HistoryEntry<T> {
  label: string;
  before: T;
  after: T;
}

export interface History<T> {
  past: HistoryEntry<T>[];
  future: HistoryEntry<T>[];
  limit: number;
}

export function createHistory<T>(limit = 200): History<T> {
  return { past: [], future: [], limit };
}

export function pushEntry<T>(h: History<T>, entry: HistoryEntry<T>): History<T> {
  if (entry.before === entry.after) return h;
  const past = [...h.past, entry];
  if (past.length > h.limit) past.splice(0, past.length - h.limit);
  return { ...h, past, future: [] };
}

export function undo<T>(h: History<T>): { history: History<T>; doc?: T; label?: string } {
  const entry = h.past[h.past.length - 1];
  if (!entry) return { history: h };
  return {
    history: { ...h, past: h.past.slice(0, -1), future: [entry, ...h.future] },
    doc: entry.before,
    label: entry.label,
  };
}

export function redo<T>(h: History<T>): { history: History<T>; doc?: T; label?: string } {
  const entry = h.future[0];
  if (!entry) return { history: h };
  return {
    history: { ...h, past: [...h.past, entry], future: h.future.slice(1) },
    doc: entry.after,
    label: entry.label,
  };
}
