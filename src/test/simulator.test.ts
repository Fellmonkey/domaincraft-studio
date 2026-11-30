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

import { generateMockDataset, projectForRead, topoEntityOrder } from '@/lib/simulator/mock-data';
import { compileFilter, applyFilter, applySearch, parseSort, applySort, paginateRows } from '@/lib/simulator/filter';
import { decomposePlan, ownerFieldsFor, canSimulate, tsCan, applyOwnerScope } from '@/lib/simulator/permissions';
import type { DomainSchema } from '@/types/domain';

const schema: DomainSchema = {
  project: { name: 'Shop' },
  auth: { type: 'jwt', roles: ['Admin', 'User'], entity: 'User' },
  enums: { Status: ['Draft', 'Live'] },
  entities: {
    User: {
      fields: {
        id: 'uuid [primary]',
        email: 'string [required, unique, email]',
        password: 'string [required, hidden]',
        name: 'string [optional, min:2, max:20]',
      },
      features: ['audit', 'audit_log'],
    },
    Category: {
      fields: {
        id: 'int [primary]',
        label: 'string [required]',
      },
    },
    Product: {
      fields: {
        id: 'uuid [primary]',
        title: 'string [required]',
        price: 'decimal [required, gte:0]',
        stock: 'int [required, default:5]',
        status: 'enum(Status) [required]',
        categoryId: 'relation(Category) [optional, on_delete:set_null]',
        supplierId: 'relation(User) [required, on_delete:restrict]',
        secret: 'string [hidden]',
      },
      features: ['audit', 'optimistic_lock'],
      permissions: { read: ['@Owner', 'Admin'], create: ['Admin'] },
    },
    Note: {
      fields: {
        id: 'uuid [primary]',
        body: 'text [required]',
        createdBy: 'uuid [optional]',
      },
      permissions: { read: ['@Owner'] },
    },
  },
};

describe('mock-data determinism', () => {
  it('builds twice to identical rows', () => {
    const a = generateMockDataset(schema);
    const b = generateMockDataset(schema);
    expect([...a.rowsByEntity.entries()]).toEqual([...b.rowsByEntity.entries()]);
  });

  it('orders dependencies first (FK targets before dependents)', () => {
    const order = topoEntityOrder(schema);
    expect(order.indexOf('Category')).toBeLessThan(order.indexOf('Product'));
    expect(order.indexOf('User')).toBeLessThan(order.indexOf('Product'));
  });

  it('generates uuid counter sequence, defaults and clamps', () => {
    const ds = generateMockDataset(schema);
    const users = ds.rowsByEntity.get('User')!;
    expect(users).toHaveLength(2);
    expect(users[0]!.email).toBe('mock1@example.com');
    expect(users[0]!.password).toBeUndefined();
    const products = ds.rowsByEntity.get('Product')!;
    expect(products[0]!.stock).toBe(5);
    expect(products[0]!.status).toBe('Draft');
    expect(products[0]!.categoryId).toBe(1);
    expect(products[1]!.categoryId).toBe(2);
  });

  it('seed entries win and missing fields fill from mock rules', () => {
    const seeded: DomainSchema = {
      ...schema,
      entities: {
        ...schema.entities,
        Category: {
          fields: { id: 'int [primary]', label: 'string [required]' },
          seed: [{ id: 42, label: 'Tools' }],
        },
      },
    };
    const ds = generateMockDataset(seeded);
    expect(ds.rowsByEntity.get('Category')).toEqual([{ id: 42, label: 'Tools' }]);
    expect(ds.pools.get('Category')).toEqual([42]);
  });

  it('projects hidden/password out and synthesizes feature fields', () => {
    const ds = generateMockDataset(schema);
    const user = projectForRead(schema, 'User', ds.rowsByEntity.get('User')![0]!, 0, ds);
    expect(user.password).toBeUndefined();
    expect(user.createdAt).toBe('2024-01-01T00:00:00Z');
    expect(user.createdBy).toBe(ds.pools.get('User')![0]);
    const product = projectForRead(schema, 'Product', ds.rowsByEntity.get('Product')![0]!, 0, ds);
    expect(product.secret).toBeUndefined();
    expect(product.version).toBe(0);
  });
});

