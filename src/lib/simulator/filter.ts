// path:op:value filter grammar (spec/query.md) evaluated over mock rows.
// OR via |, AND via ,, parentheses respected so in:(a,b) survives.

import type { DomainSchema, EntityDefinition } from '@/types/domain';
import { parseFieldDefinition } from '@/lib/yaml-parser';
import { SPECMETA } from '@/lib/specmeta';
import { toDatabaseColumnName } from '@/lib/textutil';
import type { ParsedField } from '@/types/domain';
import type { MockDataset, RowData } from './mock-data';

export const FILTER_OPS = ['eq', 'ne', 'gt', 'gte', 'lt', 'lte', 'in', 'contains', 'startsWith', 'endsWith'] as const;
export type FilterOp = (typeof FILTER_OPS)[number];

interface Leaf {
  path: string[];
  op: FilterOp;
  values: string[];
  // resolved leaf info filled by compile
  leafField?: ParsedField;
  leafType: string;
  hopField?: string; // FK field on the source row for one-hop paths
  hopTarget?: string;
  jsonRoot?: boolean;
}

export type CompiledFilter =
  | { ok: true; clauses: Leaf[][] } // OR of ANDs
  | { ok: false; error: string };

function splitTopLevel(s: string, sep: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of s) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === sep && depth === 0) {
      parts.push(cur);
      cur = '';
      continue;
    }
    cur += ch;
  }
  parts.push(cur);
  return parts;
}

function navName(field: ParsedField): string | null {
  if (field.type !== 'relation') return null;
  let base = field.name;
  if (base.endsWith('Id')) base = base.slice(0, -2);
  else if (base.endsWith('ID')) base = base.slice(0, -2);
  return base === '' ? null : base;
}

function allowedOpsFor(leafType: string): FilterOp[] {
  if (SPECMETA.numericFieldTypes.includes(leafType) || leafType === 'date' || leafType === 'datetime') {
    return ['eq', 'ne', 'gt', 'gte', 'lt', 'lte', 'in'];
  }
  if (leafType === 'boolean') return ['eq', 'ne', 'in'];
  if (leafType === 'json') return ['eq', 'ne', 'in', 'contains', 'startsWith', 'endsWith'];
  // string/text/enum/uuid and everything else: text-semantics ops only.
  return ['eq', 'ne', 'in', 'contains', 'startsWith', 'endsWith'];
}

function findField(entity: EntityDefinition, key: string): [string, ParsedField] | null {
  for (const [fname, def] of Object.entries(entity.fields)) {
    if (fname === key) return [fname, parseFieldDefinition(fname, def)];
  }
  for (const [fname, def] of Object.entries(entity.fields)) {
    const parsed = parseFieldDefinition(fname, def);
    if (parsed.type === 'relation' && navName(parsed) === key) return [fname, parsed];
  }
  return null;
}

function isFilterableLeaf(field: ParsedField): string | null {
  if (field.validations.hidden === 'true') return 'hidden fields are never filterable';
  if (field.validations.primary === 'true') return 'primary key is not filterable';
  if (field.name in SPECMETA.featureFieldDefs) return 'feature fields are not filterable';
  if (field.type === 'relation') return 'relation fields are not filterable as leaves';
  if (field.isArray) return 'array fields are not filterable as leaves';
  return null;
}

export function compileFilter(schema: DomainSchema, entityName: string, input: string): CompiledFilter {
  const trimmed = input.trim();
  if (trimmed === '') return { ok: true, clauses: [] };
  const entity = schema.entities[entityName];
  if (!entity) return { ok: false, error: `unknown entity "${entityName}"` };

  const orClauses = splitTopLevel(trimmed, '|');
  const clauses: Leaf[][] = [];
  for (const orPart of orClauses) {
    const andTerms = splitTopLevel(orPart, ',').map((t) => t.trim()).filter((t) => t !== '');
    const leaves: Leaf[] = [];
    for (const term of andTerms) {
      const compile = compileTerm(schema, entity, term);
      if (!compile.ok) return compile;
      leaves.push(compile.leaf);
    }
    if (leaves.length > 0) clauses.push(leaves);
  }
  return { ok: true, clauses };
}

