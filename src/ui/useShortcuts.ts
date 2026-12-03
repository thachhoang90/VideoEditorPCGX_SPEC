import { useEffect } from 'react';
import { engine } from '../media/player';
import { useEditor } from '../state/store';
import { saveProject } from '../state/actions';
import { deleteSelected, duplicateSelected, groupSelected, selectAll, splitAtPlayhead, ungroupSelected } from './editActions';

function isTyping(e: KeyboardEvent): boolean {
  const t = e.target as HTMLElement | null;
  if (!t) return false;
  const tag = t.tagName;
  if (tag === 'TEXTAREA' || t.isContentEditable) return true;
  if (tag === 'INPUT') {
    const type = (t as HTMLInputElement).type;
    return !['range', 'checkbox', 'radio', 'button'].includes(type);
  }
  return tag === 'SELECT';
}

export function useShortcuts(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e)) return;
      const st = useEditor.getState();
      if (st.dialogs.export || st.dialogs.settings) return;
      const ctrl = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (ctrl && k === 'z' && !e.shiftKey) {
        e.preventDefault();
        st.undo();
      } else if (ctrl && (k === 'y' || (k === 'z' && e.shiftKey))) {
        e.preventDefault();
        st.redo();
      } else if (ctrl && k === 'a') {
        e.preventDefault();
        selectAll();
      } else if (ctrl && k === 'g') {
        // Ctrl+G group, Ctrl+Shift+G ungroup (like CapCut)
        e.preventDefault();
        if (e.shiftKey) ungroupSelected();
        else groupSelected();
      } else if (ctrl && k === 'd') {
        e.preventDefault();
        duplicateSelected();
      } else if (ctrl && k === 's') {
        e.preventDefault();
        void saveProject(e.shiftKey);
      } else if (!ctrl && k === 's') {
        e.preventDefault();
        splitAtPlayhead();
      } else if (k === 'delete' || k === 'backspace') {
        e.preventDefault();
        deleteSelected();
      } else if (k === ' ') {
        e.preventDefault();
        engine.toggle();
      } else if (k === 'arrowleft') {
        e.preventDefault();
        engine.step(e.shiftKey ? -10 : -1);
      } else if (k === 'arrowright') {
        e.preventDefault();
        engine.step(e.shiftKey ? 10 : 1);
      } else if (k === 'home') {
        engine.seek(0);
      } else if (k === 'escape') {
        useEditor.setState({ selection: null });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
