// Pure completion-context detection for domain.yaml editing. No Monaco
// imports: the intellisense adapter feeds (text, line, column) here and
// turns the context into suggestions. Unit-tested in monaco-context.test.ts.

import { SPECMETA } from '@/lib/specmeta';

export type CompletionContext =
  | { kind: 'top' }
  | { kind: 'keys'; path: string[] }
  | { kind: 'field-type'; entity: string }
  | { kind: 'relation-target'; relKind: 'relation' | 'enum' | 'array' }
  | { kind: 'modifier'; lineType: string; present: string[]; token: string }
  | { kind: 'modifier-value'; modifier: string; lineType: string }
  | { kind: 'list-item'; path: string[] }
  | { kind: 'value-enum'; values: readonly string[] }
  | { kind: 'none' };

interface StackEntry {
  indent: number;
  key: string;
}

const KEY_RE = /^([A-Za-z_][A-Za-z0-9_]*)\s*:/;

function bracketDepth(s: string): number {
  let depth = 0;
  let inStr: string | null = null;
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (inStr) {
      if (c === '\\') i++;
      else if (c === inStr) inStr = null;
      continue;
    }
    if (c === '"' || c === "'") inStr = c;
    else if (c === '[') depth++;
    else if (c === ']') depth--;
  }
  return depth;
}

function splitTopLevelCommas(s: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let inStr: string | null = null;
  let cur = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (inStr) {
      cur += c;
      if (c === '\\') {
        cur += s[i + 1] ?? '';
        i++;
      } else if (c === inStr) inStr = null;
      continue;
    }
    if (c === '"' || c === "'") inStr = c;
    else if (c === '(') depth++;
    else if (c === ')') depth--;
    if (c === ',' && depth === 0) {
      parts.push(cur);
      cur = '';
      continue;
    }
    cur += c;
  }
  parts.push(cur);
  return parts;
}

function lineTypeOf(lineText: string): string {
  const m = /:\s*([A-Za-z_][\w]*)/.exec(lineText);
  return m ? m[1]! : '';
}

export function detectContext(text: string, line1: number, column1: number): CompletionContext {
  const lines = text.split('\n');
  const idx = Math.min(Math.max(line1 - 1, 0), lines.length - 1);
  const currentLine = lines[idx] ?? '';
  const prefix = currentLine.slice(0, Math.max(0, column1 - 1));
  const trimmedPrefix = prefix.trimStart();

  // Indent stack from lines above the cursor.
  const stack: StackEntry[] = [];
  for (let i = 0; i < idx; i++) {
    const raw = lines[i]!;
    const trimmed = raw.trimStart();
    if (trimmed === '' || trimmed.startsWith('#') || trimmed.startsWith('- ')) continue;
    const km = KEY_RE.exec(trimmed);
    if (!km) continue;
    const indent = raw.length - trimmed.length;
    while (stack.length > 0 && stack[stack.length - 1]!.indent >= indent) stack.pop();
    stack.push({ indent, key: km[1]! });
  }
  // Ancestors are only stack entries strictly less indented than the
  // current line; sibling keys above (e.g. name under project when the
  // cursor is on a top-level database: line) must not leak into the path.
  const currentIndent = currentLine.length - currentLine.trimStart().length;
  const path = stack.filter((s) => s.indent < currentIndent).map((s) => s.key);

  // Inside a [...] modifier clause (quote-aware). A bracket that opens a
  // flow VALUE right after `key:` (permissions lists, indexes) is not a
  // modifier clause — the type token must precede the bracket.
  const openIdx = prefix.lastIndexOf('[');
  const bracketIsValueList = openIdx >= 0 && /:\s*$/.test(prefix.slice(0, openIdx));
  if (bracketDepth(prefix) > 0 && !bracketIsValueList) {
    const bracketOpen = prefix.lastIndexOf('[');
    const inside = prefix.slice(bracketOpen + 1);
    const parts = splitTopLevelCommas(inside);
    const token = (parts[parts.length - 1] ?? '').trim();
    const present = parts
      .slice(0, -1)
      .map((p) => p.trim().split(':')[0]!.trim())
      .filter((p) => p !== '');
    const lineType = lineTypeOf(currentLine);
    const colon = token.indexOf(':');
    if (colon >= 0) {
      return { kind: 'modifier-value', modifier: token.slice(0, colon).trim(), lineType };
    }
    return { kind: 'modifier', lineType, present, token };
  }

  // Inside relation(/enum(/array( target parens.
  const paren = /(relation|enum|array)\(([^)]*)$/.exec(prefix);
  if (paren) {
    return { kind: 'relation-target', relKind: paren[1] as 'relation' | 'enum' | 'array' };
  }

  // List item under features/roles.
  const stackTop = path[path.length - 1];
  if (trimmedPrefix.startsWith('- ') || trimmedPrefix === '-') {
    if (stackTop === 'features' || stackTop === 'roles') {
      return { kind: 'list-item', path };
    }
  }

  // Seed values: no completions (free-form data).
  if (path.includes('seed')) return { kind: 'none' };

  // Field-type position: entities.<E>.fields.<name>: <cursor>
  if (path.length === 3 && path[0] === 'entities' && path[2] === 'fields' && prefix.includes(':')) {
    return { kind: 'field-type', entity: path[1]! };
  }

  // Value position after `key:` on the current line.
  const valueMatch = /([A-Za-z_][A-Za-z0-9_]*)\s*:\s*[\w-]*$/.exec(prefix);
  if (valueMatch) {
    const key = valueMatch[1]!;
    const values = enumValuesForKey(key, path);
    if (values) return { kind: 'value-enum', values };
  }

  // Key position: no colon typed yet on this line (or at line start).
  const beforeColon = prefix.split(':')[0] ?? '';
  if (!prefix.includes(':') && !trimmedPrefix.startsWith('-')) {
    if (path.length === 0) return { kind: 'top' };
    return { kind: 'keys', path };
  }
  void beforeColon;
  return { kind: 'none' };
}

function enumValuesForKey(key: string, path: string[]): readonly string[] | null {
  const last = path[path.length - 1];
  if (key === 'database' && path.length === 0) return SPECMETA.databases;
  if (key === 'type' && path.length === 1 && path[0] === 'auth') return SPECMETA.authTypes;
  if (key === 'mode' && last === 'multi_tenancy') return SPECMETA.multiTenancyModes;
  if (key === 'type' && path.includes('indexes')) return SPECMETA.indexTypes;
  return null;
}
