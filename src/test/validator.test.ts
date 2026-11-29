import { describe, it, expect, vi } from 'vitest';
import { validateYamlText, validateDomainSchema } from '@/lib/validator';

const state = vi.hoisted(() => ({
  result: null as unknown,
}));

vi.mock('@/lib/wasm-loader', () => ({
  isWasmReady: () => true,
  loadWasmValidator: () => Promise.resolve(true),
  getWasmVersion: () => null,
}));

vi.mock('@/lib/wasm-client', () => ({
  wasmValidate: () => state.result,
  wasmParseField: () => null,
  wasmParseDomain: () => null,
}));

vi.mock('@/lib/yaml-parser', () => ({
  serializeDomainYaml: () => 'project:\n  name: X\nentities: {}\n',
}));

describe('validateYamlText', () => {
  it('maps parse failures to a <schema> hard error', () => {
    state.result = { errors: [{ message: 'yaml: line 3: bad', warning: false }], parse: true };
    expect(validateYamlText('broken: [')).toEqual([
      { path: '<schema>', message: 'yaml: line 3: bad', warning: false },
    ]);
  });

  it('maps entity/field errors to entity paths', () => {
    state.result = {
      errors: [
        { entity: 'Product', field: 'title', message: 'too short', warning: false },
        { entity: 'User', message: 'no auth fields', warning: true },
      ],
      parse: false,
    };
    expect(validateYamlText('whatever')).toEqual([
      { path: 'entities.Product.fields.title', message: 'too short', warning: false },
      { path: 'entities.User', message: 'no auth fields', warning: true },
    ]);
  });

  it('validateDomainSchema delegates through the serializer', () => {
    state.result = { errors: [], parse: false };
    expect(validateDomainSchema({ project: { name: 'X' }, entities: {} })).toEqual([]);
  });
});