function compileTerm(
  schema: DomainSchema,
  entity: EntityDefinition,
  term: string,
): { ok: true; leaf: Leaf } | { ok: false; error: string } {
  const first = term.indexOf(':');
  const second = first >= 0 ? term.indexOf(':', first + 1) : -1;
  if (first <= 0 || second < 0) {
    return { ok: false, error: `malformed filter term "${term}" (expected path:op:value)` };
  }
  const pathStr = term.slice(0, first).trim();
  const op = term.slice(first + 1, second).trim() as FilterOp;
  const rawValue = term.slice(second + 1).trim();
  if (!(FILTER_OPS as readonly string[]).includes(op)) {
    return { ok: false, error: `unknown filter operator "${op}"` };
  }
  const leaf: Leaf = { path: pathStr.split('.').map((s) => s.trim()), op, values: [], leafType: '' };
  if (op === 'in') {
    if (!rawValue.startsWith('(') || !rawValue.endsWith(')')) {
      return { ok: false, error: `operator "in" requires a parenthesized list like in:(a,b)` };
    }
    leaf.values = rawValue.slice(1, -1).split(',').map((v) => v.trim()).filter((v) => v !== '');
  } else {
    leaf.values = [rawValue];
  }

  const segments = leaf.path;
  if (segments.length < 1 || segments.some((s) => s === '')) {
    return { ok: false, error: `malformed filter path "${pathStr}"` };
  }
  const [firstFound] = [findField(entity, segments[0]!)];
  if (!firstFound) {
    return { ok: false, error: `unknown filter path "${pathStr}"` };
  }
  const [firstName, firstField] = firstFound;

  if (segments.length === 1) {
    if (firstField.type === 'json' || firstField.type === 'jsonb') {
      leaf.leafType = firstField.type;
      leaf.jsonRoot = true;
    } else {
      const bad = isFilterableLeaf(firstField);
      if (bad) return { ok: false, error: `field "${firstName}": ${bad}` };
      leaf.leafType = effectiveLeafType(firstField);
    }
  } else if (segments.length === 2) {
    if (firstField.type === 'json' || firstField.type === 'jsonb') {
      leaf.leafType = firstField.type;
      leaf.jsonRoot = true;
    } else if (firstField.type === 'relation') {
      if (firstField.validations.many === 'true' || firstField.isArray) {
        return { ok: false, error: `relation "${firstName}" is a collection; one-hop filters need a to-one relation` };
      }
      const target = firstField.target ? schema.entities[firstField.target] : undefined;
      if (!target) return { ok: false, error: `relation "${firstName}" target is unknown` };
      const leafFound = findField(target, segments[1]!);
      if (!leafFound) return { ok: false, error: `unknown filter path "${pathStr}"` };
      const [leafName, leafField] = leafFound;
      const bad = isFilterableLeaf(leafField);
      if (bad) return { ok: false, error: `field "${leafName}": ${bad}` };
      leaf.hopField = firstName;
      leaf.hopTarget = firstField.target;
      leaf.leafField = leafField;
      leaf.leafType = effectiveLeafType(leafField);
    } else {
      return { ok: false, error: `path "${pathStr}" goes deeper than one hop` };
    }
  } else {
    // 3+ segments: only JSON roots allow open-ended keys.
    if (firstField.type === 'json' || firstField.type === 'jsonb') {
      leaf.leafType = firstField.type;
      leaf.jsonRoot = true;
    } else {
      return { ok: false, error: `path "${pathStr}" goes deeper than one hop` };
    }
  }

  const allowed = allowedOpsFor(leaf.leafType);
  if (!allowed.includes(op)) {
    return {
      ok: false,
      error: `operator "${op}" is not allowed on ${leaf.leafType} field "${segments.join('.')}"`,
    };
  }
  return { ok: true, leaf };
}

function effectiveLeafType(field: ParsedField): string {
  return field.type;
}

function coerceCompare(leafType: string, raw: string): unknown {
  if (SPECMETA.numericFieldTypes.includes(leafType)) return Number(raw);
  if (leafType === 'boolean') return raw === 'true';
  return raw;
}

function leafEquals(leafType: string, actual: unknown, raw: string): boolean {
  if (leafType === 'enum') {
    return String(actual) === raw || toDatabaseColumnName(String(actual)) === toDatabaseColumnName(raw);
  }
  const expected = coerceCompare(leafType, raw);
  if (typeof expected === 'number') return typeof actual === 'number' && actual === expected;
  return actual === expected;
}

function compareOrdered(leafType: string, actual: unknown, raw: string): number {
  const expected = coerceCompare(leafType, raw);
  if (typeof expected === 'number' && typeof actual === 'number') return actual - expected;
  const a = String(actual ?? '');
  const b = String(expected);
  return a < b ? -1 : a > b ? 1 : 0;
}

