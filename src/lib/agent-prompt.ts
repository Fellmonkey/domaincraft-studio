// Prompt/context builders for the agent loop. The task prompt instructs an
// external coding agent to return one complete updated domain.yaml; the
// context bundle is for agents implementing screens/services against the
// model. Vocabulary lists come from live SPECMETA so they cannot drift from
// the validator — only the grammar sentences are static text (guarded by
// agent-prompt.test.ts).

import type { DomainSchema } from '@/types/domain';
import { SPECMETA } from '@/lib/specmeta';
import { buildApiSurface } from '@/lib/api-surface';

function yamlFence(yamlText: string): string {
  return '````yaml\n' + yamlText.trim() + '\n````';
}

export function buildAgentPrompt(yamlText: string): string {
  const types = [...SPECMETA.primitiveFieldTypes, 'relation(Target)', 'enum(Name)', 'array(T)'].join(', ');
  return [
    '# DomainCraft — domain.yaml task',
    '',
    '## Your job',
    'Edit the model below. Reply with exactly ONE ```yaml block containing the COMPLETE updated domain.yaml (not a patch, not a diff). No prose after it.',
    '- Preserve project/database/auth unless the task requires changing them.',
    '- On rename: set `old_name` on the entity, or the `old_name:<prev>` modifier on the field.',
    '- Do not invent field types or modifiers — use only the contract below.',
    '',
    '## Schema contract (excerpt)',
    '- top level: project{name,description?,version?,database?,api_style?,auth{type,entity?,roles?,endpoints?},enums?,entities}',
    `- field grammar: type [modifiers]; types: ${types}`,
    '- flag modifiers: required optional unique hidden readonly primary many email url ipv4',
    '- key:value modifiers: min: max: gte: lte: gt: lt: regex:"..." default:... on_delete:cascade|restrict|set_null|no_action old_name:<prev>',
    `- features: ${SPECMETA.features.join(', ')}`,
    `- permissions ops: ${SPECMETA.permissionKeys.join(', ')} (* = public, @Owner = owner-only)`,
    `- databases: ${SPECMETA.databases.join(', ')}; api_styles: ${SPECMETA.apiStyles.join(', ')}; auth types: ${SPECMETA.authTypes.join(', ')}`,
    '- indexes: fields/sort/type/unique',
    '',
    '## Current domain.yaml',
    yamlFence(yamlText),
    '',
  ].join('\n');
}

export function formatApiSurfaceMarkdown(schema: DomainSchema): string {
  const surface = buildApiSurface(schema);
  const lines: string[] = [];

  if (surface.auth.length > 0) {
    lines.push(`Auth (${surface.authEntity}):`);
    for (const r of surface.auth) {
      lines.push(`- ${r.method} ${r.path} — ${r.access}, ${r.success}`);
    }
    lines.push('');
  }

  const byEntity = new Map<string, string[]>();
  for (const row of surface.entities) {
    const parts = byEntity.get(row.entity) ?? [];
    const badges = row.badges.length > 0 ? ` [${row.badges.join(', ')}]` : '';
    parts.push(`${row.method} ${row.path} (${row.access}, ${row.success})${badges}`);
    byEntity.set(row.entity, parts);
  }
  const names = [...byEntity.keys()].sort();
  for (const name of names) {
    lines.push(`${name}: ${byEntity.get(name)!.join(' · ')}`);
  }
  return lines.join('\n');
}

export function buildContextBundle(schema: DomainSchema, yamlText: string): string {
  const entityNames = Object.keys(schema.entities);
  const entityLines = entityNames.map((name) => {
    const ent = schema.entities[name]!;
    const feats = ent.features && ent.features.length > 0 ? `, features [${ent.features.join(', ')}]` : '';
    return `- ${name} (${Object.keys(ent.fields).length} fields${feats})`;
  });
  const enumNames = Object.keys(schema.enums ?? {});

  return [
    '# DomainCraft context bundle',
    '',
    `Project: ${schema.project.name} · database ${schema.database ?? '(default)'} · api_style ${schema.api_style ?? '(default)'} · auth ${schema.auth?.type ?? 'none'}${schema.auth?.roles ? ` [${schema.auth.roles.join(', ')}]` : ''}`,
    '',
    `## Entities (${entityNames.length})`,
    ...entityLines,
    ...(enumNames.length > 0 ? [`Enums: ${enumNames.join(', ')}`] : []),
    '',
    '## Endpoints & permissions',
    formatApiSurfaceMarkdown(schema),
    '',
    '## domain.yaml',
    yamlFence(yamlText),
    '',
  ].join('\n');
}
