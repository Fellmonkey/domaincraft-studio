import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { SPECMETA } from '@/lib/specmeta';
import { useDomainStore } from '@/stores/domain-store';
import { useUIStore } from '@/stores/ui-store';
import { useModalDialog } from '@/hooks/useModalDialog';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';

// First-run starter picker as a native modal dialog. Scenarios come from the
// core via goSpecmeta (same list `domaincraft init` writes); choosing one
// loads the template and applies the project name through the normal store
// mutation, so quoting is owned by the YAML serializer.
export default function StarterPicker() {
  const setStarterOpen = useUIStore((s) => s.setStarterOpen);
  const { ref, dialogProps, close: closeDialog } = useModalDialog(() => setStarterOpen(false));
  const nameRef = useRef<HTMLInputElement>(null);
  useEffect(() => { nameRef.current?.focus(); }, []);
  const [name, setName] = useState('MyApp');
  const [loadError, setLoadError] = useState<string | null>(null);
  const scenarios = SPECMETA.scenarios;

  const close = () => closeDialog();

  const applyName = () => {
    const trimmed = name.trim();
    if (trimmed) useDomainStore.getState().updateProject({ name: trimmed });
  };

  const chooseScenario = (template: string) => {
    const store = useDomainStore.getState();
    if (store.restoreFromYaml(template)) {
      applyName();
      close();
    } else {
      setLoadError('This scenario could not be loaded. Pick another scenario or start blank.');
    }
  };

  return (
    <dialog
      ref={ref}
      {...dialogProps}
      aria-labelledby="starter-title"
      style={{ color: 'hsl(var(--foreground))' }}
      className="@container m-auto w-[min(42rem,calc(100vw-2rem))] max-h-[90vh] rounded-lg border border-themed bg-themed-card p-0 shadow-xl"
    >
      <div className="max-h-[90vh] overflow-y-auto p-5">
        <div className="flex items-start justify-between mb-1">
          <h2 id="starter-title" className="text-base font-semibold">Start a domain model</h2>
          <Button variant="ghost" size="icon" onClick={close} title="Close" aria-label="Close">
            <X size={16} />
          </Button>
        </div>
        <p className="text-xs text-muted-foreground mb-4">
          Pick a starter scenario — the same templates <span className="font-mono">domaincraft init</span> writes —
          or start blank and add entities on the canvas.
        </p>

        <div className="max-w-xs mb-4">
          <Input
            ref={nameRef}
            label="Project name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="MyApp"
            autoFocus
          />
        </div>

        {scenarios.length > 0 ? (
          <div className="grid grid-cols-1 @min-[480px]:grid-cols-2 gap-2 mb-4">
            {scenarios.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => chooseScenario(s.template)}
                className="text-left rounded-md border border-themed p-3 hover:bg-accent/50 transition-[transform,background-color] duration-150 ease-out active:scale-[0.97]"
              >
                <span className="block text-sm font-medium mb-0.5">{s.label}</span>
                <span className="block text-xs text-muted-foreground">{s.description}</span>
              </button>
            ))}
          </div>
        ) : (
          <p className="text-xs text-muted-foreground mb-4">
            Starter scenarios are unavailable (core WASM data did not load). Blank model is fully usable.
          </p>
        )}

        {loadError && (
          <p role="alert" className="text-xs text-red-400 mb-3">{loadError}</p>
        )}

        <div className="flex justify-end gap-2">
          <Button
            variant="ghost"
            onClick={() => {
              applyName();
              close();
            }}
          >
            Blank model
          </Button>
        </div>
      </div>
    </dialog>
  );
}
