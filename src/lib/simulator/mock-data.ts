// Deterministic mock rows mirroring the core seed generator's simplified
// rules (internal/seed): topo order by FK deps, 2 rows per entity, seed
// entries win with missing fields filled, sensitive/feature fields never
// mocked, PK pool cycling for relations. Pure function of the schema —
// same input always yields the same rows (seeded uuid counter, no clocks).

import type { DomainSchema, EntityDefinition } from '@/types/domain';
import { parseFieldDefinition } from '@/lib/yaml-parser';
import { SPECMETA } from '@/lib/specmeta';
import { coerceSeedValue, formatSeedValue } from '@/lib/seed-values';
import type { ParsedField } from '@/types/domain';

export type RowData = Record<string, unknown>;

export interface MockDataset {
  rowsByEntity: Map<string, RowData[]>;
  pkFieldByEntity: Map<string, string>;
  pools: Map<string, unknown[]>;
}

function parsedFields(entity: EntityDefinition): ParsedField[] {
  return Object.entries(entity.fields).map(([name, def]) => parseFieldDefinition(name, def));
}

function pkFieldOf(fields: ParsedField[]): string | undefined {
  return fields.find((f) => f.validations.primary === 'true')?.name;
}

function isSkippedField(f: ParsedField): boolean {
  if (f.name.toLowerCase() === 'password') return true;
  if (f.name in SPECMETA.featureFieldDefs) return true;
  return false;
}

export function topoEntityOrder(schema: DomainSchema): string[] {
  const names = Object.keys(schema.entities);
  const deps = new Map<string, Set<string>>();
  for (const name of names) {
    const ent = schema.entities[name]!;
    const set = new Set<string>();
    for (const f of parsedFields(ent)) {
      if (f.type === 'relation' && f.target && f.target in schema.entities && f.validations.many !== 'true') {
        set.add(f.target);
      }
    }
    deps.set(name, set);
  }
  const done = new Set<string>();
  const order: string[] = [];
  const ready = names.filter((n) => [...deps.get(n)!].every((d) => d === n)).sort();
  const queue = [...ready];
  while (queue.length > 0) {
    const n = queue.shift()!;
    if (done.has(n)) continue;
    done.add(n);
    order.push(n);
    for (const other of [...names].sort()) {
      if (done.has(other)) continue;
      if ([...deps.get(other)!].every((d) => done.has(d) || d === other)) queue.push(other);
    }
  }
  for (const n of [...names].sort()) {
    if (!done.has(n)) order.push(n);
  }
  return order;
}

interface GenContext {
  schema: DomainSchema;
  pools: Map<string, unknown[]>;
  uuidCounter: { value: number };
}

function clampNumeric(v: number, validations: Record<string, string>): number {
  const bound = (k: string): number | undefined => {
    const raw = validations[k];
    if (raw === undefined) return undefined;
    const n = Number(raw);
    return Number.isFinite(n) ? n : undefined;
  };
  const gte = bound('gte');
  const gt = bound('gt');
  const lte = bound('lte');
  const lt = bound('lt');
  if (gte !== undefined && v < gte) v = gte;
  if (gt !== undefined && v <= gt) v = gt + 1;
  if (lte !== undefined && v > lte) v = lte;
  if (lt !== undefined && v >= lt) v = lt - 1;
  return v;
}

function defaultLiteral(field: ParsedField): { present: boolean; value?: unknown } {
  const raw = field.validations.default;
  if (raw === undefined) return { present: false };
  if (raw.endsWith('()')) {
    // Func defaults (now(), uuid()) are handled by mock rules below.
    return { present: false };
  }
  const unquoted = raw.startsWith('"') && raw.endsWith('"') ? raw.slice(1, -1) : raw;
  if (field.type === 'int' || field.type === 'bigint' || field.type === 'float' || field.type === 'decimal') {
    const n = Number(unquoted);
    return { present: true, value: Number.isFinite(n) ? n : unquoted };
  }
  if (field.type === 'boolean') return { present: true, value: unquoted === 'true' };
  return { present: true, value: unquoted };
}

