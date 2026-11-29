import { describe, it, expect } from 'vitest';
import { diffSchemas, isEmptyDiff } from '@/lib/schema-diff';
import type { DomainSchema } from '@/types/domain';

const schema = (overrides: Partial<DomainSchema> = {}): DomainSchema => ({
  project: { name: 'Shop' },
  entities: {
    Product: {
      fields: {
        id: 'uuid [primary]',
        title: 'string [required]',
      },
      permissions: { read: ['*'], create: ['Admin'] },
    },
  },
  ...overrides,
});

describe('diffSchemas', () => {
  it('empty diff for identical schemas regardless of key order', () => {
    const a = schema();
    const b: DomainSchema = {
      entities: {
        Product: {
          permissions: { create: ['Admin'], read: ['*'] },
          fields: { title: 'string [required]', id: 'uuid [primary]' },
        },
      },
      project: { name: 'Shop' },
    };
    expect(isEmptyDiff(diffSchemas(a, b))).toBe(true);
  });

  it('detects entity add/remove and field changes', () => {
    const before = schema();
    const after = schema({
      entities: {
        Product: {
          fields: {
            id: 'uuid [primary]',
            title: 'text [required, max:255]',
            price: 'decimal [required]',
          },
          permissions: { read: ['*'], create: ['Admin', 'Editor'] },
        },
        Order: { fields: { id: 'uuid [primary]' } },
      },
    });
    const diff = diffSchemas(before, after);
    expect(diff.summary).toMatchObject({ entitiesAdded: 1, entitiesChanged: 1, fieldsAdded: 1, fieldsChanged: 1 });
    const product = diff.entities.find((e) => e.name === 'Product')!;
    expect(product.fields.find((f) => f.name === 'title')?.kind).toBe('changed');
    expect(product.permissions).toEqual([{ op: 'create', addedRoles: ['Editor'], removedRoles: [] }]);
  });

  it('detects entity rename via old_name', () => {
    const before = schema();
    const after = schema({
      entities: {
        Item: { old_name: 'Product', fields: { id: 'uuid [primary]', title: 'string [required]' } },
      },
    });
    const diff = diffSchemas(before, after);
    const renamed = diff.entities.find((e) => e.name === 'Item');
    expect(renamed?.kind).toBe('renamed');
    expect(renamed?.previousName).toBe('Product');
    expect(diff.summary.entitiesAdded).toBe(0);
    expect(diff.summary.entitiesRemoved).toBe(0);
  });

  it('detects field rename via old_name modifier', () => {
    const before = schema();
    const after = schema({
      entities: {
        Product: {
          fields: {
            id: 'uuid [primary]',
            name: 'string [required, old_name:title]',
          },
          permissions: { read: ['*'], create: ['Admin'] },
        },
      },
    });
    const diff = diffSchemas(before, after);
    const field = diff.entities[0]?.fields.find((f) => f.name === 'name');
    expect(field?.kind).toBe('renamed');
    expect(field?.previousName).toBe('title');
  });

  it('reports enum, feature and seed deltas', () => {
    const before = schema({
      enums: { Status: ['Draft', 'Live'] },
      entities: {
        Product: {
          fields: { id: 'uuid [primary]' },
          features: ['audit'],
          seed: [{ id: '1' }],
        },
      },
    });
    const after = schema({
      enums: { Status: ['Draft', 'Archived'] },
      entities: {
        Product: {
          fields: { id: 'uuid [primary]' },
          features: ['soft_delete'],
          seed: [{ id: '1' }, { id: '2' }],
        },
      },
    });
    const diff = diffSchemas(before, after);
    expect(diff.enums).toEqual([
      { name: 'Status', kind: 'changed', addedValues: ['Archived'], removedValues: ['Live'] },
    ]);
    const ent = diff.entities[0]!;
    expect(ent.featuresAdded).toEqual(['soft_delete']);
    expect(ent.featuresRemoved).toEqual(['audit']);
    expect(ent.seedDelta).toEqual({ before: 1, after: 2 });
  });

  it('reports scalar project/auth changes', () => {
    const diff = diffSchemas(
      schema(),
      schema({ project: { name: 'Other' }, database: 'mysql' }),
    );
    expect(diff.project).toEqual([{ path: 'project.name', before: 'Shop', after: 'Other' }]);
    expect(diff.database).toEqual({ path: 'database', before: undefined, after: 'mysql' });
  });
});
