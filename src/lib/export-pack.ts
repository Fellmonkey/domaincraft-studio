// Export pack builders: a Markdown data dictionary and a Mermaid ER
// diagram derived purely from the parsed schema. Relation kind
// reconstruction mirrors the core: [many] paired with a single FK back to
// the entity is one-to-many (emitted once, from the FK side); unpaired
// [many] is many-to-many; [unique] single is one-to-one.

import type { DomainSchema, EntityDefinition } from '@/types/domain';
import { parseFieldDefinition } from '@/lib/yaml-parser';
import { buildApiSurface } from '@/lib/api-surface';
import { featureInjectedFields } from '@/lib/features';
import { SPECMETA } from '@/lib/specmeta';

function mdCell(v: unknown): string {
  if (v === undefined || v === null || v === '') return '';
  return String(v).replace(/\|/g, '\\|').replace(/\n/g, ' ');
}

type RelKind = 'many-to-one' | 'one-to-one' | 'one-to-many' | 'many-to-many';

interface RelInfo {
  from: string;
  field: string;
  target: string;
  kind: RelKind;
  fkField?: string;
  onDelete?: string;
  optional: boolean;
  isManyField: boolean;
}

function relationsOf(
  schema: DomainSchema,
  entityName: string,
  entity: EntityDefinition,
): RelInfo[] {
  const out: RelInfo[] = [];
  for (const [fname, def] of Object.entries(entity.fields)) {
    const parsed = parseFieldDefinition(fname, def);
    if (parsed.type !== 'relation' || !parsed.target) continue;
    const targetEntity = schema.entities[parsed.target];
    const many = parsed.validations.many === 'true';
    const optional = parsed.validations.optional === 'true';
    const onDelete = parsed.validations.on_delete;
    if (many) {
      const back = targetEntity
        ? Object.entries(targetEntity.fields).find(([bf, bdef]) => {
            const bp = parseFieldDefinition(bf, bdef);
            return bp.type === 'relation' && bp.target === entityName && bp.validations.many !== 'true';
          })
        : undefined;
      out.push({
        from: entityName,
        field: fname,
        target: parsed.target,
        kind: back ? 'one-to-many' : 'many-to-many',
        fkField: back?.[0],
        onDelete,
        optional,
        isManyField: true,
      });
    } else {
      out.push({
        from: entityName,
        field: fname,
        target: parsed.target,
        kind: parsed.validations.unique === 'true' ? 'one-to-one' : 'many-to-one',
        fkField: fname,
        onDelete,
        optional,
        isManyField: false,
      });
    }
  }
  return out;
}

function fieldTypeDisplay(schema: DomainSchema, def: string, fname: string): { type: string; constraints: string[] } {
  const p = parseFieldDefinition(fname, def);
  const constraints: string[] = [];
  const v = p.validations;
  if (v.primary === 'true') constraints.push('PK');
  if (v.required === 'true') constraints.push('required');
  if (v.optional === 'true') constraints.push('optional');
  if (v.unique === 'true') constraints.push('unique');
  if (v.hidden === 'true') constraints.push('hidden');
  if (v.readonly === 'true') constraints.push('readonly');
  for (const k of ['min', 'max', 'gte', 'gt', 'lte', 'lt', 'regex', 'default', 'on_delete', 'old_name']) {
    if (v[k] !== undefined) constraints.push(`${k}:${v[k]}`);
  }
  let type = p.type;
  if (p.type === 'relation' && p.target) type = `relation(${p.target})`;
  else if (p.type === 'enum' && p.target) type = `enum(${p.target})`;
  else if (p.isArray) type = `array(${p.target ?? p.type})`;
  void schema;
  return { type, constraints };
}

