import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useDomainStore } from '@/stores/domain-store';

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

function seedEntity() {
  useDomainStore.setState({ ...initial, past: [], future: [], canUndo: false, canRedo: false });
  const s = useDomainStore.getState();
  s.restoreFromYaml(
    [
      'project:',
      '  name: Shop',
      'entities:',
      '  Product:',
      '    fields:',
      '      id: uuid [primary]',
      '      title: string [required, max:200]',
      '    indexes:',
      '      - fields: [title]',
      '    seed:',
      '      - title: Hammer',
      '',
    ].join('\n'),
  );
}

describe('renameField', () => {
  beforeEach(seedEntity);

  it('renames the key, injects old_name, and rewrites index/seed references', () => {
    const ok = useDomainStore.getState().renameField('Product', 'title', 'name');
    expect(ok).toBe(true);
    const product = useDomainStore.getState().schema.entities.Product!;
    expect(product.fields.name!).toContain('old_name:title');
    expect(product.fields.name!).toContain('required');
    expect(product.fields.name!).toContain('max:200');
    expect(product.fields.title).toBeUndefined();
    expect(product.indexes![0]!.fields).toEqual(['name']);
    expect(product.seed![0]).toEqual({ name: 'Hammer' });
    expect(useDomainStore.getState().fieldOrder.Product).toContain('name');
  });

  it('overwrites a previous old_name with the immediate predecessor', () => {
    const s = useDomainStore.getState();
    expect(s.renameField('Product', 'title', 'name')).toBe(true);
    expect(s.renameField('Product', 'name', 'label')).toBe(true);
    const product = useDomainStore.getState().schema.entities.Product!;
    expect(product.fields.label!).toContain('old_name:name');
    expect(product.fields.label!).not.toContain('old_name:title');
  });

  it('renaming back drops the old_name modifier entirely', () => {
    const s = useDomainStore.getState();
    expect(s.renameField('Product', 'title', 'name')).toBe(true);
    expect(s.renameField('Product', 'name', 'title')).toBe(true);
    const product = useDomainStore.getState().schema.entities.Product!;
    expect(product.fields.title).toBeDefined();
    expect(product.fields.title!).not.toContain('old_name');
  });

  it('rejects collisions, invalid identifiers and missing fields', () => {
    const s = useDomainStore.getState();
    expect(s.renameField('Product', 'title', 'id')).toBe(false);
    expect(s.renameField('Product', 'title', 'bad-name')).toBe(false);
    expect(s.renameField('Product', 'nope', 'name')).toBe(false);
    expect(s.renameField('Nope', 'title', 'name')).toBe(false);
    expect(s.renameField('Product', 'title', 'title')).toBe(false);
  });

  it('rename is undoable through the normal history', () => {
    const s = useDomainStore.getState();
    vi.useFakeTimers();
    expect(s.renameField('Product', 'title', 'name')).toBe(true);
    useDomainStore.getState().undo();
    const product = useDomainStore.getState().schema.entities.Product!;
    expect(product.fields.title).toBeDefined();
    vi.useRealTimers();
  });
});
