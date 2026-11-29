import { describe, it, expect, vi } from 'vitest';
import { coerceSeedValue, formatSeedValue } from '@/lib/seed-values';
import type { ParsedField } from '@/types/domain';

vi.mock('@/lib/wasm-loader', () => ({
  isWasmReady: () => false,
  loadWasmValidator: () => Promise.resolve(false),
}));
vi.mock('@/lib/wasm-client', () => ({
  wasmParseField: () => null,
  wasmParseDomain: () => null,
  wasmValidate: () => null,
}));

const field = (partial: Partial<ParsedField>): ParsedField => ({
  name: 'f',
  type: 'string',
  validations: {},
  ...partial,
});

describe('coerceSeedValue', () => {
  it('keeps numeric-looking strings as strings for string fields', () => {
    expect(coerceSeedValue('00123', field({ type: 'string' }))).toBe('00123');
    expect(coerceSeedValue('true', field({ type: 'string' }))).toBe('true');
  });

  it('keeps enum members as verbatim strings', () => {
    expect(coerceSeedValue('true', field({ type: 'enum', target: 'Flag' }), ['true', 'false'])).toBe('true');
    expect(coerceSeedValue('42', field({ type: 'enum', target: 'N' }), ['42'])).toBe('42');
  });

  it('coerces booleans only for boolean fields', () => {
    expect(coerceSeedValue('true', field({ type: 'boolean' }))).toBe(true);
    expect(coerceSeedValue('yes', field({ type: 'boolean' }))).toBe('yes');
  });

  it('numbers for int/bigint stay strings beyond safe integers', () => {
    expect(coerceSeedValue('42', field({ type: 'int' }))).toBe(42);
    expect(coerceSeedValue('9007199254740993', field({ type: 'bigint' }))).toBe('9007199254740993');
    expect(coerceSeedValue('4.5', field({ type: 'float' }))).toBe(4.5);
  });

  it('parses json/jsonb text into objects when possible', () => {
    expect(coerceSeedValue('{"a":1}', field({ type: 'jsonb' }))).toEqual({ a: 1 });
    expect(coerceSeedValue('not json', field({ type: 'json' }))).toBe('not json');
  });

  it('unknown fields round-trip losslessly', () => {
    expect(coerceSeedValue('42', undefined)).toBe(42);
    expect(formatSeedValue({ a: 1 })).toBe('{"a":1}');
    expect(formatSeedValue([1, 2])).toBe('[1,2]');
    expect(formatSeedValue('plain')).toBe('plain');
    expect(formatSeedValue(42)).toBe('42');
  });
});