export function buildDataDictionary(schema: DomainSchema): string {
  const lines: string[] = [];
  const p = schema.project;
  lines.push(`# ${mdCell(p.name)} — data dictionary`, '');
  const projectRows: Array<[string, string]> = [
    ['Database', schema.database ?? ''],
    ['API style', schema.api_style ?? ''],
    ['Auth', schema.auth ? `${schema.auth.type}${schema.auth.roles ? ` [${schema.auth.roles.join(', ')}]` : ''}` : ''],
    ['Description', p.description ?? ''],
    ['Version', p.version ?? ''],
    ['Platform', p.platform ?? ''],
  ];
  lines.push('| Key | Value |', '| --- | --- |');
  for (const [k, v] of projectRows) {
    if (v !== '') lines.push(`| ${mdCell(k)} | ${mdCell(v)} |`);
  }
  lines.push('');

  const enums = schema.enums ?? {};
  if (Object.keys(enums).length > 0) {
    lines.push('## Enums', '', '| Name | Values |', '| --- | --- |');
    for (const name of Object.keys(enums).sort()) {
      lines.push(`| ${mdCell(name)} | ${mdCell(enums[name]!.join(', '))} |`);
    }
    lines.push('');
  }

  const surface = buildApiSurface(schema);
  for (const entityName of Object.keys(schema.entities).sort()) {
    const ent = schema.entities[entityName]!;
    lines.push(`## ${mdCell(entityName)}`, '');
    if (ent.features && ent.features.length > 0) {
      lines.push(`Features: ${ent.features.join(', ')}`, '');
    }
    if (ent.old_name) {
      lines.push(`Renamed from: ${mdCell(ent.old_name)}`, '');
    }
    lines.push('| Field | Type | Constraints |', '| --- | --- | --- |');
    for (const [fname, def] of Object.entries(ent.fields)) {
      const { type, constraints } = fieldTypeDisplay(schema, def, fname);
      lines.push(`| ${mdCell(fname)} | ${mdCell(type)} | ${mdCell(constraints.join(', '))} |`);
    }
    lines.push('');

    const injected = featureInjectedFields(ent);
    if (injected.length > 0) {
      lines.push('Injected by features (server-managed):', '');
      lines.push('| Field | Type | Column | Via |', '| --- | --- | --- | --- |');
      for (const f of injected) {
        lines.push(`| ${mdCell(f.name)} | ${mdCell(f.type)} | ${mdCell(f.dbColumn)} | ${mdCell(f.feature)} |`);
      }
      lines.push('');
    }

    const rels = relationsOf(schema, entityName, ent);
    if (rels.length > 0) {
      lines.push('Relations:', '', '| Field | Target | Kind | On delete |', '| --- | --- | --- | --- |');
      for (const r of rels) {
        lines.push(
          `| ${mdCell(r.field)} | ${mdCell(r.target)} | ${mdCell(r.kind)} | ${mdCell(r.onDelete ?? '')} |`,
        );
      }
      lines.push('');
    }

    if (ent.permissions) {
      lines.push('Permissions:', '', '| Operation | Roles |', '| --- | --- |');
      for (const op of ['read', 'create', 'update', 'delete'] as const) {
        const roles = ent.permissions[op];
        lines.push(`| ${op} | ${mdCell(roles && roles.length > 0 ? roles.join(', ') : '—')} |`);
      }
      lines.push('');
    } else {
      lines.push('Permissions: (bridge default)', '');
    }

    if (ent.indexes && ent.indexes.length > 0) {
      lines.push('Indexes:');
      for (const ix of ent.indexes) {
        const bits = [`fields: [${ix.fields.join(', ')}]`];
        if (ix.type) bits.push(`type: ${ix.type}`);
        if (ix.unique) bits.push('unique');
        lines.push(`- ${bits.join(', ')}`);
      }
      lines.push('');
    }

    if (ent.seed && ent.seed.length > 0) {
      lines.push(`Seed rows: ${ent.seed.length}`, '');
    }
  }

  if (surface.auth.length > 0) {
    lines.push(`## Auth endpoints (${surface.authEntity})`, '', '| Method | Path | Access | Success |', '| --- | --- | --- | --- |');
    for (const r of surface.auth) {
      lines.push(`| ${r.method} | ${mdCell(r.path)} | ${mdCell(r.access)} | ${r.success} |`);
    }
    lines.push('');
  }

  lines.push('## Endpoints', '', '| Entity | Method | Path | Operation | Access | Success |', '| --- | --- | --- | --- | --- | --- |');
  for (const r of surface.entities) {
    lines.push(
      `| ${mdCell(r.entity)} | ${r.method} | ${mdCell(r.path)} | ${mdCell(r.operation)} | ${mdCell(r.access)} | ${r.success} |`,
    );
  }
  lines.push('');
  lines.push(
    '## Query grammar',
    '',
    `Filters use \`path:op:value\` (${SPECMETA.permissionKeys.length > 0 ? 'ops: eq ne gt gte lt lte in contains startsWith endsWith' : ''}), combinable with \`|\` (OR) and \`,\` (AND).`,
    'Sort with `sort=-field`, free-text `search`, pagination via `page`/`pageSize`.',
    '',
  );
  return lines.join('\n');
}

