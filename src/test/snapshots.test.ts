import { describe, it, expect, vi } from 'vitest';
import {
  createSnapshot,
  deleteSnapshot,
  loadSnapshots,
  SNAPSHOTS_KEY,
  MAX_SNAPSHOTS,
} from '@/lib/snapshots';

vi.mock('@/lib/wasm-loader', () => ({
  isWasmReady: () => false,
  loadWasmValidator: () => Promise.resolve(false),
  getWasmVersion: () => null,
}));
vi.mock('@/lib/wasm-client', () => ({
  wasmParseField: () => null,
  wasmParseDomain: () => null,
  wasmValidate: () => null,
}));

function memoryStorage(initial: Record<string, string> = {}): Storage {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
    clear: () => map.clear(),
    key: (i: number) => [...map.keys()][i] ?? null,
    get length() { return map.size; },
  } as Storage;
}

const YAML = 'project:\n  name: Shop\nentities:\n  Item:\n    fields:\n      id: uuid [primary]\n';

describe('snapshots', () => {
  it('round-trips create/list/delete', () => {
    const storage = memoryStorage();
    const created = createSnapshot({ name: 'v1', yamlText: YAML }, storage);
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.snapshot.name).toBe('v1');
    expect(loadSnapshots(storage)).toHaveLength(1);
    expect(deleteSnapshot(created.snapshot.id, storage)).toHaveLength(0);
    expect(loadSnapshots(storage)).toHaveLength(0);
  });

  it('returns [] on corrupt JSON and version mismatch', () => {
    expect(loadSnapshots(memoryStorage({ [SNAPSHOTS_KEY]: '{broken' }))).toEqual([]);
    expect(loadSnapshots(memoryStorage({ [SNAPSHOTS_KEY]: JSON.stringify({ v: 2, snapshots: [] }) }))).toEqual([]);
  });

  it('filters malformed entries instead of losing the whole list', () => {
    const good = { id: 'a', name: 'ok', createdAt: 1, yamlText: YAML, origin: 'manual' };
    const blob = JSON.stringify({ v: 1, snapshots: [good, { id: 5 }, null, 'junk'] });
    const loaded = loadSnapshots(memoryStorage({ [SNAPSHOTS_KEY]: blob }));
    expect(loaded).toHaveLength(1);
    expect(loaded[0]!.name).toBe('ok');
  });

  it('refuses invalid YAML and oversized text', () => {
    const storage = memoryStorage();
    // Fallback parser does not throw on most garbage; 'entities: [' is a
    // hard YAML syntax error in both parsers.
    const bad = createSnapshot({ yamlText: 'entities: [\n' }, storage);
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.reason).toBe('invalid-yaml');

    const huge = createSnapshot({ yamlText: 'x'.repeat(300 * 1024) }, storage);
    expect(huge.ok).toBe(false);
    if (!huge.ok) expect(huge.reason).toBe('too-large');
  });

  it('auto-names from project and unique-ifies', () => {
    const storage = memoryStorage();
    const a = createSnapshot({ yamlText: YAML }, storage);
    const b = createSnapshot({ yamlText: YAML }, storage);
    expect(a.ok && b.ok).toBe(true);
    if (a.ok && b.ok) {
      expect(a.snapshot.name).toContain('Shop');
      expect(b.snapshot.name).not.toBe(a.snapshot.name);
    }
  });

  it('manual create at cap fails; safety create evicts oldest pre-* snapshot', () => {
    const storage = memoryStorage();
    const filled: unknown[] = [];
    for (let i = 0; i < MAX_SNAPSHOTS; i++) {
      filled.push({
        id: `id-${i}`,
        name: `s${i}`,
        createdAt: i,
        yamlText: YAML,
        origin: i === 0 ? 'pre-import' : 'manual',
      });
    }
    storage.setItem(SNAPSHOTS_KEY, JSON.stringify({ v: 1, snapshots: filled }));

    const manual = createSnapshot({ name: 'one more', yamlText: YAML }, storage);
    expect(manual.ok).toBe(false);
    if (!manual.ok) expect(manual.reason).toBe('count-full');

    const safety = createSnapshot({ yamlText: YAML, origin: 'pre-restore' }, storage);
    expect(safety.ok).toBe(true);
    if (safety.ok) {
      expect(safety.snapshots).toHaveLength(MAX_SNAPSHOTS);
      expect(safety.snapshots.some((s) => s.id === 'id-0')).toBe(false);
    }
  });

  it('quota failure leaves the previous blob intact', () => {
    const storage = memoryStorage();
    const first = createSnapshot({ name: 'first', yamlText: YAML }, storage);
    expect(first.ok).toBe(true);
    vi.spyOn(storage, 'setItem').mockImplementation(() => {
      throw new DOMException('quota', 'QuotaExceededError');
    });
    const second = createSnapshot({ name: 'second', yamlText: YAML }, storage);
    expect(second.ok).toBe(false);
    if (!second.ok) expect(second.reason).toBe('storage-full');
    expect(loadSnapshots(storage).map((s) => s.name)).toEqual(['first']);
  });
});
