// Locate the YAML line for a validation error path (entities.<E>[.fields.<F>])
// in the text the user actually sees in Monaco. Validation runs on a
// re-serialized schema, so line numbers cannot come from the validator;
// this is a tolerant indent-aware scan of the displayed text instead.
// Returns null when the name is not found — callers degrade gracefully.

export interface LocatedMarker {
  line: number;
  message: string;
  warning: boolean;
}

interface ErrorLike {
  path: string;
  message: string;
  warning: boolean;
}

export function parseErrorPath(path: string): { entity?: string; field?: string } {
  if (path === '<schema>') return {};
  const fieldMatch = /^entities\.(.+)\.fields\.(.+)$/.exec(path);
  if (fieldMatch) return { entity: fieldMatch[1], field: fieldMatch[2] };
  const entityMatch = /^entities\.(.+)$/.exec(path);
  if (entityMatch) return { entity: entityMatch[1] };
  return {};
}

export function findLineForPath(yamlText: string, entity?: string, field?: string): number | null {
  if (!entity) return null;
  const lines = yamlText.split('\n');

  // The entity must be a DIRECT child of `entities:`: a same-named field
  // key deeper in the file (e.g. `Category: relation(Category)` under
  // Product.fields) must not win over the real entity definition.
  let entitiesIndent = -1;
  let childIndent = -1;
  let entityIndent = -1;
  let entityLine = -1;
  for (let i = 0; i < lines.length; i++) {
    const m = /^(\s*)([A-Za-z_][A-Za-z0-9_]*)\s*:/.exec(lines[i] ?? '');
    if (!m) continue;
    const indent = (m[1] ?? '').length;
    if (entitiesIndent < 0) {
      if (m[2] === 'entities') entitiesIndent = indent;
      continue;
    }
    if (indent <= entitiesIndent) break;
    if (childIndent < 0) childIndent = indent;
    if (indent === childIndent && m[2] === entity) {
      entityIndent = indent;
      entityLine = i;
      break;
    }
  }
  if (entityLine < 0) return null;
  if (!field) return entityLine + 1;

  // Field keys live under `fields:` inside the entity block; stop at the
  // first line dedented to (or past) the entity key.
  let inFields = false;
  let fieldsIndent = -1;
  for (let i = entityLine + 1; i < lines.length; i++) {
    const raw = lines[i] ?? '';
    if (raw.trim() === '' || raw.trimStart().startsWith('#')) continue;
    const m = /^(\s*)([A-Za-z_][A-Za-z0-9_]*)\s*:/.exec(raw);
    if (!m) continue;
    const indent = (m[1] ?? '').length;
    if (indent <= entityIndent) break;
    if (!inFields) {
      if (m[2] === 'fields') {
        inFields = true;
        fieldsIndent = indent;
      }
      continue;
    }
    if (indent <= fieldsIndent) {
      inFields = false;
      fieldsIndent = -1;
      continue;
    }
    if (m[2] === field) return i + 1;
  }
  return null;
}

export function buildMarkers(errors: ErrorLike[], yamlText: string): LocatedMarker[] {
  const markers: LocatedMarker[] = [];
  for (const e of errors) {
    const { entity, field } = parseErrorPath(e.path);
    // Schema-level errors have no entity to locate; pin them to line 1
    // instead of dropping them silently.
    const line = entity ? findLineForPath(yamlText, entity, field) : 1;
    if (line !== null) markers.push({ line, message: e.message, warning: e.warning });
  }
  return markers;
}

