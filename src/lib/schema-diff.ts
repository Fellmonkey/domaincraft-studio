// Structured diff between two DomainSchema objects, shared by the agent
// import preview and the snapshots compare view. Deterministic: every
// iteration is over sorted keys. Rename detection uses old_name hints
// (entity-level) and the old_name field modifier (field-level) — no fuzzy
// matching, mislabels are worse than add+remove noise.

import type { DomainSchema, EntityDefinition } from '@/types/domain';
import { parseFieldDefinition } from '@/lib/yaml-parser';
import { SPECMETA } from '@/lib/specmeta';

export interface ScalarChange {
  path: string;
  before?: string;
  after?: string;
}

export type FieldDiffKind = 'added' | 'removed' | 'changed' | 'renamed';

export interface FieldDiff {
  name: string;
  kind: FieldDiffKind;
  previousName?: string;
  before?: string;
  after?: string;
}

export interface PermissionDiff {
  op: string;
  addedRoles: string[];
  removedRoles: string[];
}

export interface EntityDiff {
  name: string;
  kind: 'added' | 'removed' | 'changed' | 'renamed';
  previousName?: string;
  fields: FieldDiff[];
  featuresAdded: string[];
  featuresRemoved: string[];
  permissions: PermissionDiff[];
  indexesAdded: string[];
  indexesRemoved: string[];
  seedDelta?: { before: number; after: number };
}

export interface EnumDiff {
  name: string;
  kind: 'added' | 'removed' | 'changed';
  addedValues: string[];
  removedValues: string[];
}

export interface SchemaDiffSummary {
  entitiesAdded: number;
  entitiesRemoved: number;
  entitiesChanged: number;
  fieldsAdded: number;
  fieldsRemoved: number;
  fieldsChanged: number;
}

export interface SchemaDiff {
  project: ScalarChange[];
  auth: ScalarChange[];
  database?: ScalarChange;
  apiStyle?: ScalarChange;
  enums: EnumDiff[];
  entities: EntityDiff[];
  summary: SchemaDiffSummary;
}

export function canonicalValue(value: unknown): string {
  if (value === undefined) return 'null';
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  const keys = Object.keys(value as Record<string, unknown>).sort();
  return (
    '{' +
    keys.map((k) => JSON.stringify(k) + ':' + canonical((value as Record<string, unknown>)[k])).join(',') +
    '}'
  );
}

export const canonical = canonicalValue;

function setDiff(before: readonly string[] | undefined, after: readonly string[] | undefined): { added: string[]; removed: string[] } {
  const b = new Set(before ?? []);
  const a = new Set(after ?? []);
  return {
    added: [...a].filter((x) => !b.has(x)).sort(),
    removed: [...b].filter((x) => !a.has(x)).sort(),
  };
}