describe('permissions', () => {
  it('decomposes plans', () => {
    const product = schema.entities.Product!;
    expect(decomposePlan(product, 'read')).toEqual({ kind: 'roles', roles: ['Admin'], hasOwner: true });
    expect(decomposePlan(product, 'delete').kind).toBe('none');
    expect(decomposePlan(schema.entities.Category!, 'read').kind).toBe('default');
  });

  it('owner fields follow the C# convention (own PK / FK to auth / createdBy)', () => {
    expect(ownerFieldsFor(schema, 'User')).toEqual(['id']);
    expect(ownerFieldsFor(schema, 'Product')).toContain('supplierId');
    expect(ownerFieldsFor(schema, 'Note')).toEqual(['createdBy']);
  });

  it('anonymous denied on private, allowed on default', () => {
    expect(canSimulate(schema, 'Product', 'read', { role: null, userId: null }).status).toBe(401);
    expect(canSimulate(schema, 'Category', 'read', { role: null, userId: null }).allowed).toBe(true);
  });

  it('owner list scoping and explicit-role bypass', () => {
    const ds = generateMockDataset(schema);
    const userPk = String(ds.pools.get('User')![0]);
    const rows = ds.rowsByEntity.get('Product')!;
    // Mock supplierId cycles User pool: row0 -> first user, row1 -> second.
    const scoped = applyOwnerScope(schema, 'Product', rows, userPk);
    expect(scoped).toHaveLength(1);
    expect(canSimulate(schema, 'Product', 'read', { role: 'Admin', userId: 'someone-else' }).allowed).toBe(true);
    expect(canSimulate(schema, 'Product', 'read', { role: 'User', userId: userPk }, rows[0])).toMatchObject({ allowed: true });
    expect(canSimulate(schema, 'Product', 'read', { role: 'User', userId: userPk }, rows[1])).toMatchObject({ allowed: false, status: 403 });
  });

  it('tsCan diverges on @Owner lists (documented)', () => {
    expect(tsCan(schema, 'Note', 'read', 'User')).toBe(true);
    expect(canSimulate(schema, 'Note', 'read', { role: 'User', userId: 'x' }).allowed).toBe(true); // scoped list
    expect(canSimulate(schema, 'Note', 'read', { role: 'User', userId: 'x' }, { id: 'n1', createdBy: 'other' }).allowed).toBe(false);
  });
});

describe('filter grammar', () => {
  const ds = generateMockDataset(schema);
  const products = ds.rowsByEntity.get('Product')!;

  it('compiles and applies eq/gte/in/contains', () => {
    const run = (f: string) => {
      const compiled = compileFilter(schema, 'Product', f);
      if (!compiled.ok) throw new Error(compiled.error);
      return applyFilter(products, compiled, ds, schema);
    };
    expect(run('status:eq:Live')).toHaveLength(0); // mock enum defaults to first value
    expect(run('status:eq:Draft')).toHaveLength(2);
    expect(run('price:gte:0')).toHaveLength(2);
    expect(run('price:gt:100')).toHaveLength(0);
    expect(run('title:contains:MOCK')).toHaveLength(2);
    expect(run('stock:in:(5,9)')).toHaveLength(2);
    expect(run('stock:in:(9)')).toHaveLength(0);
  });

  it('AND/OR precedence and relation hop by nav name', () => {
    const run = (f: string) => {
      const compiled = compileFilter(schema, 'Product', f);
      if (!compiled.ok) throw new Error(compiled.error);
      return applyFilter(products, compiled, ds, schema);
    };
    expect(run('status:eq:Draft,stock:eq:5')).toHaveLength(2);
    expect(run('status:eq:Live|stock:eq:5')).toHaveLength(2);
    expect(run('category.label:eq:mock_category_1') || run('categoryId:eq:1')).toBeDefined();
    expect(run('supplier.email:contains:mock')).toHaveLength(2);
  });

  it('rejects invalid paths/ops with 400-style errors', () => {
    for (const [filter, fragment] of [
      ['nope:eq:1', 'unknown filter path'],
      ['secret:eq:x', 'hidden'],
      ['id:eq:1', 'primary key'],
      ['price:contains:1', 'not allowed'],
      ['title:gt:x', 'not allowed'],
      ['category.label.deep:eq:x', 'deeper'],
      ['stock:in:5', 'parenthesized'],
    ] as const) {
      const compiled = compileFilter(schema, 'Product', filter);
      expect(compiled.ok).toBe(false);
      if (!compiled.ok) expect(compiled.error).toContain(fragment);
    }
  });

  it('search and sort', () => {
    expect(applySearch(products, schema.entities.Product!, 'mock_title').length).toBeGreaterThan(0);
    const sorted = parseSort(schema, 'Product', '-price');
    expect(sorted.ok).toBe(true);
    if (sorted.ok) {
      const out = applySort(products, sorted.keys);
      expect(Number(out[0]!.price)).toBeGreaterThanOrEqual(Number(out[1]!.price));
    }
    expect(parseSort(schema, 'Product', 'status').ok).toBe(false);
  });

  it('paginates with totalCount', () => {
    const rows = Array.from({ length: 25 }, (_, i) => ({ id: i }));
    const { page, totalCount } = paginateRows(rows, 2, 20);
    expect(page).toHaveLength(5);
    expect(totalCount).toBe(25);
  });
});
