import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { useDomainStore } from '@/stores/domain-store';
import { useUIStore } from '@/stores/ui-store';
import { useModalDialog } from '@/hooks/useModalDialog';

// Ctrl+K entity palette as a native modal dialog: the browser provides
// focus containment, Esc dismissal and focus return; light dismiss comes
// from closedby="any" with a pointer fallback where unsupported.
export default function EntitySearch() {
  const entities = useDomainStore((s) => s.schema.entities);
  const selectEntity = useDomainStore((s) => s.selectEntity);
  const setSearchOpen = useUIStore((s) => s.setSearchOpen);
  const { ref, dialogProps, close: closeDialog } = useModalDialog(() => setSearchOpen(false));
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);

  const names = useMemo(() => {
    const q = query.trim().toLowerCase();
    const all = Object.keys(entities);
    return q ? all.filter((n) => n.toLowerCase().includes(q)) : all;
  }, [entities, query]);

  const choose = (name: string) => {
    selectEntity(name);
    useUIStore.getState().setActiveTab('entities');
    const mode = useUIStore.getState().viewMode;
    if (mode === 'api' || mode === 'code') {
      useUIStore.getState().setViewMode('graph');
    }
    closeDialog();
  };

  return (
    <dialog
      ref={ref}
      {...dialogProps}
      aria-labelledby="entity-search-title"
      style={{ color: 'hsl(var(--foreground))' }}
      className="fixed left-1/2 top-[12vh] m-0 w-[min(28rem,calc(100vw-2rem))] -translate-x-1/2 rounded-lg border border-themed bg-themed-card p-0 shadow-2xl palette-dialog"
    >
      <h2 id="entity-search-title" className="sr-only">Search entities</h2>
      <div className="flex items-center gap-2 px-3 border-b border-themed">
        <Search size={14} className="text-muted-foreground shrink-0" />
        <input
          autoFocus
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setActive((a) => Math.min(a + 1, Math.max(0, names.length - 1)));
            }
            if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActive((a) => Math.max(a - 1, 0));
            }
            if (e.key === 'Enter' && names[active]) choose(names[active]!);
          }}
          placeholder="Search entities…"
          aria-label="Search entities"
          role="combobox"
          aria-expanded={names.length > 0}
          aria-controls="entity-search-listbox"
          aria-activedescendant={names[active] ? `entity-option-${active}` : undefined}
          autoComplete="off"
          className="w-full py-2.5 text-sm bg-transparent outline-none placeholder:text-muted-foreground"
        />
        <kbd className="text-[10px] text-muted-foreground border border-themed rounded px-1 shrink-0">ESC</kbd>
      </div>
      <div id="entity-search-listbox" role="listbox" aria-label="Entities" className="max-h-72 overflow-y-auto py-1">
        {names.length === 0 && (
          <p className="px-3 py-2 text-xs text-muted-foreground">No entities match.</p>
        )}
        {names.map((name, i) => (
          <button
            key={name}
            id={`entity-option-${i}`}
            type="button"
            role="option"
            tabIndex={-1}
            aria-selected={i === active}
            onMouseEnter={() => setActive(i)}
            onClick={() => choose(name)}
            className={`block w-full text-left px-3 py-1.5 text-sm ${
              i === active ? 'bg-accent text-accent-foreground' : 'hover:bg-accent/50'
            }`}
          >
            {name}
            <span className="ml-2 text-xs text-muted-foreground">
              {Object.keys(entities[name]!.fields).length} fields
            </span>
          </button>
        ))}
      </div>
    </dialog>
  );
}
