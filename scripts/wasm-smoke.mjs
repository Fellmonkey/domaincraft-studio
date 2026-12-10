// Smoke test for the committed WASM validator pair in public/wasm/.
// Loads wasm_exec.js + validate.wasm in Node (stdlib only) and exercises the
// exports the Studio depends on. Run: node scripts/wasm-smoke.mjs
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const wasmDir = path.join(rootDir, 'public', 'wasm');
const execPath = path.join(wasmDir, 'wasm_exec.js');
const wasmPath = path.join(wasmDir, 'validate.wasm');

const failures = [];

function check(name, ok, detail = '') {
  console.log(`${ok ? 'ok' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures.push(name);
  return ok;
}

function timed(name, fn) {
  const start = performance.now();
  const result = fn();
  console.log(`time ${name} ${(performance.now() - start).toFixed(1)} ms`);
  return result;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
  if (!fs.existsSync(execPath)) throw new Error(`wasm_exec.js not found at ${execPath}`);
  if (!fs.existsSync(wasmPath)) throw new Error(`validate.wasm not found at ${wasmPath}`);

  // Go's Node example: host globals must be in place before wasm_exec.js
  // loads, otherwise it installs its browser stubs instead of Node's fs.
  globalThis.fs = fs;
  globalThis.path = path;

  const require = createRequire(import.meta.url);
  require(execPath);
  if (typeof globalThis.Go !== 'function') {
    throw new Error('wasm_exec.js did not define globalThis.Go');
  }

  const go = new globalThis.Go();
  const bytes = fs.readFileSync(wasmPath);
  const { instance } = await WebAssembly.instantiate(bytes, go.importObject);
  // go.run never returns by design: main() blocks on a channel after
  // installing the JS exports. Do not await it.
  go.run(instance);

  const deadline = Date.now() + 5000;
  while (typeof globalThis.goVersion !== 'function') {
    if (Date.now() >= deadline) {
      throw new Error('timed out after 5s waiting for globalThis.goVersion (WASM exports never installed)');
    }
    await sleep(10);
  }

  for (const name of ['goValidate', 'goGenerate', 'goSpecmeta']) {
    if (typeof globalThis[name] !== 'function') {
      throw new Error(`missing WASM export: ${name}`);
    }
  }

  const validYaml = `project:
  name: Smoke
entities:
  User:
    fields:
      id: uuid [primary]
      email: string [required, unique, email]
      password: string [required, hidden]
auth:
  type: jwt
  roles: [Admin, User]
  entity: User
`;

  const invalidYaml = `project:
  name: Smoke
entities:
  Widget:
    fields:
      id: notatype [primary]
`;

  const invalid = timed('goValidate(invalid)', () => JSON.parse(globalThis.goValidate(invalidYaml)));
  check(
    'goValidate invalid YAML returns errors',
    Array.isArray(invalid.errors) && invalid.errors.length > 0,
    invalid.errors?.map((e) => e.message).join('; ') || JSON.stringify(invalid),
  );

  const valid = timed('goValidate(valid)', () => JSON.parse(globalThis.goValidate(validYaml)));
  check(
    'goValidate valid YAML returns no errors',
    Array.isArray(valid.errors) && valid.errors.length === 0,
    valid.errors?.map((e) => e.message).join('; ') || 'errors: []',
  );

  const generated = timed('goGenerate(admin-alpine)', () =>
    JSON.parse(globalThis.goGenerate(validYaml, 'admin-alpine')),
  );
  check(
    'goGenerate admin-alpine returns files',
    Array.isArray(generated.files) && generated.files.length >= 1 && !generated.error,
    generated.error || `${generated.files?.length ?? 0} files`,
  );

  const specmeta = timed('goSpecmeta', () => JSON.parse(globalThis.goSpecmeta()));
  const specmetaKeys = specmeta && typeof specmeta === 'object' ? Object.keys(specmeta) : [];
  check(
    'goSpecmeta returns non-empty JSON',
    specmetaKeys.length > 0,
    `${specmetaKeys.length} keys: ${specmetaKeys.slice(0, 8).join(', ')}${specmetaKeys.length > 8 ? ', …' : ''}`,
  );

  const version = timed('goVersion', () => globalThis.goVersion());
  check('goVersion returns a string', typeof version === 'string' && version.length > 0, String(version));
}

try {
  await main();
} catch (err) {
  console.error(`FAIL  wasm-smoke — ${err instanceof Error ? err.message : String(err)}`);
  failures.push('wasm-smoke');
}

if (failures.length > 0) {
  console.error(`wasm-smoke FAILED (${failures.length} failure(s)): ${failures.join(', ')}`);
  process.exitCode = 1;
} else {
  console.log('wasm-smoke ok — all exports present and behaving');
}