function mermaidIdent(s: string): string {
  return s.replace(/[^A-Za-z0-9_]/g, '_');
}

function mermaidType(schema: DomainSchema, fname: string, def: string): { type: string; keys: string[]; comment: string } {
  const p = parseFieldDefinition(fname, def);
  const keys: string[] = [];
  const comments: string[] = [];
  if (p.validations.primary === 'true') keys.push('PK');
  if (p.type === 'relation' && p.target) {
    const target = schema.entities[p.target];
    let type = 'string';
    if (target) {
      for (const [tf, tdef] of Object.entries(target.fields)) {
        const tp = parseFieldDefinition(tf, tdef);
        if (tp.validations.primary === 'true') {
          type = tp.type === 'enum' || tp.type === 'relation' ? 'string' : tp.type;
          break;
        }
      }
    }
    keys.push('FK');
    if (p.validations.on_delete) comments.push(`on_delete:${p.validations.on_delete}`);
    return { type, keys, comment: comments.join(' ') };
  }
  if (p.type === 'enum' && p.target) {
    comments.push(p.target);
    return { type: 'enum', keys, comment: comments.join(' ') };
  }
  if (p.isArray) {
    comments.push(`of ${p.target ?? p.type}`);
    return { type: 'array', keys, comment: comments.join(' ') };
  }
  return { type: p.type, keys, comment: '' };
}

export function buildMermaidErDiagram(schema: DomainSchema): string {
  const lines: string[] = ['erDiagram'];
  const entityNames = Object.keys(schema.entities).sort();

  for (const entityName of entityNames) {
    const ent = schema.entities[entityName]!;
    lines.push(`  ${mermaidIdent(entityName)} {`);
    for (const [fname, def] of Object.entries(ent.fields)) {
      const { type, keys, comment } = mermaidType(schema, fname, def);
      const keyPart = keys.length > 0 ? ` ${keys.join(',')}` : '';
      const commentPart = comment ? ` "${comment.replace(/"/g, "'")}"` : '';
      lines.push(`    ${type} ${mermaidIdent(fname)}${keyPart}${commentPart}`);
    }
    for (const f of featureInjectedFields(ent)) {
      lines.push(`    ${f.type} ${mermaidIdent(f.name)} "feature:${f.feature}"`);
    }
    lines.push('  }');
  }

  const emitted = new Set<string>();
  for (const entityName of entityNames) {
    const ent = schema.entities[entityName]!;
    for (const rel of relationsOf(schema, entityName, ent)) {
      if (!(rel.target in schema.entities)) continue; // broken mid-edit reference: attribute kept, edge skipped
      if (rel.isManyField) {
        if (rel.kind === 'one-to-many') continue; // emitted once from the FK side
        const key = `mm:${manyPairKey(rel.from, rel.target)}`;
        if (emitted.has(key)) continue;
        emitted.add(key);
        lines.push(`  ${mermaidIdent(rel.from)} }o--o{ ${mermaidIdent(rel.target)} : "${rel.field}"`);
        continue;
      }
      const label = rel.fkField ?? rel.field;
      if (rel.kind === 'one-to-one') {
        const glyph = rel.optional ? '|o--o|' : '||--||';
        lines.push(`  ${mermaidIdent(rel.target)} ${glyph} ${mermaidIdent(rel.from)} : "${label}"`);
      } else {
        const glyph = rel.optional ? '|o--o{' : '||--o{';
        lines.push(`  ${mermaidIdent(rel.target)} ${glyph} ${mermaidIdent(rel.from)} : "${label}"`);
      }
    }
  }
  return lines.join('\n') + '\n';
}

function manyPairKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}
