// Monaco completion/hover registration for domain.yaml. Providers are
// global per language: register once per monaco instance (WeakSet guard)
// and never dispose on editor unmount — YamlEditor remounts on every
// graph/code switch. Callbacks read the live store schema at call time.

import { SPECMETA } from '@/lib/specmeta';
import { useDomainStore } from '@/stores/domain-store';
import { detectContext, type CompletionContext } from './context';
import { KEY_DESCRIPTIONS, MODIFIER_DESCRIPTIONS, TYPE_DESCRIPTIONS } from './descriptions';

interface DisposableLike {
  dispose(): void;
}

interface CompletionItemLike {
  label: string;
  kind: number;
  insertText: string;
  detail?: string;
  documentation?: { value: string };
  range?: { startLineNumber: number; startColumn: number; endLineNumber: number; endColumn: number };
}

interface HoverLike {
  contents: Array<{ value: string }>;
  range?: { startLineNumber: number; startColumn: number; endLineNumber: number; endColumn: number };
}

interface MonacoLike {
  languages: {
    CompletionItemKind?: Record<string, number>;
    registerCompletionItemProvider(
      languageId: string,
      provider: {
        triggerCharacters?: string[];
        provideCompletionItems: (model: ModelLike, position: PosLike) => { suggestions: CompletionItemLike[] };
      },
    ): DisposableLike;
    registerHoverProvider(
      languageId: string,
      provider: { provideHover: (model: ModelLike, position: PosLike) => HoverLike | null },
    ): DisposableLike;
  };
}

interface ModelLike {
  getValue(): string;
  getWordUntilPosition(position: PosLike): { startColumn: number; endColumn: number; word: string };
  getWordAtPosition?(position: PosLike): { startColumn: number; endColumn: number; word: string } | null;
}

interface PosLike {
  lineNumber: number;
  column: number;
}

const registered = new WeakSet<object>();
const disposables: DisposableLike[] = [];

function kindOf(monaco: MonacoLike, name: string, fallback: number): number {
  return monaco.languages.CompletionItemKind?.[name] ?? fallback;
}

const TOP_KEYS = ['project', 'database', 'auth', 'api_style', 'enums', 'entities'];
const PROJECT_KEYS = [
  'name', 'description', 'version', 'platform', 'database', 'api_style', 'auth',
  'multi_tenancy', 'cache', 'cors', 'deploy', 'versioning', 'rate_limit', 'pagination', 'infrastructure',
];
const AUTH_KEYS = ['type', 'entity', 'roles', 'endpoints'];
const AUTH_ENDPOINT_KEYS = ['login', 'register', 'me', 'setup'];
const ENTITY_KEYS = ['fields', 'old_name', 'features', 'indexes', 'permissions', 'seed'];
const INDEX_KEYS = ['fields', 'type', 'sort', 'unique'];

interface Suggestion {
  label: string;
  kind: 'property' | 'value' | 'snippet' | 'field' | 'enumMember';
  insertText: string;
  detail?: string;
  documentation?: string;
}

function keysForPath(path: string[]): string[] {
  if (path.length === 0) return TOP_KEYS;
  if (path.length === 1 && path[0] === 'project') return PROJECT_KEYS;
  if (path.length === 1 && path[0] === 'auth') return AUTH_KEYS;
  if (path.length === 2 && path[0] === 'auth' && path[1] === 'endpoints') return AUTH_ENDPOINT_KEYS;
  if (path.length === 2 && path[0] === 'entities') return ENTITY_KEYS;
  if (path.length === 3 && path[0] === 'entities' && path[2] === 'permissions') return [...SPECMETA.permissionKeys];
  if (path.length === 3 && path[0] === 'entities' && path[2] === 'indexes') return INDEX_KEYS;
  return [];
}

