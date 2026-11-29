import { isWasmReady, wasmGenerateAvailable, wasmImportAvailable } from './wasm-loader';

export interface WasmParsedField {
  Name: string;
  Type: string;
  TargetEntity?: string;
  TargetType?: string;
  IsPrimary: boolean;
  IsOptional: boolean;
  IsUnique: boolean;
  IsHidden: boolean;
  IsReadonly: boolean;
  IsRequired: boolean;
  IsMany: boolean;
  OnDelete?: string;
  OldName?: string;
  Validations: Record<string, string>;
  DefaultValue?: string;
  DefaultIsFunc: boolean;
}

export interface WasmValidationResult {
  errors: Array<{
    entity?: string;
    field?: string;
    message: string;
    warning?: boolean;
  }>;
  parse: boolean;
}

export interface WasmRawEntity {
  old_name?: string;
  features?: string[];
  fields: Record<string, string>;
  fieldOrder?: string[];
  indexes?: Array<{
    fields: string[];
    type?: string;
    sort?: string[];
    unique?: boolean;
  }>;
  permissions?: {
    read?: string[];
    create?: string[];
    update?: string[];
    delete?: string[];
  };
  seed?: Record<string, unknown>[];
}

export interface WasmRawSchema {
  project: {
    name: string;
    description?: string;
    version?: string;
    platform?: string;
    multi_tenancy?: { enabled: boolean; mode?: string };
    cache?: { enabled: boolean; provider?: string; connection_string?: string; ttl_seconds?: number };
    cors?: { enabled: boolean; origins?: string[] };
    deploy?: { domain?: string; port?: number };
  };
  database?: string;
  auth?: {
    type: string;
    entity?: string;
    roles?: string[];
    endpoints?: { login?: boolean; register?: boolean; me?: boolean; setup?: boolean };
  };
  apiStyle?: string;
  entities: Record<string, WasmRawEntity>;
  enums?: Record<string, string[]>;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function wasmCall<T>(fn: ((def: string, name?: string) => string) | undefined, args: unknown[]): T | null {
  if (!isWasmReady() || !fn) return null;
  try {
    const raw = fn(...args as [string, ...string[]]);
    const result = JSON.parse(raw);
    if (result.error) {
      console.error('WASM error:', result.error);
      return null;
    }
    if (result === null || result === undefined) {
      console.error('WASM returned null/undefined');
      return null;
    }
    return result as T;
  } catch (e) {
    console.error('WASM call failed:', e);
    return null;
  }
}

function validateWasmParsedField(result: Record<string, unknown>): WasmParsedField | null {
  if (typeof result.Type !== 'string') {
    console.error('WASM goParseField: Type is not string:', result);
    return null;
  }
  if (result.Validations !== undefined && !isRecord(result.Validations)) {
    console.error('WASM goParseField: Validations is not a record:', result);
    return null;
  }
  if (typeof result.IsPrimary !== 'boolean') {
    console.error('WASM goParseField: IsPrimary is not boolean:', result);
    return null;
  }
  if (typeof result.IsOptional !== 'boolean') {
    console.error('WASM goParseField: IsOptional is not boolean:', result);
    return null;
  }
  return {
    Name: typeof result.Name === 'string' ? result.Name : '',
    Type: result.Type as string,
    TargetEntity: typeof result.TargetEntity === 'string' ? result.TargetEntity : undefined,
    TargetType: typeof result.TargetType === 'string' ? result.TargetType : undefined,
    IsPrimary: result.IsPrimary as boolean,
    IsOptional: result.IsOptional as boolean,
    IsUnique: typeof result.IsUnique === 'boolean' ? result.IsUnique : false,
    IsHidden: typeof result.IsHidden === 'boolean' ? result.IsHidden : false,
    IsReadonly: typeof result.IsReadonly === 'boolean' ? result.IsReadonly : false,
    IsRequired: typeof result.IsRequired === 'boolean' ? result.IsRequired : false,
    IsMany: typeof result.IsMany === 'boolean' ? result.IsMany : false,
    OnDelete: typeof result.OnDelete === 'string' ? result.OnDelete : undefined,
    OldName: typeof result.OldName === 'string' ? result.OldName : undefined,
    Validations: isRecord(result.Validations) ? result.Validations as Record<string, string> : {},
    DefaultValue: typeof result.DefaultValue === 'string' ? result.DefaultValue : undefined,
    DefaultIsFunc: typeof result.DefaultIsFunc === 'boolean' ? result.DefaultIsFunc : false,
  };
}

function validateWasmAuthEndpoints(raw: unknown): NonNullable<WasmRawSchema['auth']>['endpoints'] | undefined {
  if (!isRecord(raw)) return undefined;
  const endpoints: NonNullable<NonNullable<WasmRawSchema['auth']>['endpoints']> = {};
  if (typeof raw.login === 'boolean') endpoints.login = raw.login;
  if (typeof raw.register === 'boolean') endpoints.register = raw.register;
  if (typeof raw.me === 'boolean') endpoints.me = raw.me;
  if (typeof raw.setup === 'boolean') endpoints.setup = raw.setup;
  return Object.keys(endpoints).length > 0 ? endpoints : undefined;
}

export function wasmParseField(fieldDef: string, fieldName?: string): WasmParsedField | null {
  const result = wasmCall<Record<string, unknown>>(window.goParseField, [fieldDef, fieldName ?? '']);
  if (!result) return null;
  return validateWasmParsedField(result);
}

export function wasmParseDomain(yamlText: string): WasmRawSchema | null {
  const result = wasmCall<Record<string, unknown>>(window.goParseDomain, [yamlText]);
  if (!result) return null;
  if (!isRecord(result.project) || !isRecord(result.entities)) {
    console.error('WASM goParseDomain: missing project or entities:', result);
    return null;
  }
  if (typeof result.project.name !== 'string') {
    console.error('WASM goParseDomain: project.name is not a string:', result);
    return null;
  }
  return {
    project: result.project as WasmRawSchema['project'],
    database: typeof result.database === 'string' ? result.database : undefined,
    auth: isRecord(result.auth) ? {
      type: typeof result.auth.type === 'string' ? result.auth.type : 'none',
      entity: typeof result.auth.entity === 'string' ? result.auth.entity : undefined,
      roles: Array.isArray(result.auth.roles) ? result.auth.roles as string[] : undefined,
      endpoints: validateWasmAuthEndpoints(result.auth.endpoints),
    } : undefined,
    apiStyle: typeof result.apiStyle === 'string' ? result.apiStyle : undefined,
    entities: result.entities as Record<string, WasmRawEntity>,
    enums: isRecord(result.enums) ? result.enums as Record<string, string[]> : undefined,
  };
}

export function wasmValidate(yamlText: string): WasmValidationResult | null {
  const result = wasmCall<Record<string, unknown>>(window.goValidate, [yamlText]);
  if (!result) return null;
  if (!Array.isArray(result.errors)) {
    console.error('WASM goValidate: errors is not an array:', result);
    return null;
  }
  const errors = result.errors as unknown[];
  for (const err of errors) {
    if (!isRecord(err) || typeof err.message !== 'string') {
      console.error('WASM goValidate: invalid error entry:', err);
      return null;
    }
  }
  return {
    errors: (result.errors as Array<Record<string, unknown>>).map((e) => ({
      entity: typeof e.entity === 'string' ? e.entity : undefined,
      field: typeof e.field === 'string' ? e.field : undefined,
      message: e.message as string,
      warning: typeof e.warning === 'boolean' ? e.warning : undefined,
    })),
    parse: typeof result.parse === 'boolean' ? result.parse : true,
  };
}

export interface GeneratedFile {
  path: string;
  content: string;
}

export interface WasmGenerateResult {
  files: GeneratedFile[];
  error?: string;
  warnings?: string[];
}

export interface WasmGenerateOptions {
  addons?: string[];
  admin?: string;
}

// Renders the model through the embedded bridges entirely in-browser.
// Dedicated wrapper (not wasmCall): generation errors are user-facing text
// that must surface verbatim, and the arg-contract error shape omits `files`.
// Returns null only when the WASM renderer is unavailable.
export function wasmGenerate(
  yamlText: string,
  bridgeRef: string,
  packages?: Record<string, string>,
  options?: WasmGenerateOptions,
): WasmGenerateResult | null {
  if (!isWasmReady() || !wasmGenerateAvailable()) return null;
  try {
    const raw = window.goGenerate!(
      yamlText,
      bridgeRef,
      packages ? JSON.stringify(packages) : '',
      options ? JSON.stringify(options) : '',
    );
    const result: unknown = JSON.parse(raw);
    if (!isRecord(result)) return { files: [], error: 'WASM generation returned a malformed result' };
    const error = typeof result.error === 'string' ? result.error : undefined;
    const warnings = Array.isArray(result.warnings)
      ? result.warnings.filter((w): w is string => typeof w === 'string')
      : undefined;
    const rawFiles = Array.isArray(result.files) ? result.files : [];
    const files: GeneratedFile[] = [];
    for (const f of rawFiles) {
      if (isRecord(f) && typeof f.path === 'string' && typeof f.content === 'string') {
        files.push({ path: f.path, content: f.content });
      }
    }
    return { files, error, warnings };
  } catch (e) {
    console.error('WASM generation failed:', e);
    return { files: [], error: e instanceof Error ? e.message : 'WASM generation failed' };
  }
}

export interface WasmImportResult {
  yaml?: string;
  warnings: string[];
  error?: string;
}

// Converts a Prisma schema via the core importer (goImportPrisma). Returns
// null only when the WASM export is unavailable (degraded build).
export function wasmImportPrisma(prismaText: string, projectName: string): WasmImportResult | null {
  if (!isWasmReady() || !wasmImportAvailable()) return null;
  try {
    const raw = window.goImportPrisma!(prismaText, projectName);
    const result: unknown = JSON.parse(raw);
    if (!isRecord(result)) return { warnings: [], error: 'WASM import returned a malformed result' };
    return {
      yaml: typeof result.yaml === 'string' ? result.yaml : undefined,
      warnings: Array.isArray(result.warnings)
        ? result.warnings.filter((w): w is string => typeof w === 'string')
        : [],
      error: typeof result.error === 'string' ? result.error : undefined,
    };
  } catch (e) {
    console.error('WASM Prisma import failed:', e);
    return { warnings: [], error: e instanceof Error ? e.message : 'WASM Prisma import failed' };
  }
}
