// Permission simulation mirroring the generated bridges' semantics:
// - no permissions block -> bridge default (allow-all: C# AllowAnonymous,
//   TS can() true), labelled as such
// - '*' -> public
// - explicit roles -> role must match (owner scoping bypassed for list)
// - '@…' tokens -> owner scoping (any @-prefixed token, per core
//   IsOwnershipToken): list is filtered to owned rows; single-row access
//   requires ownership unless an explicit role also matches
// Owner fields follow the C# OwnerResolver convention: the auth entity's
// own PK, every non-many FK relation targeting the auth entity, and a
// `createdBy` field. No owner fields -> owned set is always empty.

import type { DomainSchema, EntityDefinition } from '@/types/domain';
import { parseFieldDefinition } from '@/lib/yaml-parser';
import { SPECMETA } from '@/lib/specmeta';
import { resolveAuthEntity } from '@/lib/api-surface';
import type { RowData } from './mock-data';

export type PermissionOp = 'read' | 'create' | 'update' | 'delete';

export interface PermissionPlan {
  kind: 'default' | 'public' | 'roles' | 'owner' | 'none';
  roles: string[];
  hasOwner: boolean;
}

export function decomposePlan(entity: EntityDefinition, op: PermissionOp): PermissionPlan {
  if (!entity.permissions) return { kind: 'default', roles: [], hasOwner: false };
  const list = entity.permissions[op] ?? [];
  if (list.includes('*')) return { kind: 'public', roles: [], hasOwner: false };
  const hasOwner = list.some((r) => r.startsWith('@'));
  const roles = list.filter((r) => r !== '*' && !r.startsWith('@'));
  if (roles.length > 0) return { kind: 'roles', roles, hasOwner };
  if (hasOwner) return { kind: 'owner', roles: [], hasOwner: true };
  return { kind: 'none', roles: [], hasOwner: false };
}

export function ownerFieldsFor(schema: DomainSchema, entityName: string): string[] {
  const authEntity = resolveAuthEntity(schema);
  if (!authEntity) return [];
  const entity = schema.entities[entityName];
  if (!entity) return [];
  const out: string[] = [];
  for (const [fname, def] of Object.entries(entity.fields)) {
    const parsed = parseFieldDefinition(fname, def);
    if (entityName === authEntity && parsed.validations.primary === 'true') {
      out.push(fname);
      continue;
    }
    if (
      parsed.type === 'relation' &&
      parsed.target === authEntity &&
      parsed.validations.many !== 'true' &&
      !(fname in SPECMETA.featureFieldDefs)
    ) {
      out.push(fname);
      continue;
    }
    if (parsed.type !== 'relation' && fname.toLowerCase() === 'createdby') {
      out.push(fname);
    }
  }
  return out;
}

export function isOwnerRow(schema: DomainSchema, entityName: string, row: RowData, userId: string | null): boolean {
  if (userId === null) return false;
  return ownerFieldsFor(schema, entityName).some((f) => String(row[f] ?? '') === String(userId));
}

export interface SimulateRequest {
  role: string | null;
  userId: string | null;
}

export interface SimulateVerdict {
  allowed: boolean;
  status: 200 | 401 | 403;
  scoped: boolean;
  reason: string;
}

export function canSimulate(
  schema: DomainSchema,
  entityName: string,
  op: PermissionOp,
  req: SimulateRequest,
  row?: RowData,
): SimulateVerdict {
  const entity = schema.entities[entityName];
  if (!entity) return { allowed: false, status: 403, scoped: false, reason: 'Unknown entity' };
  const plan = decomposePlan(entity, op);

  if (plan.kind === 'default') {
    return { allowed: true, status: 200, scoped: false, reason: 'bridge default (no permissions declared)' };
  }
  if (plan.kind === 'public') {
    return { allowed: true, status: 200, scoped: false, reason: 'public' };
  }
  if (req.role === null) {
    return { allowed: false, status: 401, scoped: false, reason: 'authentication required' };
  }
  if (plan.roles.includes(req.role)) {
    return { allowed: true, status: 200, scoped: false, reason: `role ${req.role}` };
  }
  if (plan.hasOwner) {
    if (req.role !== null && row === undefined) {
      return { allowed: true, status: 200, scoped: true, reason: 'owner-scoped list' };
    }
    if (row !== undefined && isOwnerRow(schema, entityName, row, req.userId)) {
      return { allowed: true, status: 200, scoped: true, reason: 'owner' };
    }
    return { allowed: false, status: 403, scoped: true, reason: 'not the owner' };
  }
  return { allowed: false, status: 403, scoped: false, reason: `role ${req.role} is not permitted` };
}

// The TS client's can() verdict, for side-by-side divergence display: any
// @-token list answers true regardless of caller (documented divergence
// from the C# row-level enforcement).
export function tsCan(schema: DomainSchema, entityName: string, op: PermissionOp, role: string | null): boolean {
  const entity = schema.entities[entityName];
  if (!entity) return false;
  const plan = decomposePlan(entity, op);
  if (plan.kind === 'default' || plan.kind === 'public') return true;
  if (plan.hasOwner) return true;
  return role !== null && plan.roles.includes(role);
}

export function applyOwnerScope(schema: DomainSchema, entityName: string, rows: RowData[], userId: string | null): RowData[] {
  return rows.filter((r) => isOwnerRow(schema, entityName, r, userId));
}
