import { useMemo, useState } from 'react';
import { Camera, Trash2, X } from 'lucide-react';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import { useDomainStore, exportYamlText } from '@/stores/domain-store';
import { useUIStore } from '@/stores/ui-store';
import { useModalDialog } from '@/hooks/useModalDialog';
import {
  createSnapshot,
  deleteSnapshot,
  loadSnapshots,
  MAX_SNAPSHOTS,
  type CreateSnapshotResult,
  type Snapshot,
} from '@/lib/snapshots';
import { parseDomainYaml } from '@/lib/yaml-parser';
import { diffSchemas } from '@/lib/schema-diff';
import SchemaDiffView from '@/components/diff/SchemaDiffView';

const CURRENT = '__current__';

function reasonText(result: Exclude<CreateSnapshotResult, { ok: true }>): string {
  switch (result.reason) {
    case 'too-large':
      return 'Model is too large to snapshot (export the file instead).';
    case 'count-full':
      return `Snapshot limit (${MAX_SNAPSHOTS}) reached — delete one first.`;
    case 'storage-full':
      return 'Browser storage is full — delete a snapshot or export the file.';
    case 'invalid-yaml':
      return 'Current YAML does not parse — fix syntax errors first.';
    case 'name-too-long':
      return 'Name is too long (max 80 chars).';
  }
}

