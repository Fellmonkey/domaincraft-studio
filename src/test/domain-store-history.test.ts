import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { useDomainStore, isModelDirty, exportYamlText } from '@/stores/domain-store';

vi.mock('@/lib/wasm-loader', () => ({
  isWasmReady: () => false,
  loadWasmValidator: () => Promise.resolve(false),
  getWasmVersion: () => null,
}));

vi.mock('@/lib/wasm-client', () => ({
  wasmParseField: () => null,
  wasmParseDomain: () => null,
  wasmValidate: () => null,
  wasmGenerate: () => null,
}));

const initial = useDomainStore.getState();

let clockBump = 0;

function reset() {
  // Expire the history coalesce window. The store's lastPushAt is module
  // state in fake-clock time, and reinstalling fake timers resets the base
  // to real now — so jump the system time to a monotonically increasing
  // far-future epoch on every reset instead of advancing relatively.
  vi.advanceTimersByTime(1000);
  clockBump += 300_000;
  vi.setSystemTime(new Date(2_000_000_000_000 + clockBump));
  useDomainStore.setState({ ...initial, past: [], future: [], canUndo: false, canRedo: false });
}

describe('domain-store undo/redo', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    reset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('undoes and redoes a GUI edit', () => {
    const s = useDomainStore.getState();
    s.updateProject({ name: 'Renamed' });
    expect(useDomainStore.getState().schema.project.name).toBe('Renamed');
    expect(useDomainStore.getState().canUndo).toBe(true);

    useDomainStore.getState().undo();
    expect(useDomainStore.getState().schema.project.name).toBe('MyApp');
    expect(useDomainStore.getState().canRedo).toBe(true);

    useDomainStore.getState().redo();
    expect(useDomainStore.getState().schema.project.name).toBe('Renamed');
  });

  it('coalesces a typing burst into one history entry', () => {
    const s = useDomainStore.getState();
    s.updateProject({ name: 'A' });
    s.updateProject({ name: 'AB' });
    s.updateProject({ name: 'ABC' });
    expect(useDomainStore.getState().past.length).toBe(1);

    useDomainStore.getState().undo();
    expect(useDomainStore.getState().schema.project.name).toBe('MyApp');
  });

  it('pushes a new entry after the coalesce window', () => {
    const s = useDomainStore.getState();
    s.updateProject({ name: 'A' });
    vi.advanceTimersByTime(801);
    s.updateProject({ name: 'B' });
    expect(useDomainStore.getState().past.length).toBe(2);

    useDomainStore.getState().undo();
    expect(useDomainStore.getState().schema.project.name).toBe('A');
    useDomainStore.getState().undo();
    expect(useDomainStore.getState().schema.project.name).toBe('MyApp');
  });

  it('clears the redo stack on a new mutation after undo', () => {
    const s = useDomainStore.getState();
    s.updateProject({ name: 'A' });
    useDomainStore.getState().undo();
    vi.advanceTimersByTime(801);
    useDomainStore.getState().updateProject({ name: 'C' });
    expect(useDomainStore.getState().canRedo).toBe(false);
    expect(useDomainStore.getState().future.length).toBe(0);
  });

  it('setYamlText alone pushes no history (raw keystrokes)', () => {
    useDomainStore.getState().setYamlText('project:\n  name: Typed\n');
    expect(useDomainStore.getState().past.length).toBe(0);
  });

  it('clamps selection when undo removes the selected entity', () => {
    const s = useDomainStore.getState();
    s.addEntity('Product');
    expect(useDomainStore.getState().selectedEntity).toBe('Product');
    useDomainStore.getState().undo();
    expect(useDomainStore.getState().selectedEntity).toBeNull();
  });

  it('caps history at 100 entries', () => {
    const s = useDomainStore.getState();
    for (let i = 0; i < 120; i++) {
      s.updateProject({ name: `N${i}` });
      vi.advanceTimersByTime(801);
    }
    expect(useDomainStore.getState().past.length).toBeLessThanOrEqual(100);
  });
});

describe('domain-store restore + dirty tracking', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    reset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('restoreFromYaml applies the schema and marks it saved (not dirty)', () => {
    const ok = useDomainStore.getState().restoreFromYaml('project:\n  name: Restored\nentities: {}\n');
    expect(ok).toBe(true);
    const s = useDomainStore.getState();
    expect(s.schema.project.name).toBe('Restored');
    expect(s.yamlText).toBe(s.savedYamlText);
    expect(s.schemaVersion).toBe(s.savedSchemaVersion);
    expect(s.canUndo).toBe(false);
  });

  it('a GUI edit makes the model dirty until markSaved', () => {
    const s = useDomainStore.getState();
    s.updateProject({ name: 'Dirty' });
    const dirty = useDomainStore.getState();
    expect(
      dirty.yamlText !== dirty.savedYamlText || dirty.schemaVersion !== dirty.savedSchemaVersion,
    ).toBe(true);

    dirty.markSaved(dirty.yamlText, dirty.schemaVersion, Date.now());
    const clean = useDomainStore.getState();
    expect(clean.yamlText === clean.savedYamlText && clean.schemaVersion === clean.savedSchemaVersion).toBe(true);
    expect(clean.savedAt).toBeGreaterThan(0);
  });
});

