import { useState } from 'react';
import { useDomainStore } from '@/stores/domain-store';
import { SPECMETA } from '@/lib/specmeta';
import { Pencil, Plus, Trash2, X } from 'lucide-react';
import Select from '@/components/ui/Select';
import Checkbox from '@/components/ui/Checkbox';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import type { IndexDefinition } from '@/types/domain';

interface Props {
  entityName: string;
}

interface IndexFormProps {
  initial: IndexDefinition;
  fieldNames: string[];
  onSave: (draft: IndexDefinition) => void;
  onCancel: () => void;
  saveLabel: string;
  title?: string;
}

function IndexForm({ initial, fieldNames, onSave, onCancel, saveLabel, title }: IndexFormProps) {
  const [draft, setDraft] = useState<IndexDefinition>(() => ({
    fields: [...initial.fields],
    type: initial.type ?? 'btree',
    sort: initial.sort ? [...initial.sort] : undefined,
    unique: initial.unique,
  }));

  const toggleField = (field: string) => {
    setDraft((prev) => {
      const fields = prev.fields.includes(field)
        ? prev.fields.filter((f) => f !== field)
        : [...prev.fields, field];
      return { ...prev, fields };
    });
  };

  const setSort = (fieldIndex: number) => (e: React.ChangeEvent<HTMLSelectElement>) => {
    setDraft((prev) => {
      const sort = [...(prev.sort || [])];
      sort[fieldIndex] = e.target.value;
      return { ...prev, sort };
    });
  };

  return (
    <div className="rounded border p-2 space-y-2 motion-expand">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium">{title ?? (saveLabel === 'Add Index' ? 'New index' : 'Edit index')}</span>
        <Button
          variant="ghost"
          className="p-0.5"
          onClick={onCancel}
        >
          <X size={12} />
        </Button>
      </div>

      <div>
        <span className="text-xs text-muted-foreground mb-1 block">Fields</span>
        <div className="flex flex-wrap gap-1">
          {fieldNames.map((f) => (
            <Button
              key={f}
              variant={draft.fields.includes(f) ? 'primary' : 'ghost'}
              size="sm"
              onClick={() => toggleField(f)}
              className={`border ${
                draft.fields.includes(f) ? 'border-blue-600' : 'border-border'
              }`}
            >
              {f}
            </Button>
          ))}
        </div>
      </div>

      {draft.fields.length > 0 && (
        <div className="space-y-1 motion-expand">
          <span className="text-xs text-muted-foreground block">Sort direction</span>
          {draft.fields.map((f, i) => (
            <div key={f} className="flex items-center justify-between gap-2">
              <span className="text-xs">{f}</span>
              <Select
                value={draft.sort?.[i] || 'asc'}
                onChange={setSort(i)}
                className="w-28"
              >
                {SPECMETA.sortDirections.map((dir) => (
                  <option key={dir} value={dir}>{dir}</option>
                ))}
              </Select>
            </div>
          ))}
        </div>
      )}

      <div className="flex gap-2">
        <div className="flex-1">
          <Select
            label="Type"
            value={draft.type || 'btree'}
            onChange={(e) => setDraft({ ...draft, type: e.target.value as IndexDefinition['type'] })}
          >
            {SPECMETA.indexTypes.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </Select>
        </div>
        <Checkbox
          checked={draft.unique || false}
          onChange={(checked) => setDraft({ ...draft, unique: checked || undefined })}
          label="Unique"
          className="mt-4"
        />
      </div>

      <Button
        onClick={() => onSave(draft)}
        disabled={draft.fields.length === 0}
        className="w-full disabled:opacity-50"
      >
        {saveLabel}
      </Button>
    </div>
  );
}

export default function IndexEditor({ entityName }: Props) {
  const entity = useDomainStore((s) => s.schema.entities[entityName]);
  const addIndex = useDomainStore((s) => s.addIndex);
  const removeIndex = useDomainStore((s) => s.removeIndex);
  const updateIndex = useDomainStore((s) => s.updateIndex);
  const indexes = entity?.indexes || [];
  const fieldNames = Object.keys(entity?.fields || {});
  const [adding, setAdding] = useState(false);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold uppercase text-muted-foreground">Indexes</span>
        <Button
          variant="ghost"
          size="icon"
          onClick={() => {
            const next = !adding;
            setAdding(next);
            if (next) setEditingIndex(null);
          }}
        >
          <Plus size={14} />
        </Button>
      </div>

      {indexes.length === 0 && !adding && (
        <EmptyState message="No indexes" />
      )}

      {indexes.map((idx, i) => (
        <div key={`${i}-${idx.fields.join('-')}-${idx.type}-${idx.unique}-${idx.sort?.join(',')}`}>
          <div className="flex items-center justify-between rounded border px-2 py-1.5 text-xs group">
            <div className="min-w-0">
              <span className="font-medium">{idx.fields.join(', ')}</span>
              {idx.sort && idx.sort.length > 0 && (
                <span className="text-muted-foreground ml-1">({idx.sort.join(',')})</span>
              )}
              {idx.type && idx.type !== 'btree' && (
                <span className="text-muted-foreground ml-1">({idx.type})</span>
              )}
              {idx.unique && <span className="text-blue-400 ml-1">unique</span>}
            </div>
            <div className="flex items-center gap-1">
              <Button
                variant="ghost"
                size="icon"
                title={`Edit index ${i + 1}`}
                onClick={() => { setEditingIndex(i); setAdding(false); }}
                className="opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-70 duration-150 ease-out"
              >
                <Pencil size={10} />
              </Button>
              <Button
                variant="destructive"
                size="icon"
                onClick={() => { removeIndex(entityName, i); setEditingIndex(null); }}
                className="opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-70 duration-150 ease-out"
              >
                <Trash2 size={10} />
              </Button>
            </div>
          </div>
          {editingIndex === i && (
            <IndexForm
              initial={idx}
              fieldNames={fieldNames}
              saveLabel="Save"
              title={`Edit index ${i + 1}`}
              onSave={(draft) => {
                updateIndex(entityName, i, { ...draft, sort: draft.fields.map((_, j) => draft.sort?.[j] || 'asc') });
                setEditingIndex(null);
              }}
              onCancel={() => setEditingIndex(null)}
            />
          )}
        </div>
      ))}

      {adding && (
        <IndexForm
          initial={{ fields: [], type: 'btree' }}
          fieldNames={fieldNames}
          saveLabel="Add Index"
          title="New index"
          onSave={(draft) => {
            if (draft.fields.length === 0) return;
            const sort = draft.fields.map((_f, j) => draft.sort?.[j] || 'asc');
            addIndex(entityName, { ...draft, sort });
            setAdding(false);
          }}
          onCancel={() => setAdding(false)}
        />
      )}
    </div>
  );
}
