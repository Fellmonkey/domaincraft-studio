import { describe, it, expect, vi } from 'vitest';

vi.mock('@/lib/wasm-loader', () => ({
  isWasmReady: () => false,
  loadWasmValidator: () => Promise.resolve(false),
  getWasmVersion: () => null,
}));
vi.mock('@/lib/wasm-client', () => ({
  wasmParseField: () => null,
  wasmParseDomain: () => null,
  wasmValidate: () => null,
}));

import { buildAgentPrompt, buildContextBundle } from '@/lib/agent-prompt';
import { SPECMETA } from '@/lib/specmeta';
import type { DomainSchema } from '@/types/domain';

const YAML = 'project:\n  name: Shop\nentities:\n  Item:\n    fields:\n      id: uuid [primary]\n';

const schema: DomainSchema = {
  project: { name: 'Shop' },
  database: 'postgresql',
  auth: { type: 'jwt', roles: ['Admin'], entity: 'Item' },
  entities: {
    Item: {
      fields: { id: 'uuid [primary]' },
      permissions: { read: ['*'] },
    },
  },
};

describe('buildAgentPrompt', () => {
  it('contains every core field type and the yaml verbatim in a 4-backtick fence', () => {
    const prompt = buildAgentPrompt(YAML);
    for (const t of SPECMETA.primitiveFieldTypes) {
      expect(prompt).toContain(t);
    }
    expect(prompt).toContain('````yaml\n' + YAML.trim() + '\n````');
    expect(prompt).toContain('exactly ONE');
    expect(prompt).toContain('old_name');
  });

  it('interpolates features, databases, api styles and auth types', () => {
    const prompt = buildAgentPrompt(YAML);
    for (const f of SPECMETA.features) expect(prompt).toContain(f);
    for (const db of SPECMETA.databases) expect(prompt).toContain(db);
    for (const a of SPECMETA.authTypes) expect(prompt).toContain(a);
  });
});

describe('buildContextBundle', () => {
  it('contains endpoints with access decisions and the yaml', () => {
    const bundle = buildContextBundle(schema, YAML);
    expect(bundle).toContain('Item:');
    expect(bundle).toContain('api/items');
    expect(bundle).toContain('Public');
    expect(bundle).toContain('````yaml');
    expect(bundle).toContain('name: Shop');
  });
});
