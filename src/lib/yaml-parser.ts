import { stringify } from 'yaml';
import type { DomainSchema, EntityDefinition, ParsedField, AuthConfig } from '@/types/domain';
import { SPECMETA } from './specmeta';
import { isWasmReady } from './wasm-loader';
import {
  wasmParseField,
  wasmParseDomain,
  type WasmParsedField,
  type WasmRawSchema,
} from './wasm-client';
import { parseFieldDefinitionFallback, parseDomainYamlFallback } from './yaml-parser-fallback';

export { parseFieldDefinitionFallback, parseDomainYamlFallback };

export function wasmFieldToParsed(wf: WasmParsedField, fallbackName: string): ParsedField {
  const validations = { ...wf.Validations };
  if (wf.IsPrimary) validations.primary = 'true';
  if (wf.IsRequired) validations.required = 'true';
  if (wf.IsUnique) validations.unique = 'true';
  if (wf.IsHidden) validations.hidden = 'true';
  if (wf.IsReadonly) validations.readonly = 'true';
  if (wf.IsOptional) validations.optional = 'true';
  if (wf.IsMany && wf.Type === 'relation') validations.many = 'true';
  if (wf.OnDelete) {
    validations.on_delete = wf.OnDelete;
  }
  if (wf.OldName) {
    validations.old_name = wf.OldName;
  }
  if (wf.DefaultValue) {
    validations.default = wf.DefaultIsFunc ? `${wf.DefaultValue}()` : wf.DefaultValue;
  }
  return {
    name: wf.Name || fallbackName,
    type: wf.Type === 'array' ? (wf.TargetType || 'string') : wf.Type,
    target: wf.TargetEntity || wf.TargetType,
    isArray: wf.Type === 'array' ? true : undefined,
    validations,
  };
}

export function parseFieldDefinition(nameOrDefinition: string, definition?: string): ParsedField {
  const name = definition !== undefined ? nameOrDefinition : '';
  const def = definition !== undefined ? definition : nameOrDefinition;

  if (isWasmReady()) {
    const wf = wasmParseField(def, name);
    if (wf) return wasmFieldToParsed(wf, name);
  }

  return parseFieldDefinitionFallback(name, def);
}

export type ParseDomainResult = { schema: DomainSchema; fieldOrder: Record<string, string[]> };

export function parseDomainYaml(yamlText: string): ParseDomainResult {
  if (isWasmReady()) {
    const ws = wasmParseDomain(yamlText);
    if (ws) return wasmSchemaToDomain(ws);
  }
  const schema = parseDomainYamlFallback(yamlText);
  return { schema, fieldOrder: {} };
}

function wasmSchemaToDomain(ws: WasmRawSchema): ParseDomainResult {
  const authTypeSet = new Set(SPECMETA.authTypes);
  const databaseSet = new Set(SPECMETA.databases);
  const apiStyleSet = new Set(SPECMETA.apiStyles);

  const auth: AuthConfig | undefined = ws.auth
    ? {
        type: authTypeSet.has(ws.auth.type as AuthConfig['type']) ? (ws.auth.type as AuthConfig['type']) : 'none',
        entity: ws.auth.entity,
        roles: ws.auth.roles,
        endpoints: ws.auth.endpoints,
      }
    : undefined;

  const entities: Record<string, EntityDefinition> = {};
  const fieldOrder: Record<string, string[]> = {};
  for (const [name, entity] of Object.entries(ws.entities)) {
    entities[name] = {
      old_name: entity.old_name,
      fields: entity.fields,
      features: entity.features as EntityDefinition['features'],
      permissions: entity.permissions as EntityDefinition['permissions'],
      indexes: entity.indexes as EntityDefinition['indexes'],
      seed: entity.seed as EntityDefinition['seed'],
    };
    fieldOrder[name] = entity.fieldOrder && entity.fieldOrder.length > 0
      ? entity.fieldOrder
      : Object.keys(entity.fields);
  }

  let apiStyle: DomainSchema['api_style'] | undefined;
  if (ws.apiStyle) {
    if (apiStyleSet.has(ws.apiStyle)) {
      apiStyle = ws.apiStyle as DomainSchema['api_style'];
    } else {
      console.warn(`[WASM contract] Unknown apiStyle value: "${ws.apiStyle}". Expected one of: ${SPECMETA.apiStyles.join(', ')}`);
    }
  }

  return {
    schema: {
      project: ws.project as DomainSchema['project'],
      database: ws.database && databaseSet.has(ws.database)
        ? ws.database as DomainSchema['database']
        : undefined,
      auth,
      api_style: apiStyle,
      entities,
      enums: ws.enums || {},
    },
    fieldOrder,
  };
}

