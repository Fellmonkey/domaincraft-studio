import { useShallow } from 'zustand/react/shallow';
import { MousePointerClick } from 'lucide-react';
import { useDomainStore } from '@/stores/domain-store';
import EntityInspector from './EntityInspector';
import Button from '@/components/ui/Button';

export default function Inspector() {
  const selectedEntity = useDomainStore((s) => s.selectedEntity);
  const selectEntity = useDomainStore((s) => s.selectEntity);
  const entityNames = useDomainStore(
    useShallow((s) => Object.keys(s.schema.entities))
  );
  const entityExists = useDomainStore((s) => s.selectedEntity !== null && s.schema.entities[s.selectedEntity] !== undefined);

  if (!entityExists) {
    return (
      <div className="flex flex-col items-center gap-3 h-full text-sm text-muted-foreground p-4 text-center">
        <MousePointerClick size={24} className="text-muted-foreground mt-4" />
        <p>Select an entity on the canvas or in the explorer to inspect its properties</p>
        {entityNames.length > 0 && (
          <div className="flex flex-wrap justify-center gap-1.5">
            {entityNames.slice(0, 5).map((name) => (
              <Button
                key={name}
                variant="ghost"
                onClick={() => selectEntity(name)}
                className="border border-themed px-2 py-1"
              >
                {name}
              </Button>
            ))}
          </div>
        )}
      </div>
    );
  }

  return <EntityInspector entityName={selectedEntity!} />;
}
