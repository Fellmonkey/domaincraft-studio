import { describe, it, expect } from 'vitest';
import { pruneValidationsOnTypeChange, toggleFormatValidator } from '@/lib/field-def-helpers';

const STRINGS = ['string', 'text'];
const NUMERICS = ['int', 'bigint', 'float', 'decimal'];

describe('pruneValidationsOnTypeChange', () => {
  it('keeps min/max when switching string -> int (bounds stay valid)', () => {
    const out = pruneValidationsOnTypeChange({ min: '2', max: '50', email: 'true', gte: '0' }, 'int', STRINGS, NUMERICS);
    expect(out).toEqual({ min: '2', max: '50', gte: '0' });
  });

  it('drops min/max/format/regex when switching to boolean', () => {
    const out = pruneValidationsOnTypeChange({ min: '2', email: 'true', regex: '^a$' }, 'boolean', STRINGS, NUMERICS);
    expect(out).toEqual({});
  });

  it('drops many/on_delete when leaving relation', () => {
    const out = pruneValidationsOnTypeChange({ many: 'true', on_delete: 'cascade', required: 'true' }, 'string', STRINGS, NUMERICS);
    expect(out).toEqual({ required: 'true' });
  });

  it('keeps numeric bounds when switching int -> string', () => {
    const out = pruneValidationsOnTypeChange({ gte: '0', min: '1' }, 'string', STRINGS, NUMERICS);
    expect(out).toEqual({ min: '1' });
  });
});

describe('toggleFormatValidator', () => {
  it('toggling one flag preserves siblings loaded from the model', () => {
    const once = toggleFormatValidator({ email: 'true', url: 'true' }, 'ipv4');
    expect(once).toEqual({ email: 'true', url: 'true', ipv4: 'true' });
    const off = toggleFormatValidator(once, 'email');
    expect(off).toEqual({ url: 'true', ipv4: 'true' });
  });

  it('does not mutate the input validations object', () => {
    const input = { email: 'true' };
    toggleFormatValidator(input, 'url');
    expect(input).toEqual({ email: 'true' });
  });
});
