import { isWasmReady } from './wasm-loader';
import { wasmValidate } from './wasm-client';
import type { DomainSchema } from '@/types/domain';
import { serializeDomainYaml } from './yaml-parser';

export interface ValidationError {
  path: string;
  message: string;
  warning: boolean;
}

function mapWasmErrors(yamlText: string): ValidationError[] | null {
  try {
    const result = wasmValidate(yamlText);
    if (!result) return null;
    return result.errors.map((e) => ({
      path: e.entity
        ? e.field
          ? `entities.${e.entity}.fields.${e.field}`
          : `entities.${e.entity}`
        : '<schema>',
      message: e.message,
      warning: e.warning ?? false,
    }));
  } catch (e) {
    console.error('WASM validation error:', e);
    return null;
  }
}

// Validates the schema's serialized form (GUI-sourced state).
export function validateDomainSchema(schema: DomainSchema): ValidationError[] {
  if (!isWasmReady()) return [];
  return mapWasmErrors(serializeDomainYaml(schema)) ?? [];
}

// Validates raw editor text: surface syntax errors and strict-key errors
// exactly as typed, instead of validating a re-serialized stale schema
// (which made broken YAML look valid while typing).
export function validateYamlText(yamlText: string): ValidationError[] {
  if (!isWasmReady()) return [];
  return mapWasmErrors(yamlText) ?? [];
}
