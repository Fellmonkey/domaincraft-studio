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

import { buildDataDictionary, buildMermaidErDiagram } from '@/lib/export-pack';
import type { DomainSchema } from '@/types/domain';

const schema: DomainSchema = {
  project: { name: 'Shop' },
  database: 'postgresql',
  auth: { type: 'jwt', roles: ['Admin'], entity: 'User' },
  enums: { Status: ['Draft', 'Live'] },
  entities: {
    User: {
      fields: {
        id: 'uuid [primary]',
        email: 'string [required, unique, email]',
        password: 'string [required, hidden]',
      },
      features: ['audit_log'],
    },
    Category: {
      fields: {
        id: 'int [primary]',
        label: 'string [required]',
        parentId: 'relation(Category) [optional, on_delete:set_null]',
      },
      permissions: { read: ['*'] },
    },
    Product: {
      fields: {
        id: 'uuid [primary]',
        title: 'string [required, max:200]',
        categoryId: 'relation(Category) [optional, on_delete:set_null]',
        tags: 'relation(Category) [many]',
        status: 'enum(Status) [required, default:Draft]',
        weird: 'string [regex:"a|b"]',
      },
      features: ['audit', 'optimistic_lock'],
      indexes: [{ fields: ['title'], unique: true }],
      seed: [{ id: 'p1', title: 'Hammer' }],
    },
    Profile: {
      fields: {
        id: 'int [primary]',
        userId: 'relation(User) [required, unique, on_delete:cascade]',
      },
    },
  },
};

describe('buildDataDictionary', () => {
  const md = buildDataDictionary(schema);

  it('includes entities, fields, relations, permissions, indexes and endpoints', () => {
    expect(md).toContain('# Shop — data dictionary');
    expect(md).toContain('| title | string | required, max:200 |');
    expect(md).toContain('| categoryId | Category | many-to-one | set_null |');
    expect(md).toContain('| tags | Category | many-to-many |');
    expect(md).toContain('| userId | User | one-to-one | cascade |');
    expect(md).toContain('unique');
    expect(md).toContain('api/products');
    expect(md).toContain('api/user/login');
  });

  it('shows feature-injected fields', () => {
    expect(md).toContain('createdAt');
    expect(md).toContain('created_at | audit');
    expect(md).toContain('version');
  });

  it('never leaks seed contents or passwords', () => {
    expect(md).not.toContain('Hammer');
    expect(md).toContain('Seed rows: 1');
  });

  it('escapes pipes in regex constraints', () => {
    expect(md).toContain('regex:"a\\|b"');
  });
});

describe('buildMermaidErDiagram', () => {
  const mmd = buildMermaidErDiagram(schema);

  it('emits one edge per pair with correct cardinality glyphs', () => {
    expect(mmd).toContain('Category |o--o{ Product : "categoryId"');
    expect(mmd).toContain('User ||--|| Profile : "userId"');
    expect(mmd).toContain('Product }o--o{ Category : "tags"');
  });

  it('marks PK/FK attributes and feature fields', () => {
    expect(mmd).toContain('uuid id PK');
    expect(mmd).toContain('int categoryId FK');
    expect(mmd).toContain('"feature:audit"');
  });

  it('skips edges to unknown targets', () => {
    const broken: DomainSchema = {
      project: { name: 'X' },
      entities: {
        A: { fields: { id: 'int [primary]', ghostId: 'relation(Ghost) [optional]' } },
      },
    };
    const out = buildMermaidErDiagram(broken);
    expect(out).not.toContain('--');
    expect(out).toContain('A {');
  });
});
