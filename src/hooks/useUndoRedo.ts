import { useEffect } from 'react';
import { useDomainStore } from '@/stores/domain-store';

// Global schema undo/redo. Monaco is excluded: it owns its text undo stack,
// and intercepting Ctrl+Z there would desync its model from the schema.
export function useUndoRedo() {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (!(e.ctrlKey || e.metaKey)) return;
      const key = e.key.toLowerCase();
      const isUndo = key === 'z' && !e.shiftKey;
      const isRedo = (key === 'z' && e.shiftKey) || key === 'y';
      if (!isUndo && !isRedo) return;
      const target = e.target as HTMLElement | null;
      // Text surfaces own their undo: Monaco and native form fields must not
      // have Ctrl+Z redirected to the schema history.
      if (target?.closest?.('.monaco-editor, input, textarea, select, [contenteditable]')) return;
      e.preventDefault();
      if (isUndo) {
        useDomainStore.getState().undo();
      } else {
        useDomainStore.getState().redo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
