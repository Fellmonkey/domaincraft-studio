// Client-side projection of the generated API surface, derived from the
// parsed schema with the same rules the core IR applies
// (internal/ir/endpoints.go + pkg/textutil.Pluralize). No WASM round-trip:
// everything needed is already in DomainSchema.

import type { DomainSchema, EntityDefinition } from '@/types/domain';

export type AccessKind = 'public' | 'roles' | 'owner' | 'none' | 'default' | 'anonymous' | 'authenticated';

export interface ApiRow {
  entity: string;
  method: string;
  path: string;
  operation: string;
  success: number;
  access: string;
  accessKind: AccessKind;
  badges: string[];
}

export interface ApiSurface {
  entities: ApiRow[];
  auth: ApiRow[];
  authEntity: string | null;
}

// Port of textutil.Pluralize (DomainCraft/pkg/textutil/textutil.go).
export function pluralize(name: string): string {
  const lower = name.toLowerCase();
  const isVowel = (ch: string): boolean => 'aeiou'.includes(ch);
  if (lower.endsWith('y') && name.length > 1 && !isVowel(lower[lower.length - 2]!)) {
    return name.slice(0, -1) + 'ies';
  }
  if (lower.endsWith('zz')) return name + 'es';
  if (
    lower.endsWith('s') || lower.endsWith('sh') || lower.endsWith('ch') ||
    lower.endsWith('x') || lower.endsWith('z')
  ) {
    if (lower.endsWith('z') && !lower.endsWith('zz')) return name + 'zes';
    return name + 'es';
  }
  if (lower.endsWith('o') && name.length > 1 && !isVowel(lower[lower.length - 2]!)) {
    return name + 'es';
  }
  return name + 's';
}

type Operation = 'read' | 'create' | 'update' | 'delete';

function accessFor(entity: EntityDefinition, op: Operation): { access: string; accessKind: AccessKind } {
  if (!entity.permissions) return { access: 'bridge default', accessKind: 'default' };
  const roles = entity.permissions[op] ?? [];
  if (roles.length === 0) return { access: 'Nobody', accessKind: 'none' };
  if (roles.includes('*')) return { access: 'Public', accessKind: 'public' };
  const hasOwner = roles.some((r) => r.startsWith('@'));
  return { access: roles.join(', '), accessKind: hasOwner ? 'owner' : 'roles' };
}

const ENTITY_DECLS: Array<{
  method: string;
  operation: string;
  suffix: string;
  op: Operation;
  success: number;
}> = [
  { method: 'GET', operation: 'list', suffix: '', op: 'read', success: 200 },
  { method: 'GET', operation: 'get', suffix: '/{id}', op: 'read', success: 200 },
  { method: 'POST', operation: 'create', suffix: '', op: 'create', success: 201 },
  { method: 'PUT', operation: 'update', suffix: '/{id}', op: 'update', success: 200 },
  { method: 'PATCH', operation: 'patch', suffix: '/{id}', op: 'update', success: 200 },
  { method: 'DELETE', operation: 'delete', suffix: '/{id}', op: 'delete', success: 204 },
];

export function resolveAuthEntity(schema: DomainSchema): string | null {
  if (schema.auth?.entity) return schema.auth.entity;
  for (const [name, entity] of Object.entries(schema.entities)) {
    const keys = Object.keys(entity.fields).map((k) => k.toLowerCase());
    if (keys.includes('email') && keys.includes('password')) return name;
  }
  return null;
}

export function buildApiSurface(schema: DomainSchema): ApiSurface {
  const rows: ApiRow[] = [];
  for (const [name, entity] of Object.entries(schema.entities)) {
    const base = 'api/' + pluralize(name).toLowerCase();
    const optimistic = entity.features?.includes('optimistic_lock') ?? false;
    for (const d of ENTITY_DECLS) {
      const badges: string[] = [];
      if (d.operation === 'list') badges.push('paginated');
      if (optimistic && (d.operation === 'update' || d.operation === 'patch')) badges.push('409 on lock conflict');
      rows.push({
        entity: name,
        method: d.method,
        path: base + d.suffix,
        operation: d.operation,
        success: d.success,
        ...accessFor(entity, d.op),
        badges,
      });
    }
  }
  return { entities: rows, auth: buildAuthRows(schema), authEntity: resolveAuthEntity(schema) };
}

function buildAuthRows(schema: DomainSchema): ApiRow[] {
  const auth = schema.auth;
  if (!auth || !auth.type || auth.type === 'none') return [];
  const entity = resolveAuthEntity(schema);
  if (!entity) return [];
  // C# bridge route lowercases the auth entity (IR keeps it verbatim).
  const base = 'api/' + entity.toLowerCase();
  const enabled = (v: boolean | undefined): boolean => v !== false;
  const decls: Array<{ on: boolean; method: string; operation: string; success: number; accessKind: AccessKind; access: string }> = [
    { on: enabled(auth.endpoints?.login), method: 'POST', operation: 'login', success: 200, accessKind: 'anonymous', access: 'Anonymous' },
    { on: enabled(auth.endpoints?.register), method: 'POST', operation: 'register', success: 201, accessKind: 'anonymous', access: 'Anonymous' },
    { on: enabled(auth.endpoints?.me), method: 'GET', operation: 'me', success: 200, accessKind: 'authenticated', access: 'Authenticated' },
    { on: enabled(auth.endpoints?.setup), method: 'POST', operation: 'setup', success: 201, accessKind: 'anonymous', access: 'Anonymous' },
  ];
  return decls
    .filter((d) => d.on)
    .map((d) => ({
      entity,
      method: d.method,
      path: `${base}/${d.operation}`,
      operation: d.operation,
      success: d.success,
      access: d.access,
      accessKind: d.accessKind,
      badges: [],
    }));
}
