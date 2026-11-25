import { describe, it, expect, vi } from 'vitest';
import { AUTOSAVE_KEY, loadAutosave, saveAutosave, clearAutosave, type Autosave } from '@/lib/persistence';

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

const entry: Autosave = { v: 1, yamlText: 'project:\n  name: X\n', fieldOrder: { E: ['id'] }, savedAt: 123 };

describe('persistence', () => {
  it('round-trips an autosave entry', () => {
    const storage = memoryStorage();
    expect(saveAutosave(entry, storage)).toBe(true);
    expect(loadAutosave(storage)).toEqual(entry);
  });

  it('returns null when nothing is stored', () => {
    expect(loadAutosave(memoryStorage())).toBeNull();
  });

  it('returns null on corrupt JSON', () => {
    const storage = memoryStorage({ [AUTOSAVE_KEY]: '{not json' });
    expect(loadAutosave(storage)).toBeNull();
  });

  it('returns null on version mismatch or missing yamlText', () => {
    expect(loadAutosave(memoryStorage({ [AUTOSAVE_KEY]: JSON.stringify({ v: 2, yamlText: 'x' }) }))).toBeNull();
    expect(loadAutosave(memoryStorage({ [AUTOSAVE_KEY]: JSON.stringify({ v: 1 }) }))).toBeNull();
  });

  it('defaults fieldOrder and savedAt when absent', () => {
    const storage = memoryStorage({ [AUTOSAVE_KEY]: JSON.stringify({ v: 1, yamlText: 'x' }) });
    expect(loadAutosave(storage)).toEqual({ v: 1, yamlText: 'x', fieldOrder: {}, savedAt: 0 });
  });

  it('save returns false instead of throwing when quota is exceeded', () => {
    const storage = memoryStorage();
    vi.spyOn(storage, 'setItem').mockImplementation(() => {
      throw new DOMException('quota', 'QuotaExceededError');
    });
    expect(saveAutosave(entry, storage)).toBe(false);
  });

  it('clearAutosave removes the key and never throws', () => {
    const storage = memoryStorage();
    saveAutosave(entry, storage);
    clearAutosave(storage);
    expect(loadAutosave(storage)).toBeNull();
    const broken = memoryStorage();
    vi.spyOn(broken, 'removeItem').mockImplementation(() => {
      throw new Error('nope');
    });
    expect(() => clearAutosave(broken)).not.toThrow();
  });
});