function walkScalars(
  before: unknown,
  after: unknown,
  path: string,
  out: ScalarChange[],
  depth: number,
): void {
  if (depth > 3) return;
  const bObj = isRecord(before) ? before : {};
  const aObj = isRecord(after) ? after : {};
  if (!isRecord(before) && !isRecord(after)) {
    const equal =
      Array.isArray(before) && Array.isArray(after)
        ? canonicalValue(before) === canonicalValue(after)
        : Object.is(before, after);
    if (!equal) {
      out.push({ path, before: scalarText(before), after: scalarText(after) });
    }
    return;
  }
  const keys = [...new Set([...Object.keys(bObj), ...Object.keys(aObj)])].sort();
  for (const key of keys) {
    const bv = bObj[key];
    const av = aObj[key];
    if (isRecord(bv) || isRecord(av)) {
      walkScalars(bv, av, `${path}.${key}`, out, depth + 1);
    } else if (
      Array.isArray(bv) && Array.isArray(av)
        ? canonicalValue(bv) !== canonicalValue(av)
        : !Object.is(bv, av)
    ) {
      out.push({ path: `${path}.${key}`, before: scalarText(bv), after: scalarText(av) });
    }
  }
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function scalarText(v: unknown): string | undefined {
  if (v === undefined) return undefined;
  return typeof v === 'string' ? v : JSON.stringify(v);
}

function normalizeDef(def: string): string {
  return def.trim().split(/\s+/).join(' ');
}

function diffFields(before: EntityDefinition, after: EntityDefinition, summary: SchemaDiffSummary): FieldDiff[] {
  const diffs: FieldDiff[] = [];
  const afterNames = Object.keys(after.fields);

  // Rename candidates: new field whose definition carries old_name:<prev>
  // where <prev> exists only on the before side.
  const renameMap = new Map<string, string>(); // newName -> oldName
  for (const name of afterNames) {
    if (name in before.fields) continue;
    const parsed = parseFieldDefinition(name, after.fields[name]!);
    const prev = parsed.validations.old_name;
    if (prev && prev in before.fields && !(prev in after.fields) && !renameMap.has(prev)) {
      renameMap.set(prev, name);
    }
  }
  const renamedFrom = new Set(renameMap.keys());
  const renamedTo = new Set(renameMap.values());

  for (const name of Object.keys(before.fields).sort()) {
    if (renamedFrom.has(name)) {
      const newName = renameMap.get(name)!;
      const b = normalizeDef(before.fields[name]!);
      const a = normalizeDef(after.fields[newName]!);
      diffs.push({
        name: newName,
        kind: 'renamed',
        previousName: name,
        before: b,
        after: a,
      });
      summary.fieldsChanged++;
      continue;
    }
    if (!(name in after.fields)) {
      diffs.push({ name, kind: 'removed', before: normalizeDef(before.fields[name]!) });
      summary.fieldsRemoved++;
      continue;
    }
    const b = normalizeDef(before.fields[name]!);
    const a = normalizeDef(after.fields[name]!);
    if (b !== a) {
      diffs.push({ name, kind: 'changed', before: b, after: a });
      summary.fieldsChanged++;
    }
  }
  for (const name of [...afterNames].sort()) {
    if (!(name in before.fields) && !renamedTo.has(name)) {
      diffs.push({ name, kind: 'added', after: normalizeDef(after.fields[name]!) });
      summary.fieldsAdded++;
    }
  }
  return diffs;
}

function indexKey(idx: unknown): string {
  return canonical(idx);
}

function diffEntityPair(
  name: string,
  before: EntityDefinition,
  after: EntityDefinition,
  kind: 'changed' | 'renamed',
  previousName: string | undefined,
  summary: SchemaDiffSummary,
): EntityDiff | null {
  const fields = diffFields(before, after, summary);
  const feat = setDiff(before.features, after.features);
  const permissions: PermissionDiff[] = [];
  for (const op of SPECMETA.permissionKeys) {
    const key = op as keyof NonNullable<EntityDefinition['permissions']>;
    const bRoles = before.permissions?.[key] ?? [];
    const aRoles = after.permissions?.[key] ?? [];
    const d = setDiff(bRoles, aRoles);
    if (d.added.length > 0 || d.removed.length > 0) {
      permissions.push({ op, addedRoles: d.added, removedRoles: d.removed });
    }
  }
  const bIdx = new Map((before.indexes ?? []).map((ix) => [indexKey(ix), ix]));
  const aIdx = new Map((after.indexes ?? []).map((ix) => [indexKey(ix), ix]));
  const indexesAdded = [...aIdx.keys()].filter((k) => !bIdx.has(k)).sort();
  const indexesRemoved = [...bIdx.keys()].filter((k) => !aIdx.has(k)).sort();
  const seedBefore = before.seed?.length ?? 0;
  const seedAfter = after.seed?.length ?? 0;

  const changed =
    kind === 'renamed' ||
    fields.length > 0 ||
    feat.added.length > 0 ||
    feat.removed.length > 0 ||
    permissions.length > 0 ||
    indexesAdded.length > 0 ||
    indexesRemoved.length > 0 ||
    seedBefore !== seedAfter;

  if (!changed) return null;
  if (kind === 'changed') summary.entitiesChanged++;
  return {
    name,
    kind,
    previousName,
    fields,
    featuresAdded: feat.added,
    featuresRemoved: feat.removed,
    permissions,
    indexesAdded,
    indexesRemoved,
    ...(seedBefore !== seedAfter ? { seedDelta: { before: seedBefore, after: seedAfter } } : {}),
  };
}

export function diffSchemas(before: DomainSchema, after: DomainSchema): SchemaDiff {
  const summary: SchemaDiffSummary = {
    entitiesAdded: 0,
    entitiesRemoved: 0,
    entitiesChanged: 0,
    fieldsAdded: 0,
    fieldsRemoved: 0,
    fieldsChanged: 0,
  };

  const project: ScalarChange[] = [];
  walkScalars(before.project, after.project, 'project', project, 0);
  const auth: ScalarChange[] = [];
  walkScalars(before.auth, after.auth, 'auth', auth, 0);

  const enums: EnumDiff[] = [];
  const enumNames = [...new Set([...Object.keys(before.enums ?? {}), ...Object.keys(after.enums ?? {})])].sort();
  for (const name of enumNames) {
    const b = before.enums?.[name];
    const a = after.enums?.[name];
    if (b && !a) enums.push({ name, kind: 'removed', addedValues: [], removedValues: [...b].sort() });
    else if (!b && a) enums.push({ name, kind: 'added', addedValues: [...a].sort(), removedValues: [] });
    else if (b && a) {
      const d = setDiff(b, a);
      if (d.added.length > 0 || d.removed.length > 0) {
        enums.push({ name, kind: 'changed', addedValues: d.added, removedValues: d.removed });
      }
    }
  }

  const entities: EntityDiff[] = [];
  const beforeNames = Object.keys(before.entities);
  const afterNames = Object.keys(after.entities);
  const pairs = new Map<string, string>(); // beforeName -> afterName
  const usedAfter = new Set<string>();

  for (const name of beforeNames) {
    if (name in after.entities) {
      pairs.set(name, name);
      usedAfter.add(name);
    }
  }
  // Rename matching via old_name hint, in sorted order for determinism.
  for (const afterName of [...afterNames].sort()) {
    if (usedAfter.has(afterName)) continue;
    const hint = after.entities[afterName]!.old_name;
    if (hint && hint in before.entities && !pairs.has(hint)) {
      pairs.set(hint, afterName);
      usedAfter.add(afterName);
    }
  }

  for (const beforeName of [...beforeNames].sort()) {
    const afterName = pairs.get(beforeName);
    if (!afterName) {
      entities.push({
        name: beforeName,
        kind: 'removed',
        fields: [],
        featuresAdded: [],
        featuresRemoved: [],
        permissions: [],
        indexesAdded: [],
        indexesRemoved: [],
      });
      summary.entitiesRemoved++;
      continue;
    }
    const kind = afterName === beforeName ? 'changed' : 'renamed';
    const diff = diffEntityPair(
      afterName,
      before.entities[beforeName]!,
      after.entities[afterName]!,
      kind,
      kind === 'renamed' ? beforeName : undefined,
      summary,
    );
    if (diff) entities.push(diff);
  }
  for (const afterName of [...afterNames].sort()) {
    if (!usedAfter.has(afterName)) {
      entities.push({
        name: afterName,
        kind: 'added',
        fields: [],
        featuresAdded: [],
        featuresRemoved: [],
        permissions: [],
        indexesAdded: [],
        indexesRemoved: [],
      });
      summary.entitiesAdded++;
    }
  }
  entities.sort((x, y) => (x.name < y.name ? -1 : x.name > y.name ? 1 : 0));

  return {
    project,
    auth,
    ...(before.database !== after.database
      ? { database: { path: 'database', before: before.database, after: after.database } }
      : {}),
    ...(before.api_style !== after.api_style
      ? { apiStyle: { path: 'api_style', before: before.api_style, after: after.api_style } }
      : {}),
    enums,
    entities,
    summary,
  };
}

export function isEmptyDiff(diff: SchemaDiff): boolean {
  return (
    diff.project.length === 0 &&
    diff.auth.length === 0 &&
    !diff.database &&
    !diff.apiStyle &&
    diff.enums.length === 0 &&
    diff.entities.length === 0
  );
}
