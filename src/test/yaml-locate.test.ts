import { describe, it, expect } from 'vitest';
import { buildMarkers, findLineForPath, parseErrorPath } from '@/lib/yaml-locate';

const YAML = [
  'project:',
  '  name: Shop',
  'entities:',
  '  Product:',
  '    fields:',
  '      id: uuid [primary]',
  '      # title: commented-out fake',
  '      title: string [required]',
  '    permissions:',
  '      read: ["*"]',
  '  Category:',
  '    fields:',
  '      title: string', // same field name as Product.title — block scoping must win
  '',
].join('\n');

describe('findLineForPath', () => {
  it('finds an entity line', () => {
    expect(findLineForPath(YAML, 'Product')).toBe(4);
    expect(findLineForPath(YAML, 'Category')).toBe(11);
  });

  it('finds a field line inside its entity block', () => {
    expect(findLineForPath(YAML, 'Product', 'title')).toBe(8);
    expect(findLineForPath(YAML, 'Product', 'id')).toBe(6);
  });

  it('does not match a same-named key outside entities:', () => {
    expect(findLineForPath(YAML, 'Shop')).toBeNull();
    expect(findLineForPath(YAML, 'Missing')).toBeNull();
  });

  it('ignores commented-out lines', () => {
    // The comment on line 7 must not win over the real key on line 8.
    expect(findLineForPath(YAML, 'Product', 'title')).toBe(8);
  });

  it('returns null without an entity (schema-level errors)', () => {
    expect(findLineForPath(YAML)).toBeNull();
    expect(findLineForPath(YAML, undefined, 'title')).toBeNull();
  });

  it('returns null for a missing field', () => {
    expect(findLineForPath(YAML, 'Product', 'nope')).toBeNull();
  });
});

describe('parseErrorPath', () => {
  it('parses entity+field, entity-only and <schema> paths', () => {
    expect(parseErrorPath('entities.Product.fields.title')).toEqual({ entity: 'Product', field: 'title' });
    expect(parseErrorPath('entities.Product')).toEqual({ entity: 'Product' });
    expect(parseErrorPath('<schema>')).toEqual({});
  });
});

describe('buildMarkers', () => {
  it('maps errors to lines, drops unlocatable entity errors, pins schema errors to line 1', () => {
    const markers = buildMarkers(
      [
        { path: 'entities.Product.fields.title', message: 'bad title', warning: false },
        { path: 'entities.Ghost', message: 'gone', warning: true },
        { path: '<schema>', message: 'parse fail', warning: false },
      ],
      YAML,
    );
    expect(markers).toEqual([
      { line: 8, message: 'bad title', warning: false },
      { line: 1, message: 'parse fail', warning: false },
    ]);
  });
});

describe('same-named field before the real entity', () => {
  const YAML2 = [
    'entities:',
    '  Product:',
    '    fields:',
    '      Category: relation(Category)',
    '  Category:',
    '    fields:',
    '      name: string',
    '',
  ].join('\n');

  it('entity lookup finds the definition, not the same-named field', () => {
    expect(findLineForPath(YAML2, 'Category')).toBe(5);
    expect(findLineForPath(YAML2, 'Category', 'name')).toBe(7);
    expect(findLineForPath(YAML2, 'Product', 'Category')).toBe(4);
  });
});
