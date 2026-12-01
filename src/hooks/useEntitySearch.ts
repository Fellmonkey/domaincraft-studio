import { useEffect } from 'react';
import { useUIStore } from '@/stores/ui-store';

// Ctrl+K toggles the entity search palette. Monaco is excluded (Ctrl+K is
// its chord prefix there); everywhere else the palette wins.
export function useEntitySearchHotkey() {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'k') return;
      const target = e.target as HTMLElement | null;
      if (target?.closest?.('.monaco-editor')) return;
      const ui = useUIStore.getState();
      // Never stack the palette on top of the starter modal.
      if (ui.starterOpen) return;
      // Any other modal already open blocks the palette too.
      if (!ui.searchOpen && document.querySelector('dialog[open]')) return;
      e.preventDefault();
      ui.setSearchOpen(!ui.searchOpen);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