function mockScalar(
  type: string,
  target: string | undefined,
  field: ParsedField,
  record: number,
  ctx: GenContext,
): unknown {
  const v = field.validations;
  switch (type) {
    case 'uuid':
      ctx.uuidCounter.value++;
      return `00000000-0000-0000-0000-${String(ctx.uuidCounter.value).padStart(12, '0')}`;
    case 'string':
    case 'text': {
      let s: string;
      if (v.email === 'true') s = `mock${record + 1}@example.com`;
      else if (v.url === 'true') s = `https://example.com/resource${record + 1}`;
      else s = `mock_${field.name.toLowerCase()}_${record + 1}`;
      const min = v.min !== undefined ? Number(v.min) : undefined;
      const max = v.max !== undefined ? Number(v.max) : undefined;
      if (min !== undefined && Number.isFinite(min)) {
        while (s.length < min) s += 'x';
      }
      if (max !== undefined && Number.isFinite(max) && s.length > max) s = s.slice(0, max);
      return s;
    }
    case 'int':
    case 'bigint':
      return clampNumeric(record + 1, v);
    case 'float':
    case 'decimal':
      return clampNumeric(record + 1.5, v);
    case 'boolean':
      return true;
    case 'date':
      return '2024-01-01';
    case 'datetime':
      return '2024-01-01T00:00:00Z';
    case 'enum': {
      const values = target ? ctx.schema.enums?.[target] : undefined;
      return values && values.length > 0 ? values[0] : '';
    }
    case 'json':
    case 'jsonb':
      return {};
    default:
      return '';
  }
}

function mockFieldValue(
  field: ParsedField,
  record: number,
  ctx: GenContext,
): unknown {
  if (field.type === 'relation' && field.target) {
    if (field.isArray || field.validations.many === 'true') return [];
    const pool = ctx.pools.get(field.target) ?? [];
    if (pool.length === 0) return null;
    return pool[record % pool.length];
  }
  const def = defaultLiteral(field);
  if (def.present) return def.value;
  if (field.isArray) {
    return [mockScalar(field.type, field.target, field, record, ctx)];
  }
  return mockScalar(field.type, field.target, field, record, ctx);
}

export function generateMockDataset(schema: DomainSchema): MockDataset {
  const ctx: GenContext = {
    schema,
    pools: new Map(),
    uuidCounter: { value: 0 },
  };
  const rowsByEntity = new Map<string, RowData[]>();
  const pkFieldByEntity = new Map<string, string>();
  void schema;

  for (const entityName of topoEntityOrder(schema)) {
    const entity = schema.entities[entityName]!;
    const fields = parsedFields(entity);
    const pkField = pkFieldOf(fields);
    if (pkField) pkFieldByEntity.set(entityName, pkField);

    const buildRow = (record: number, seedEntry?: RowData): RowData => {
      const row: RowData = seedEntry ? { ...seedEntry } : {};
      for (const f of fields) {
        if (isSkippedField(f)) {
          delete row[f.name];
          continue;
        }
        if (f.name in row) {
          if (seedEntry) {
            row[f.name] = coerceSeedValue(formatSeedValue(row[f.name]), f, schema.enums?.[f.target ?? '']);
          }
          continue;
        }
        row[f.name] = mockFieldValue(f, record, ctx);
      }
      return row;
    };

    const seeds = entity.seed && entity.seed.length > 0 ? entity.seed : null;
    const rows: RowData[] = [];
    const pool: unknown[] = [];
    const count = seeds ? seeds.length : 2;
    for (let i = 0; i < count; i++) {
      const row = buildRow(i, seeds ? structuredClone(seeds[i]!) : undefined);
      rows.push(row);
      if (pkField && row[pkField] !== undefined) pool.push(row[pkField]);
    }
    rowsByEntity.set(entityName, rows);
    ctx.pools.set(entityName, pool);
  }

  return { rowsByEntity, pkFieldByEntity, pools: ctx.pools };
}

// Read projection: drop hidden/password, synthesize feature defaults
// (labelled in the UI as simulated). Used only for display, never stored.
export function projectForRead(
  schema: DomainSchema,
  entityName: string,
  row: RowData,
  recordIndex: number,
  dataset: MockDataset,
): RowData {
  const entity = schema.entities[entityName]!;
  const out: RowData = {};
  for (const f of parsedFields(entity)) {
    if (f.name.toLowerCase() === 'password') continue;
    if (f.validations.hidden === 'true') continue;
    if (f.name in row) out[f.name] = row[f.name];
  }
  const features = new Set(entity.features ?? []);
  const authEntity = authEntityOf(schema);
  const authPool = authEntity ? (dataset.pools.get(authEntity) ?? []) : [];
  const synthUser = authPool.length > 0 ? authPool[recordIndex % authPool.length] : null;
  if (features.has('audit')) {
    out.createdAt ??= '2024-01-01T00:00:00Z';
    out.updatedAt ??= '2024-01-01T00:00:00Z';
  }
  if (features.has('audit_log')) {
    out.createdBy ??= synthUser;
    out.updatedBy ??= synthUser;
  }
  if (features.has('soft_delete')) out.deletedAt ??= null;
  if (features.has('optimistic_lock')) out.version ??= 0;
  return out;
}

function authEntityOf(schema: DomainSchema): string | null {
  if (schema.auth?.entity) return schema.auth.entity;
  for (const [name, ent] of Object.entries(schema.entities)) {
    const keys = Object.keys(ent.fields).map((k) => k.toLowerCase());
    if (keys.includes('email') && keys.includes('password')) return name;
  }
  return null;
}
