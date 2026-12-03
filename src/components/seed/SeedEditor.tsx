import { useMemo, useState } from 'react';
import { useDomainStore } from '@/stores/domain-store';
import { Plus, Trash2, X } from 'lucide-react';
import Select from '@/components/ui/Select';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import { parseFieldDefinition } from '@/lib/yaml-parser';
import { coerceSeedValue, formatSeedValue } from '@/lib/seed-values';
import type { ParsedField } from '@/types/domain';

interface Props {
  entityName: string;
}

export default function SeedEditor({ entityName }: Props) {
  const entity = useDomainStore((s) => s.schema.entities[entityName]);
  const enums = useDomainStore((s) => s.schema.enums);
  const addSeedEntry = useDomainStore((s) => s.addSeedEntry);
  const removeSeedEntry = useDomainStore((s) => s.removeSeedEntry);
  const updateSeedEntry = useDomainStore((s) => s.updateSeedEntry);
  const fields = entity?.fields || {};
  const seed = entity?.seed || [];
  const fieldNames = Object.keys(fields);
  const [adding, setAdding] = useState(false);
  const [newEntry, setNewEntry] = useState<Record<string, string>>({});
  const [justAdded, setJustAdded] = useState<string | null>(null);

  const parsedByField = useMemo(() => {
    const map = new Map<string, ParsedField>();
    for (const fname of fieldNames) {
      map.set(fname, parseFieldDefinition(fname, fields[fname] || 'string'));
    }
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entity?.fields]);

  const enumValuesFor = (fname: string): readonly string[] | undefined => {
    const parsed = parsedByField.get(fname);
    if (parsed?.type === 'enum' && parsed.target) return enums?.[parsed.target];
    return undefined;
  };

  const handleAdd = () => {
    const entry: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(newEntry)) {
      if (v.trim() === '') continue;
      entry[k] = coerceSeedValue(v, parsedByField.get(k), enumValuesFor(k));
    }
    if (Object.keys(entry).length === 0) return;
    addSeedEntry(entityName, entry);
    setJustAdded(String(seed.length));
    setNewEntry({});
    setAdding(false);
  };

  const renderValueInput = (
    fname: string,
    displayValue: string,
    onTextChange: (text: string) => void,
  ) => {
    const parsed = parsedByField.get(fname);
    const enumValues = enumValuesFor(fname);
    if (parsed?.type === 'enum' && enumValues && enumValues.length > 0) {
      return (
        <Select value={displayValue} onChange={(e) => onTextChange(e.target.value)} className="flex-1">
          <option value="">-- Select --</option>
          {[...new Set(enumValues)].map((v) => (
            <option key={v} value={v}>{v}</option>
          ))}
          {displayValue !== '' && !enumValues.includes(displayValue) && (
            <option value={displayValue}>{displayValue} (current)</option>
          )}
        </Select>
      );
    }
    if (parsed?.type === 'boolean') {
      return (
        <Select value={displayValue} onChange={(e) => onTextChange(e.target.value)} className="flex-1">
          <option value="">-- Select --</option>
          <option value="true">true</option>
          <option value="false">false</option>
        </Select>
      );
    }
    const numeric = parsed?.type === 'int' || parsed?.type === 'bigint' || parsed?.type === 'float' || parsed?.type === 'decimal';
    return (
      <input
        type="text"
        inputMode={numeric ? 'numeric' : undefined}
        value={displayValue}
        onChange={(e) => onTextChange(e.target.value)}
        className="flex-1 px-1 py-0.5 text-xs rounded border bg-transparent"
      />
    );
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold uppercase text-muted-foreground">Seed Data</span>
        <Button variant="ghost" size="icon" onClick={() => setAdding(!adding)} title="Add seed entry">
          <Plus size={14} />
        </Button>
      </div>

      {seed.length === 0 && !adding && (
        <EmptyState message="No seed entries" />
      )}

      {seed.map((entry, idx) => (
        <div
          key={idx}
          onAnimationEnd={() => setJustAdded(null)}
          className={`rounded border p-2 space-y-1 text-xs ${String(idx) === justAdded ? 'motion-rise' : ''}`}
        >
          <div className="flex items-center justify-between">
            <span className="text-muted-foreground">Entry {idx + 1}</span>
            <Button
              variant="destructive"
              size="icon"
              title={`Delete seed entry ${idx + 1}`}
              onClick={() => { removeSeedEntry(entityName, idx); setJustAdded(null); }}
            >
              <Trash2 size={10} />
            </Button>
          </div>
          <div className="space-y-1">
            {Object.entries(entry).map(([key, val]) => (
              <div key={key} className="flex flex-col gap-1">
                <span className="block text-[11px] text-muted-foreground truncate">{key}:</span>
                {renderValueInput(key, formatSeedValue(val), (text) => {
                  const updated = {
                    ...entry,
                    [key]: coerceSeedValue(text, parsedByField.get(key), enumValuesFor(key)),
                  };
                  updateSeedEntry(entityName, idx, updated);
                })}
              </div>
            ))}
          </div>
        </div>
      ))}

      {adding && (
        <div className="rounded border p-2 space-y-1.5 motion-expand">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium">New seed entry</span>
            <Button
              variant="ghost"
              size="icon"
              title="Cancel"
              className="p-0.5"
              onClick={() => { setAdding(false); setNewEntry({}); }}
            >
              <X size={12} />
            </Button>
          </div>
          {fieldNames.map((fname) => (
            <div key={fname} className="flex flex-col gap-1">
              <span className="block text-[11px] text-muted-foreground truncate">{fname}:</span>
              {renderValueInput(fname, newEntry[fname] || '', (text) =>
                setNewEntry({ ...newEntry, [fname]: text }),
              )}
            </div>
          ))}
          <Button onClick={handleAdd} className="w-full">
            Add Entry
          </Button>
        </div>
      )}
    </div>
  );
}
