import { describe, it, expect } from 'vitest';
import { buildApiSurface, pluralize } from '@/lib/api-surface';
import type { DomainSchema } from '@/types/domain';

describe('pluralize (port of textutil.Pluralize)', () => {
  it.each([
    ['Product', 'Products'],
    ['Category', 'Categories'],
    ['Status', 'Statuses'],
    ['OrderItem', 'OrderItems'],
    ['Day', 'Days'],
    ['Box', 'Boxes'],
    ['Buzz', 'Buzzes'],
    ['Quiz', 'Quizzes'],
    ['Hero', 'Heroes'],
    ['Dish', 'Dishes'],
  ])('%s -> %s', (input, expected) => {
    expect(pluralize(input)).toBe(expected);
  });
});

function schema(): DomainSchema {
  return {
    project: { name: 'Shop' },
    auth: {
      type: 'jwt',
      roles: ['Admin', 'User'],
      endpoints: { login: true, register: true, me: false, setup: true },
    },
    entities: {
      User: {
        fields: {
          id: 'uuid [primary]',
          email: 'string [required, unique, email]',
          password: 'string [required, hidden]',
        },
      },
      Product: {
        fields: { id: 'uuid [primary]', title: 'string [required]' },
        features: ['optimistic_lock'],
        permissions: {
          read: ['*'],
          create: ['Admin'],
          update: ['@Owner', 'Admin'],
          delete: [],
        },
      },
      Category: {
        fields: { id: 'uuid [primary]', name: 'string' },
      },
    },
  } as DomainSchema;
}

describe('buildApiSurface', () => {
  const surface = buildApiSurface(schema());
  const product = surface.entities.filter((r) => r.entity === 'Product');
  const byOp = (op: string) => product.find((r) => r.operation === op)!;

  it('uses lowercase plural paths matching generated routes', () => {
    expect(byOp('list').path).toBe('api/products');
    expect(byOp('get').path).toBe('api/products/{id}');
    expect(surface.entities.find((r) => r.entity === 'Category')!.path).toBe('api/categories');
  });

  it('orders operations list,get,create,update,patch,delete with success codes', () => {
    expect(product.map((r) => r.operation)).toEqual(['list', 'get', 'create', 'update', 'patch', 'delete']);
    expect(product.map((r) => r.success)).toEqual([200, 200, 201, 200, 200, 204]);
  });

  it('classifies access: public, roles, owner, nobody, bridge default', () => {
    expect(byOp('list')).toMatchObject({ access: 'Public', accessKind: 'public' });
    expect(byOp('create')).toMatchObject({ access: 'Admin', accessKind: 'roles' });
    expect(byOp('update')).toMatchObject({ access: '@Owner, Admin', accessKind: 'owner' });
    expect(byOp('patch').accessKind).toBe('owner'); // patch shares the update plan
    expect(byOp('delete')).toMatchObject({ access: 'Nobody', accessKind: 'none' });
    const category = surface.entities.find((r) => r.entity === 'Category')!;
    expect(category).toMatchObject({ access: 'bridge default', accessKind: 'default' });
  });

  it('badges paginated list and 409 lock conflict on optimistic_lock entities', () => {
    expect(byOp('list').badges).toContain('paginated');
    expect(byOp('update').badges).toContain('409 on lock conflict');
    expect(byOp('patch').badges).toContain('409 on lock conflict');
    expect(byOp('delete').badges).not.toContain('409 on lock conflict');
  });

  it('builds auth rows for the resolved entity, honoring disabled endpoints', () => {
    expect(surface.authEntity).toBe('User'); // auto-detected via email+password
    expect(surface.auth.map((r) => r.operation)).toEqual(['login', 'register', 'setup']);
    expect(surface.auth[0]).toMatchObject({
      method: 'POST',
      path: 'api/user/login', // lowercased, matching the C# route
      success: 200,
      accessKind: 'anonymous',
    });
    expect(surface.auth.find((r) => r.operation === 'setup')!.success).toBe(201);
  });

  it('returns no auth rows when auth is none', () => {
    const s = schema();
    s.auth = { type: 'none' } as DomainSchema['auth'];
    expect(buildApiSurface(s).auth).toEqual([]);
  });
});
