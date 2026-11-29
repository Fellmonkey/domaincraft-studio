import { describe, it, expect, vi } from 'vitest';
import { extractYamlFromReply, checkReply, hardErrors } from '@/lib/agent-import';
import type { DomainSchema } from '@/types/domain';

const state = vi.hoisted(() => ({
  ready: true,
  result: null as unknown,
}));

vi.mock('@/lib/wasm-loader', () => ({
  isWasmReady: () => state.ready,
  loadWasmValidator: () => Promise.resolve(true),
  getWasmVersion: () => null,
  wasmGenerateAvailable: () => false,
  wasmImportAvailable: () => false,
}));

vi.mock('@/lib/wasm-client', () => ({
  wasmValidate: () => state.result,
  wasmParseField: () => null,
  wasmParseDomain: () => null,
}));

const GOOD_YAML = 'project:\n  name: Shop\nentities:\n  Item:\n    fields:\n      id: uuid [primary]\n';

const current: DomainSchema = {
  project: { name: 'Shop' },
  entities: { Item: { fields: { id: 'uuid [primary]' } } },
};

describe('extractYamlFromReply', () => {
  it('extracts a single yaml fence', () => {
    const out = extractYamlFromReply('Here you go:\n```yaml\n' + GOOD_YAML + '```\nDone.');
    expect(out.ok).toBe(true);
    expect(out.source).toBe('fenced-yaml');
    expect(out.yamlText).toContain('name: Shop');
  });

  it('accepts yml label and CRLF input', () => {
    const out = extractYamlFromReply('```yml\r\n' + GOOD_YAML.replace(/\n/g, '\r\n') + '```');
    expect(out.ok).toBe(true);
    expect(out.yamlText).not.toContain('\r');
  });

  it('picks the best-scored block, ties go to the last', () => {
    const other = 'project:\n  name: Other\nentities: {}\n';
    const text =
      '```yaml\n' + other + '```\nsecond attempt:\n```yaml\n' + GOOD_YAML + '```';
    const out = extractYamlFromReply(text);
    expect(out.ok).toBe(true);
    expect(out.candidates).toBe(2);
    expect(out.yamlText).toContain('name: Shop');
  });

  it('accepts whole-text pure YAML', () => {
    const out = extractYamlFromReply(GOOD_YAML);
    expect(out.ok).toBe(true);
    expect(out.source).toBe('whole-text');
  });

  it('rejects prose without fences', () => {
    const out = extractYamlFromReply('I would add an Item entity with an id field.');
    expect(out.ok).toBe(false);
    expect(out.error).toContain('fence');
  });

  it('rejects empty text', () => {
    expect(extractYamlFromReply('   ').ok).toBe(false);
  });
});

describe('checkReply gating', () => {
  it('hard validation errors compute a diff but stay unacceptable', () => {
    state.ready = true;
    state.result = {
      errors: [{ entity: 'Item', field: 'id', message: 'bad id', warning: false }],
      parse: false,
    };
    const check = checkReply('```yaml\n' + GOOD_YAML + '```', current);
    expect(check.ok).toBe(true);
    expect(hardErrors(check.errors)).toHaveLength(1);
    expect(check.diff).toBeDefined();
  });

  it('warnings-only passes gating', () => {
    state.result = {
      errors: [{ entity: 'Item', message: 'heads up', warning: true }],
      parse: false,
    };
    const check = checkReply('```yaml\n' + GOOD_YAML + '```', current);
    expect(check.ok).toBe(true);
    expect(hardErrors(check.errors)).toHaveLength(0);
    expect(check.errors).toHaveLength(1);
  });

  it('wasm-unavailable is reported distinctly with no errors', () => {
    state.ready = false;
    const check = checkReply('```yaml\n' + GOOD_YAML + '```', current);
    expect(check.ok).toBe(true);
    expect(check.wasmUnavailable).toBe(true);
    expect(check.errors).toEqual([]);
    state.ready = true;
  });

  it('shape check rejects fragments without project/entities', () => {
    state.result = { errors: [], parse: false };
    const check = checkReply('```yaml\nfoo: bar\n```', current);
    expect(check.ok).toBe(false);
    expect(check.message).toContain('project.name');
  });
});