function buildSuggestions(ctx: CompletionContext): Suggestion[] {
  const schema = useDomainStore.getState().schema;
  switch (ctx.kind) {
    case 'top':
      return TOP_KEYS.map((k) => ({
        label: k,
        kind: 'property',
        insertText: `${k}: `,
        documentation: KEY_DESCRIPTIONS[k],
      }));
    case 'keys':
      return keysForPath(ctx.path).map((k) => ({
        label: k,
        kind: 'property' as const,
        insertText: `${k}: `,
        documentation: KEY_DESCRIPTIONS[k],
      }));
    case 'value-enum':
      return ctx.values.map((v) => ({ label: v, kind: 'value', insertText: v }));
    case 'field-type': {
      const out: Suggestion[] = SPECMETA.primitiveFieldTypes.map((t) => ({
        label: t,
        kind: 'value' as const,
        insertText: t,
        documentation: TYPE_DESCRIPTIONS[t],
      }));
      out.push(
        { label: 'relation(Target)', kind: 'snippet', insertText: 'relation(${1:Target})', documentation: TYPE_DESCRIPTIONS.relation },
        { label: 'enum(Name)', kind: 'snippet', insertText: 'enum(${1:Name})', documentation: TYPE_DESCRIPTIONS.enum },
        { label: 'array(T)', kind: 'snippet', insertText: 'array(${1:T})', documentation: TYPE_DESCRIPTIONS.array },
      );
      return out;
    }
    case 'relation-target': {
      if (ctx.relKind === 'relation') {
        return Object.keys(schema.entities).sort().map((n) => ({
          label: n, kind: 'enumMember' as const, insertText: n, detail: 'entity',
        }));
      }
      if (ctx.relKind === 'enum') {
        return Object.keys(schema.enums ?? {}).sort().map((n) => ({
          label: n, kind: 'enumMember' as const, insertText: n, detail: 'enum',
        }));
      }
      return [
       ...SPECMETA.primitiveFieldTypes.map((t) => ({ label: t, kind: 'value' as const, insertText: t })),
        ...Object.keys(schema.enums ?? {}).sort().map((n) => ({
          label: n, kind: 'enumMember' as const, insertText: n, detail: 'enum',
        })),
      ];
    }
    case 'modifier': {
      const present = new Set(ctx.present);
      const out: Suggestion[] = [];
      const add = (label: string, insertText: string) => {
        if (!present.has(label)) {
          out.push({ label, kind: 'property', insertText, documentation: MODIFIER_DESCRIPTIONS[label] });
        }
      };
      for (const flag of ['required', 'optional', 'unique', 'hidden', 'readonly', 'primary']) add(flag, flag);
      if (ctx.lineType === 'relation') {
        add('many', 'many');
        add('on_delete:cascade', 'on_delete:${1|cascade,restrict,set_null,no_action|}');
      }
      if (SPECMETA.stringFieldTypes.includes(ctx.lineType)) {
        for (const m of ['email', 'url', 'ipv4']) add(m, m);
        add('regex', 'regex:"${1:pattern}"');
        add('min:', 'min:${1:0}');
        add('max:', 'max:${1:255}');
      }
      if (SPECMETA.numericFieldTypes.includes(ctx.lineType)) {
        for (const m of ['gte', 'gt', 'lte', 'lt']) add(`${m}:`, `${m}:${'${1:0}'}`);
        add('min:', 'min:${1:0}');
        add('max:', 'max:${1:255}');
      }
      add('default:', 'default:${1:value}');
      add('old_name:', 'old_name:${1:prevName}');
      return out;
    }
    case 'modifier-value': {
      if (ctx.modifier === 'on_delete') {
        return SPECMETA.onDeleteValues.map((v) => ({ label: v, kind: 'value' as const, insertText: v }));
      }
      if (ctx.modifier === 'default') {
        if (ctx.lineType === 'boolean') {
          return ['true', 'false'].map((v) => ({ label: v, kind: 'value' as const, insertText: v }));
        }
      }
      return [];
    }
    case 'list-item': {
      const top = ctx.path[ctx.path.length - 1];
      if (top === 'features') {
        return [...SPECMETA.features].map((f) => ({
          label: f, kind: 'enumMember' as const, insertText: f, documentation: KEY_DESCRIPTIONS[f] ?? KEY_DESCRIPTIONS.features,
        }));
      }
      if (top === 'roles') {
        const values = [...new Set([...(schema.auth?.roles ?? []), '*', '@Owner'])];
        return values.map((v) => ({ label: v, kind: 'value' as const, insertText: v }));
      }
      return [];
    }
    case 'none':
      return [];
  }
}

function toMonacoItems(monaco: MonacoLike, model: ModelLike, position: PosLike): CompletionItemLike[] {
  const ctx = detectContext(model.getValue(), position.lineNumber, position.column);
  const suggestions = buildSuggestions(ctx);
  if (suggestions.length === 0) return [];
  let range: CompletionItemLike['range'];
  try {
    const word = model.getWordUntilPosition(position);
    range = {
      startLineNumber: position.lineNumber,
      startColumn: word.startColumn,
      endLineNumber: position.lineNumber,
      endColumn: position.column,
    };
  } catch {
    range = undefined;
  }
  const kindMap: Record<Suggestion['kind'], number> = {
    property: kindOf(monaco, 'Property', 10),
    value: kindOf(monaco, 'Value', 14),
    snippet: kindOf(monaco, 'Snippet', 17),
    field: kindOf(monaco, 'Field', 4),
    enumMember: kindOf(monaco, 'EnumMember', 22),
  };
  return suggestions.map((s) => ({
    label: s.label,
    kind: kindMap[s.kind],
    insertText: s.insertText,
    detail: s.detail,
    documentation: s.documentation ? { value: s.documentation } : undefined,
    range,
  }));
}

function hoverText(model: ModelLike, position: PosLike): HoverLike | null {
  let word: string;
  try {
    // getWordAtPosition returns the whole word under the cursor (so hover
    // works mid-word, e.g. on `audit_log`); fall back to the prefix word
    // when it is unavailable (older mocks / minimal models).
    const atWord = model.getWordAtPosition?.(position)?.word;
    word = atWord ?? model.getWordUntilPosition(position).word;
  } catch {
    return null;
  }
  if (!word) return null;
  const doc =
    MODIFIER_DESCRIPTIONS[word] ??
    TYPE_DESCRIPTIONS[word] ??
    KEY_DESCRIPTIONS[word];
  if (!doc) return null;
  return { contents: [{ value: doc }] };
}

export function registerDomainCraftIntellisense(monacoLike: unknown): void {
  const monaco = monacoLike as MonacoLike;
  if (!monaco?.languages?.registerCompletionItemProvider) return;
  if (registered.has(monaco)) return;
  registered.add(monaco);
  disposables.push(
    monaco.languages.registerCompletionItemProvider('yaml', {
      triggerCharacters: ['[', ',', ':', '(', ' '],
      provideCompletionItems: (model, position) => ({
        suggestions: toMonacoItems(monaco, model, position),
      }),
    }),
    monaco.languages.registerHoverProvider('yaml', {
      provideHover: (model, position) => hoverText(model, position),
    }),
  );
}

export function disposeDomainCraftIntellisense(): void {
  for (const d of disposables.splice(0)) d.dispose();
}