export default function SnapshotsPanel() {
  const setOpen = useUIStore((s) => s.setSnapshotsOpen);
  const panelOpen = useUIStore((s) => s.snapshotsOpen);
  const schemaVersion = useDomainStore((s) => s.schemaVersion);
  const { ref, dialogProps, close: closeDialog } = useModalDialog(() => setOpen(false), panelOpen);

  const [list, setList] = useState<Snapshot[]>(() => loadSnapshots());
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [armedRestore, setArmedRestore] = useState<string | null>(null);
  const [armedDelete, setArmedDelete] = useState<string | null>(null);
  const [compareLeft, setCompareLeft] = useState<string>(CURRENT);
  const [compareRight, setCompareRight] = useState<string>(CURRENT);
  const [justCreatedId, setJustCreatedId] = useState<string | null>(null);

  // Load the list whenever the panel opens (controlled dialog stays mounted).
  const [wasOpen, setWasOpen] = useState(false);
  if (panelOpen && !wasOpen) {
    setWasOpen(true);
    setList(loadSnapshots());
    setCompareLeft(loadSnapshots()[0]?.id ?? CURRENT);
    setCompareRight(CURRENT);
    setJustCreatedId(null);
  }
  if (!panelOpen && wasOpen) {
    setWasOpen(false);
    setJustCreatedId(null);
  }

  const handleCreate = () => {
    const state = useDomainStore.getState();
    const result = createSnapshot({ name: name || undefined, yamlText: exportYamlText(state) });
    if (result.ok) {
      setJustCreatedId(result.snapshot.id);
      setList(result.snapshots);
      setName('');
      setError(null);
    } else {
      setError(reasonText(result));
    }
  };

  const handleRestore = (snap: Snapshot) => {
    createSnapshot({ yamlText: exportYamlText(useDomainStore.getState()), origin: 'pre-restore' });
    if (useDomainStore.getState().restoreFromYaml(snap.yamlText)) {
      setArmedRestore(null);
      closeDialog();
    } else {
      setError(`Snapshot "${snap.name}" could not be parsed — it may be corrupted.`);
    }
  };

  const handleDelete = (id: string) => {
    setList(deleteSnapshot(id));
    setArmedDelete(null);
  };

  const resolveSide = (id: string): { label: string; schema?: ReturnType<typeof parseDomainYaml>['schema']; error?: string } => {
    if (id === CURRENT) {
      return { label: 'Current model', schema: useDomainStore.getState().schema };
    }
    const snap = list.find((s) => s.id === id);
    if (!snap) return { label: id, error: 'Snapshot no longer exists.' };
    try {
      return { label: snap.name, schema: parseDomainYaml(snap.yamlText).schema };
    } catch (e) {
      return { label: snap.name, error: `Could not parse "${snap.name}": ${e instanceof Error ? e.message : String(e)}` };
    }
  };

  const diff = useMemo(() => {
    if (!panelOpen) return null;
    const left = resolveSide(compareLeft);
    const right = resolveSide(compareRight);
    if (left.error || right.error || !left.schema || !right.schema) return null;
    return { left, right, result: diffSchemas(left.schema, right.schema) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [panelOpen, compareLeft, compareRight, list, schemaVersion]);

  return (
    <dialog
      ref={ref}
      {...dialogProps}
      aria-labelledby="snapshots-title"
      style={{ color: 'hsl(var(--foreground))' }}
      className="m-auto max-h-[90vh] w-[min(40rem,calc(100vw-2rem))] flex-col rounded-lg border border-themed bg-themed-card p-0 shadow-2xl [open]:flex"
    >
      <div className="flex items-center gap-2 px-4 py-3 border-b border-themed">
        <h2 id="snapshots-title" className="text-sm font-semibold">Snapshots</h2>
        <span className="text-xs text-muted-foreground hidden sm:inline">
          named local versions of the model ({list.length}/{MAX_SNAPSHOTS})
        </span>
        <div className="flex-1" />
        <Button variant="ghost" size="icon" onClick={closeDialog} title="Close" aria-label="Close">
          <X size={16} />
        </Button>
      </div>

      <div className="overflow-y-auto px-4 py-3 space-y-4">
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-0 flex-1">
            <Input
              label="Snapshot name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Auto-named from project + time"
              onKeyDown={(e) => e.key === 'Enter' && handleCreate()}
            />
          </div>
          <Button onClick={handleCreate}>
            <Camera size={14} /> Save current
          </Button>
        </div>
        {error && (
          <p role="alert" className="text-xs text-red-400 motion-expand">{error}</p>
        )}

        {list.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            No snapshots yet. Save one before risky edits — agent imports and restores do it automatically.
          </p>
        ) : (
          <ul className="space-y-1">
            {list.map((snap) => (
              <li key={snap.id} onAnimationEnd={() => setJustCreatedId(null)} className={`rounded border border-themed px-3 py-2 ${snap.id === justCreatedId ? 'motion-rise' : ''}`}>
                <div className="flex items-center gap-2 text-xs">
                  <span className="font-medium truncate">{snap.name}</span>
                  <span className="text-muted-foreground shrink-0">
                    {Math.max(1, Math.round(snap.yamlText.length / 1024))} KB ·{' '}
                    {new Date(snap.createdAt).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                  </span>
                  <span className="flex-1" />
                  <Button variant="ghost" size="sm" onClick={() => { setArmedRestore(snap.id); setArmedDelete(null); }}>
                    Restore
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => { setCompareLeft(snap.id); setCompareRight(CURRENT); }}>
                    Compare
                  </Button>
                  <Button
                    variant="destructive"
                    size="icon"
                    title={`Delete snapshot ${snap.name}`}
                    onClick={() => { setArmedDelete(snap.id); setArmedRestore(null); }}
                  >
                    <Trash2 size={12} />
                  </Button>
                </div>
                {armedRestore === snap.id && (
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-amber-500 motion-expand">
                    <span>Restore replaces the current model (a safety snapshot is saved first).</span>
                    <Button size="sm" onClick={() => handleRestore(snap)}>Confirm restore</Button>
                    <Button variant="ghost" size="sm" onClick={() => setArmedRestore(null)}>Cancel</Button>
                  </div>
                )}
                {armedDelete === snap.id && (
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-red-400 motion-expand">
                    <span>Delete this snapshot permanently?</span>
                    <Button variant="destructive" size="sm" onClick={() => handleDelete(snap.id)}>Confirm delete</Button>
                    <Button variant="ghost" size="sm" onClick={() => setArmedDelete(null)}>Cancel</Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}

        {list.length > 0 && (
          <section className="space-y-2 border-t border-themed pt-3">
            <h3 className="text-xs font-semibold uppercase text-muted-foreground">Compare</h3>
            <div className="grid grid-cols-2 gap-2">
              <Select label="Left" value={compareLeft} onChange={(e) => setCompareLeft(e.target.value)}>
                <option value={CURRENT}>Current model</option>
                {list.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </Select>
              <Select label="Right" value={compareRight} onChange={(e) => setCompareRight(e.target.value)}>
                <option value={CURRENT}>Current model</option>
                {list.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </Select>
            </div>
            {diff ? (
              <div key={`${compareLeft}>${compareRight}`} className="motion-fade-in">
                <SchemaDiffView diff={diff.result} />
              </div>
            ) : (
              <p className="text-xs text-red-400">
                {resolveSide(compareLeft).error ?? resolveSide(compareRight).error ?? 'Could not compare.'}
              </p>
            )}
          </section>
        )}

        <p className="text-[11px] text-muted-foreground">
          Stored in this browser only (localStorage), not synced anywhere. Clearing site data removes them — export important models as files.
        </p>
      </div>
    </dialog>
  );
}
