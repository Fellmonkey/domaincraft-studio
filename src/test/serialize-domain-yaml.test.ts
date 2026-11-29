import { describe, it, expect, vi } from 'vitest';
import { serializeDomainYaml } from '@/lib/yaml-parser';
import type { DomainSchema } from '@/types/domain';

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

const base = (): DomainSchema => ({
  project: { name: 'Shop' },
  entities: { Item: { fields: { id: 'uuid [primary]' } } },
});

describe('serializeDomainYaml phantom defaults', () => {
  it('omits sections that exactly equal parser-materialized defaults', () => {
    const schema = base();
    schema.project.deploy = { domain: 'localhost', port: 8080 };
    schema.project.versioning = { enabled: true, default_version: '1.0' };
    schema.project.rate_limit = { enabled: true, policy: 'fixed', permit_limit: 100, window_seconds: 60 };
    schema.project.pagination = { default_page_size: 20, max_page_size: 200 };
    const yaml = serializeDomainYaml(schema);
    expect(yaml).not.toContain('deploy');
    expect(yaml).not.toContain('versioning');
    expect(yaml).not.toContain('rate_limit');
    expect(yaml).not.toContain('pagination');
  });

  it('keeps non-default sections whole', () => {
    const schema = base();
    schema.project.deploy = { domain: 'localhost', port: 8088 };
    schema.project.versioning = { enabled: false, default_version: '1.0' };
    schema.project.rate_limit = { enabled: true, policy: 'fixed', permit_limit: 0, window_seconds: 60 };
    const yaml = serializeDomainYaml(schema);
    expect(yaml).toContain('port: 8088');
    expect(yaml).toContain('enabled: false');
    expect(yaml).toContain('permit_limit: 0');
  });

  it('keeps subset sections (no field-wise stripping)', () => {
    const schema = base();
    schema.project.versioning = { default_version: '1.0' };
    schema.project.deploy = { port: 8080 };
    const yaml = serializeDomainYaml(schema);
    expect(yaml).toContain('default_version');
    expect(yaml).toContain('port: 8080');
  });

  it('does not mutate the input schema', () => {
    const schema = base();
    schema.project.deploy = { domain: 'localhost', port: 8080 };
    serializeDomainYaml(schema);
    expect(schema.project.deploy).toEqual({ domain: 'localhost', port: 8080 });
  });
});
