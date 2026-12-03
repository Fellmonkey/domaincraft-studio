import { useState } from 'react';
import { useValidationErrors } from '@/hooks/useValidationErrors';
import { AlertTriangle, XCircle, ChevronDown } from 'lucide-react';
import Button from '@/components/ui/Button';
import { useDomainStore } from '@/stores/domain-store';
import { useUIStore } from '@/stores/ui-store';
import { findLineForPath, parseErrorPath } from '@/lib/yaml-locate';
import { editorHandle } from '@/lib/editor-handle';
import type { ValidationError } from '@/lib/validator';

export default function ValidationErrors() {
  const { hardErrors, warnings } = useValidationErrors();
  const [expanded, setExpanded] = useState(false);

  const jumpToError = (e: ValidationError) => {
    const { entity, field } = parseErrorPath(e.path);
    if (entity) {
      const store = useDomainStore.getState();
      store.selectEntity(entity);
      if (field) store.selectField(field);
      useUIStore.getState().setActiveTab('entities');
      const mode = useUIStore.getState().viewMode;
      if (mode === 'graph' || mode === 'api') {
        useUIStore.getState().setViewMode('split');
      }
    }
    const line = findLineForPath(useDomainStore.getState().yamlText, entity, field);
    if (line !== null) editorHandle.reveal(line);
  };

  if (hardErrors.length === 0 && warnings.length === 0) return null;

  return (
    <div className="border-t border-themed shrink-0 bg-themed-card motion-rise">
      {(hardErrors.length > 0 || warnings.length > 0) && (
        <Button
          variant="ghost"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
          className="w-full flex items-center gap-2 px-3 py-1.5 rounded-none hover:bg-accent/50"
        >
          {hardErrors.length > 0 ? (
            <XCircle size={14} className="text-red-500 shrink-0" />
          ) : (
            <AlertTriangle size={14} className="text-amber-500 shrink-0" />
          )}
          <span className="font-medium">
            {hardErrors.length > 0
              ? `${hardErrors.length} error${hardErrors.length !== 1 ? 's' : ''}`
              : `${warnings.length} warning${warnings.length !== 1 ? 's' : ''}`
            }
          </span>
          <span className="text-muted-foreground">
            {hardErrors.length > 0 && warnings.length > 0
              ? `(${warnings.length} warning${warnings.length !== 1 ? 's' : ''})`
              : ''}
          </span>
          <div className="flex-1" />
          <span className={`inline-flex transition-transform duration-200 ease-out ${expanded ? 'rotate-180' : ''}`}>
            <ChevronDown size={14} />
          </span>
        </Button>
      )}

      {expanded && (
        <div className="max-h-40 overflow-y-auto border-t border-themed px-3 py-1.5 space-y-1">
          {hardErrors.map((e, i) => (
            <button
              key={`err-${i}`}
              type="button"
              onClick={() => jumpToError(e)}
              className="flex gap-2 text-xs text-left w-full rounded px-1 py-0.5 hover:bg-accent/50"
              title="Show in editor"
            >
              <XCircle size={12} className="text-red-500 shrink-0 mt-0.5" />
              <div>
                <span className="text-red-400">{e.path}</span>
                <span className="mx-1 text-muted-foreground">-</span>
                <span>{e.message}</span>
              </div>
            </button>
          ))}
          {warnings.map((e, i) => (
            <button
              key={`warn-${i}`}
              type="button"
              onClick={() => jumpToError(e)}
              className="flex gap-2 text-xs text-left w-full rounded px-1 py-0.5 hover:bg-accent/50"
              title="Show in editor"
            >
              <AlertTriangle size={12} className="text-amber-500 shrink-0 mt-0.5" />
              <div>
                <span className="text-amber-400">{e.path}</span>
                <span className="mx-1 text-muted-foreground">-</span>
                <span>{e.message}</span>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