describe('domain-store sync invariants', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    reset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('isModelDirty is false after restoring non-canonical YAML (gui source, equal versions)', () => {
    const restored = useDomainStore.getState().restoreFromYaml(
      '# a comment\n\nproject:\n  name: Restored\nentities: {}\n',
    );
    expect(restored).toBe(true);
    expect(isModelDirty(useDomainStore.getState())).toBe(false);
  });

  it('isModelDirty is true for unsynced differing YAML text', () => {
    const s = useDomainStore.getState();
    s.restoreFromYaml('project:\n  name: Base\nentities: {}\n');
    useDomainStore.getState().setYamlText('project:\n  name: Typed\nentities: {}\n');
    // source flips to yaml only after a successful sync; simulate by syncing once
    useDomainStore.getState().syncFromYaml();
    useDomainStore.getState().setYamlText('project:\n  name: TypedMore\nentities: {}\n');
    expect(isModelDirty(useDomainStore.getState())).toBe(true);
  });

  it('exportYamlText prefers pending editor text, serializes for gui edits', () => {
    const s = useDomainStore.getState();
    s.updateProject({ name: 'GuiName' });
    expect(exportYamlText(useDomainStore.getState())).toContain('GuiName');
    useDomainStore.getState().setYamlText('project:\n  name: TypedName\nentities: {}\n');
    expect(exportYamlText(useDomainStore.getState())).toBe('project:\n  name: TypedName\nentities: {}\n');
  });

  it('setYamlText cancels a pending GUI serialization (does not clobber typing)', () => {
    const s = useDomainStore.getState();
    s.updateProject({ name: 'GuiName' }); // schedules serialize in 200ms
    vi.advanceTimersByTime(100);
    useDomainStore.getState().setYamlText('project:\n  name: Typed\nentities: {}\n');
    vi.advanceTimersByTime(500);
    expect(useDomainStore.getState().yamlText).toBe('project:\n  name: Typed\nentities: {}\n');
  });

  it('first sync after undo does not push history or clear redo', () => {
    // Start from a restored (parsed-origin) schema, as at boot: the parser
    // materializes keys (database/auth/...) a hand-built schema lacks, and
    // the equality skip compares canonical parsed forms.
    useDomainStore.getState().restoreFromYaml('project:\n  name: MyApp\nentities: {}\n');
    const s = useDomainStore.getState();
    s.updateProject({ name: 'A' });
    vi.advanceTimersByTime(1000);
    useDomainStore.getState().undo();
    expect(useDomainStore.getState().canRedo).toBe(true);
    useDomainStore.getState().syncFromYaml(); // the pending Monaco sync landing after undo
    const after = useDomainStore.getState();
    expect(after.canRedo).toBe(true);
    expect(after.future.length).toBe(1);
    expect(after.past.length).toBe(0);
    // the next genuine edit syncs normally again
    useDomainStore.getState().setYamlText('project:\n  name: B\nentities: {}\n');
    useDomainStore.getState().syncFromYaml();
    expect(useDomainStore.getState().past.length).toBe(1);
    expect(useDomainStore.getState().canRedo).toBe(false);
  });

  it('syncFromYaml equality skip: canonically-equal YAML pushes no history and bumps no version', () => {
    useDomainStore.getState().restoreFromYaml('project:\n  name: Base\nentities: {}\n');
    useDomainStore.getState().setYamlText('project:\n  name: Typed\nentities: {}\n');
    expect(useDomainStore.getState().syncFromYaml()).toBe(true);
    const before = useDomainStore.getState();
    const version = before.schemaVersion;
    const pastLength = before.past.length;

    // Same model, different text (comment, blank line, key order).
    useDomainStore.getState().setYamlText('# a comment\n\nentities: {}\nproject:\n  name: Typed\n');
    expect(useDomainStore.getState().syncFromYaml()).toBe(true);
    const after = useDomainStore.getState();
    expect(after.schemaVersion).toBe(version);
    expect(after.past.length).toBe(pastLength);
    expect(after.yamlPendingSync).toBe(false);
  });

  it('isModelDirty pending clause: pending unsynced text is dirty even when source is gui', () => {
    useDomainStore.getState().restoreFromYaml('project:\n  name: Base\nentities: {}\n');
    useDomainStore.getState().setYamlText('project:\n  name: Typed\nentities: {}\n');
    const s = useDomainStore.getState();
    expect(s.lastChangeSource).toBe('gui');
    expect(s.yamlPendingSync).toBe(true);
    expect(s.schemaVersion).toBe(s.savedSchemaVersion);
    expect(isModelDirty(s)).toBe(true);
  });

  it('applyExternalYaml stamps savedAt', () => {
    const ok = useDomainStore.getState().applyExternalYaml('project:\n  name: Agent\nentities: {}\n');
    expect(ok).toBe(true);
    expect(useDomainStore.getState().savedAt).toBeGreaterThan(0);
  });

  it('applyExternalYaml applies verbatim, is undoable and marks saved', () => {
    const s = useDomainStore.getState();
    s.updateProject({ name: 'Before' });
    vi.advanceTimersByTime(1000);
    const ok = useDomainStore.getState().applyExternalYaml('project:\n  name: Agent\nentities: {}\n');
    expect(ok).toBe(true);
    const applied = useDomainStore.getState();
    expect(applied.schema.project.name).toBe('Agent');
    expect(applied.yamlText).toBe('project:\n  name: Agent\nentities: {}\n');
    expect(applied.schemaVersion).toBe(applied.savedSchemaVersion);
    useDomainStore.getState().undo();
    expect(useDomainStore.getState().schema.project.name).toBe('Before');
  });

  it('coalescing is per-source: yaml sync right after a gui edit still pushes', () => {
    // No-op sync of the current text (equality skip: no history push).
    useDomainStore.getState().syncFromYaml();
    const base = useDomainStore.getState().past.length;
    const s = useDomainStore.getState();
    s.updateProject({ name: 'GuiEdit' });
    expect(useDomainStore.getState().past.length).toBe(base + 1);
    useDomainStore.getState().setYamlText('project:\n  name: YamlEdit\nentities: {}\n');
    useDomainStore.getState().syncFromYaml();
    expect(useDomainStore.getState().past.length).toBe(base + 2);
  });
});