// The core parser materializes project section defaults on every parse
// (DomainCraft/internal/parser/models.go:537-578). Writing them back would
// bloat exported YAML with phantom settings the user never chose. Strip a
// section only on EXACT full equality with the materialized default
// (ignoring undefined-valued keys) — subset stripping could flip semantics
// (e.g. versioning without `enabled` parses as disabled).
const PROJECT_SECTION_DEFAULTS: Record<string, Record<string, unknown>> = {
  deploy: { domain: 'localhost', port: 8080 },
  versioning: { enabled: true, default_version: '1.0' },
  rate_limit: { enabled: true, policy: 'fixed', permit_limit: 100, window_seconds: 60 },
  pagination: { default_page_size: 20, max_page_size: 200 },
};

function stripPhantomDefaults(project: DomainSchema['project']): DomainSchema['project'] {
  const clone: Record<string, unknown> = { ...project };
  for (const [key, defaults] of Object.entries(PROJECT_SECTION_DEFAULTS)) {
    const section = clone[key] as Record<string, unknown> | undefined;
    if (!section || typeof section !== 'object') continue;
    const defined = Object.fromEntries(Object.entries(section).filter(([, v]) => v !== undefined));
    const keys = Object.keys(defined);
    const exact =
      keys.length === Object.keys(defaults).length &&
      keys.every((k) => defined[k] === defaults[k]);
    if (exact) delete clone[key];
  }
  return clone as unknown as DomainSchema['project'];
}

export function serializeDomainYaml(schema: DomainSchema, fieldOrder?: Record<string, string[]>): string {
  const authTypeSet = new Set(SPECMETA.authTypes);
  const apiStyleSet = new Set(SPECMETA.apiStyles);

  const raw: Record<string, unknown> = { project: stripPhantomDefaults(schema.project) };
  if (schema.database) raw.database = schema.database;
  if (schema.auth) {
    raw.auth = {
      type: authTypeSet.has(schema.auth.type) ? schema.auth.type : 'none',
      ...(schema.auth.entity && { entity: schema.auth.entity }),
      ...(schema.auth.roles && schema.auth.roles.length > 0 && { roles: schema.auth.roles }),
      ...(schema.auth.endpoints && { endpoints: schema.auth.endpoints }),
    };
  }
  if (schema.api_style && apiStyleSet.has(schema.api_style)) raw.api_style = schema.api_style;
  if (schema.enums && Object.keys(schema.enums).length > 0) {
    raw.enums = schema.enums;
  }
  if (Object.keys(schema.entities).length > 0) {
    const entitiesOut: Record<string, Record<string, unknown>> = {};
    for (const [name, def] of Object.entries(schema.entities)) {
      const order = fieldOrder?.[name];
      const fields: Record<string, string> = {};
      if (order) {
        for (const key of order) {
          if (key in def.fields && def.fields[key] !== undefined) fields[key] = def.fields[key]!;
        }
        for (const key of Object.keys(def.fields)) {
          if (!(key in fields) && def.fields[key] !== undefined) fields[key] = def.fields[key]!;
        }
      } else {
        for (const [k, v] of Object.entries(def.fields)) fields[k] = v;
      }
      const entity: Record<string, unknown> = { fields };
      if (def.old_name) entity.old_name = def.old_name;
      if (def.features && def.features.length > 0) entity.features = def.features;
      if (def.permissions) entity.permissions = def.permissions;
      if (def.indexes && def.indexes.length > 0) entity.indexes = def.indexes;
      if (def.seed && def.seed.length > 0) entity.seed = def.seed;
      entitiesOut[name] = entity;
    }
    raw.entities = entitiesOut;
  }
  return stringify(raw, { indent: 2 });
}

const FIELD_FLAG_MODIFIERS = new Set(['required', 'unique', 'hidden', 'readonly', 'primary', 'optional', 'many', 'email', 'url', 'ipv4']);

export function serializeFieldDefinition(field: ParsedField): string {
  let typePart = field.type;
  if (field.type === 'relation' && field.target) {
    typePart = `relation(${field.target})`;
  } else if (field.type === 'enum' && field.target) {
    typePart = `enum(${field.target})`;
  } else if (field.isArray && field.type !== 'relation') {
    typePart = `array(${field.type})`;
  }
  const validationEntries = Object.entries(field.validations);
  if (validationEntries.length === 0) return typePart;
  const parts = validationEntries.map(([key, value]) => {
    if (FIELD_FLAG_MODIFIERS.has(key) && value === 'true') return key;
    return `${key}:${value}`;
  });
  return `${typePart} [${parts.join(', ')}]`;
}
