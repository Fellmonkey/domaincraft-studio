import { describe, it, expect, vi } from 'vitest';

const state = vi.hoisted(() => ({ ready: true, available: true }));

vi.mock('@/lib/wasm-loader', () => ({
  isWasmReady: () => state.ready,
  wasmGenerateAvailable: () => state.available,
  getWasmVersion: () => 'test',
  loadWasmValidator: () => Promise.resolve(true),
}));

import { wasmGenerate } from '@/lib/wasm-client';

function stubGoGenerate(impl: (yaml: string, bridge: string, pkgs?: string) => string) {
  (window as unknown as Record<string, unknown>).goGenerate = impl;
}

describe('wasmGenerate', () => {
  it('returns files on success', () => {
    state.ready = true;
    state.available = true;
    stubGoGenerate(() =>
      JSON.stringify({ files: [{ path: 'index.html', content: '<html>Bench</html>' }] }),
    );
    const result = wasmGenerate('project:\n  name: X\n', 'admin-alpine');
    expect(result).toEqual({ files: [{ path: 'index.html', content: '<html>Bench</html>' }], error: undefined });
  });

  it('surfaces generation errors (files: [] shape)', () => {
    stubGoGenerate(() => JSON.stringify({ files: [], error: 'validation failed with 1 error(s): bad' }));
    const result = wasmGenerate('bad', 'csharp-rest');
    expect(result!.error).toContain('validation failed');
    expect(result!.files).toEqual([]);
  });

  it('surfaces arg-contract errors (no files key)', () => {
    stubGoGenerate(() => JSON.stringify({ error: 'goGenerate: bridge required' }));
    const result = wasmGenerate('x', '');
    expect(result!.error).toBe('goGenerate: bridge required');
    expect(result!.files).toEqual([]);
  });

  it('drops malformed file entries instead of trusting the payload', () => {
    stubGoGenerate(() =>
      JSON.stringify({ files: [{ path: 'ok.txt', content: 'ok' }, { path: 42 }, null, { content: 'no path' }] }),
    );
    const result = wasmGenerate('x', 'admin-alpine');
    expect(result!.files).toEqual([{ path: 'ok.txt', content: 'ok' }]);
  });

  it('converts a malformed JSON payload into an error result, not a throw', () => {
    stubGoGenerate(() => 'not json');
    const result = wasmGenerate('x', 'admin-alpine');
    expect(result!.files).toEqual([]);
    expect(result!.error).toBeDefined();
  });

  it('passes packages JSON through when supplied', () => {
    let seen = '';
    stubGoGenerate((_yaml, _bridge, pkgs) => {
      seen = pkgs ?? '';
      return JSON.stringify({ files: [] });
    });
    wasmGenerate('x', 'csharp-rest', { ef_core: '10.0.0' });
    expect(JSON.parse(seen)).toEqual({ ef_core: '10.0.0' });
  });

  it('returns null when the WASM renderer is unavailable', () => {
    state.available = false;
    expect(wasmGenerate('x', 'admin-alpine')).toBeNull();
    state.available = true;
    state.ready = false;
    expect(wasmGenerate('x', 'admin-alpine')).toBeNull();
    state.ready = true;
  });
});
