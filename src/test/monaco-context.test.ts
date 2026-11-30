import { describe, it, expect, vi } from 'vitest';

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

import { detectContext } from '@/lib/monaco/context';

function at(text: string, lineSubstr: string, col?: number) {
  const lines = text.split('\n');
  const idx = lines.findIndex((l) => l.includes(lineSubstr));
  if (idx < 0) throw new Error(`line not found: ${lineSubstr}`);
  return { line: idx + 1, column: col ?? lines[idx]!.length + 1, lines };
}

const DOC = [
  'project:',
  '  name: Shop',
  'database: ',
  'auth:',
  '  type: ',
  '  roles:',
  '    - ',
  'entities:',
  '  Product:',
  '    features:',
  '      - ',
  '    fields:',
  '      title: ',
  '      tags: relation(',
  '      categoryId: relation(Category) [',
  '      price: decimal [required, gt',
  '    permissions:',
  '      read: [',
].join('\n');

describe('detectContext', () => {
  it('top-level keys at document start', () => {
    expect(detectContext(DOC, 1, 1)).toEqual({ kind: 'top' });
    expect(detectContext(DOC, 1, 3)).toEqual({ kind: 'top' });
  });

  it('project subkeys', () => {
    const { line, column } = at(DOC, 'name: Shop');
    // Cursor right after "name" (before the colon): key position under project.
    expect(detectContext(DOC, line, column - 6)).toMatchObject({ kind: 'keys', path: ['project'] });
  });

  it('database value enum', () => {
    const { line, column } = at(DOC, 'database:');
    expect(detectContext(DOC, line, column)).toMatchObject({ kind: 'value-enum' });
  });

  it('auth type value enum', () => {
    const { line, column } = at(DOC, 'type:');
    const ctx = detectContext(DOC, line, column);
    expect(ctx.kind).toBe('value-enum');
    if (ctx.kind === 'value-enum') expect(ctx.values).toContain('jwt');
  });

  it('roles list item', () => {
    const { line, column } = at(DOC, '    - ');
    expect(detectContext(DOC, line, column)).toMatchObject({ kind: 'list-item', path: ['auth', 'roles'] });
  });

  it('features list item', () => {
    const { line, column } = at(DOC, '      - ');
    expect(detectContext(DOC, line, column)).toMatchObject({ kind: 'list-item', path: expect.arrayContaining(['features']) });
  });

  it('entity keys under an entity', () => {
    const { line, column } = at(DOC, 'features:');
    expect(detectContext(DOC, line, column - 2)).toMatchObject({ kind: 'keys', path: ['entities', 'Product'] });
  });

  it('field type position', () => {
    const { line, column } = at(DOC, 'title:');
    expect(detectContext(DOC, line, column)).toEqual({ kind: 'field-type', entity: 'Product' });
  });

  it('relation target inside parens', () => {
    const { line, column } = at(DOC, 'relation(');
    expect(detectContext(DOC, line, column)).toEqual({ kind: 'relation-target', relKind: 'relation' });
  });

  it('modifier context inside brackets with present set', () => {
    const { line, column } = at(DOC, '[required, gt');
    const ctx = detectContext(DOC, line, column);
    expect(ctx.kind).toBe('modifier');
    if (ctx.kind === 'modifier') {
      expect(ctx.present).toEqual(['required']);
      expect(ctx.lineType).toBe('decimal');
    }
  });

  it('modifier-value context after colon', () => {
    const text = 'entities:\n  P:\n    fields:\n      c: relation(C) [on_delete:';
    const ctx = detectContext(text, 4, text.split('\n')[3]!.length + 1);
    expect(ctx).toEqual({ kind: 'modifier-value', modifier: 'on_delete', lineType: 'relation' });
  });

  it('permissions keys inside permissions block', () => {
    const { line, column } = at(DOC, 'read: [');
    expect(detectContext(DOC, line, column)).toMatchObject({ kind: 'none' });
  });

  it('seed context is none', () => {
    const text = 'entities:\n  P:\n    seed:\n      - id: ';
    expect(detectContext(text, 4, text.split('\n')[3]!.length + 1)).toEqual({ kind: 'none' });
  });
});