function evalLeaf(leaf: Leaf, row: RowData, dataset: MockDataset, schema: DomainSchema): boolean {
  let value: unknown;
  if (leaf.jsonRoot) {
    let cur: unknown = row[leaf.path[0]!];
    for (const seg of leaf.path.slice(1)) {
      if (cur === null || typeof cur !== 'object') return false;
      cur = (cur as Record<string, unknown>)[seg];
    }
    value = cur;
  } else if (leaf.hopField && leaf.hopTarget) {
    const fk = row[leaf.hopField];
    if (fk === null || fk === undefined) return false;
    const targetRows = dataset.rowsByEntity.get(leaf.hopTarget) ?? [];
    const pk = dataset.pkFieldByEntity.get(leaf.hopTarget);
    const target = targetRows.find((r) => String(r[pk ?? ''] ?? '') === String(fk));
    if (!target) return false;
    value = target[leaf.path[1]!];
  } else {
    value = row[leaf.path[0]!];
  }
  if (value === null || value === undefined) return false;

  const [raw] = leaf.values;
  switch (leaf.op) {
    case 'eq':
      return leafEquals(leaf.leafType, value, raw!);
    case 'ne':
      return !leafEquals(leaf.leafType, value, raw!);
    case 'gt':
      return compareOrdered(leaf.leafType, value, raw!) > 0;
    case 'gte':
      return compareOrdered(leaf.leafType, value, raw!) >= 0;
    case 'lt':
      return compareOrdered(leaf.leafType, value, raw!) < 0;
    case 'lte':
      return compareOrdered(leaf.leafType, value, raw!) <= 0;
    case 'in':
      return leaf.values.some((v) => leafEquals(leaf.leafType, value, v));
    case 'contains':
      return String(value).toLowerCase().includes(raw!.toLowerCase());
    case 'startsWith':
      return String(value).toLowerCase().startsWith(raw!.toLowerCase());
    case 'endsWith':
      return String(value).toLowerCase().endsWith(raw!.toLowerCase());
  }
  void schema;
  return false;
}

export function applyFilter(
  rows: RowData[],
  compiled: CompiledFilter,
  dataset: MockDataset,
  schema: DomainSchema,
): RowData[] {
  if (!compiled.ok || compiled.clauses.length === 0) return rows;
  return rows.filter((row) =>
    compiled.clauses.some((clause) => clause.every((leaf) => evalLeaf(leaf, row, dataset, schema))),
  );
}

export function applySearch(rows: RowData[], entity: EntityDefinition, term: string): RowData[] {
  const q = term.trim().toLowerCase();
  if (q === '') return rows;
  const searchable = Object.entries(entity.fields)
    .map(([name, def]) => parseFieldDefinition(name, def))
    .filter(
      (f) =>
        (f.type === 'string' || f.type === 'text' || f.type === 'enum') &&
        f.validations.hidden !== 'true' &&
        f.name.toLowerCase() !== 'password' &&
        !(f.name in SPECMETA.featureFieldDefs),
    )
    .map((f) => f.name);
  return rows.filter((row) => searchable.some((name) => String(row[name] ?? '').toLowerCase().includes(q)));
}

export function parseSort(
  schema: DomainSchema,
  entityName: string,
  input: string,
): { ok: true; keys: Array<{ field: string; desc: boolean }> } | { ok: false; error: string } {
  const entity = schema.entities[entityName];
  if (!entity) return { ok: false, error: `unknown entity "${entityName}"` };
  const keys: Array<{ field: string; desc: boolean }> = [];
  for (const raw of input.split(',').map((s) => s.trim()).filter((s) => s !== '')) {
    const desc = raw.startsWith('-');
    const field = desc ? raw.slice(1) : raw;
    const def = entity.fields[field];
    if (!def) return { ok: false, error: `unknown sort field "${field}"` };
    const parsed = parseFieldDefinition(field, def);
    if (parsed.type === 'enum' || parsed.validations.primary === 'true' || parsed.validations.hidden === 'true') {
      return { ok: false, error: `field "${field}" is not sortable` };
    }
    keys.push({ field, desc });
  }
  return { ok: true, keys };
}

export function applySort(
  rows: RowData[],
  keys: Array<{ field: string; desc: boolean }>,
): RowData[] {
  if (keys.length === 0) return rows;
  return [...rows].sort((a, b) => {
    for (const { field, desc } of keys) {
      const av = a[field];
      const bv = b[field];
      let cmp: number;
      if (typeof av === 'number' && typeof bv === 'number') cmp = av - bv;
      else cmp = String(av ?? '').localeCompare(String(bv ?? ''));
      if (cmp !== 0) return desc ? -cmp : cmp;
    }
    return 0;
  });
}

export function paginateRows<T>(rows: T[], page: number, pageSize: number): { page: T[]; totalCount: number } {
  const safePage = Math.max(1, page);
  const safeSize = Math.max(1, pageSize);
  const start = (safePage - 1) * safeSize;
  return { page: rows.slice(start, start + safeSize), totalCount: rows.length };
}
