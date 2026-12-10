// Bundle budget gate (stdlib only). Run after `npm run build`:
//   node scripts/check-bundle-size.mjs
// Fails when the JS in dist/assets/ exceeds the gzip budget; warns (without
// failing) when the WASM validator binary grows past its size ceiling.
import fs from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

const TOTAL_LIMIT = 300 * 1024;
const CHUNK_LIMIT = 200 * 1024;
const WASM_WARN_LIMIT = 12 * 1024 * 1024;

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const assetsDir = path.join(rootDir, 'dist', 'assets');
const wasmPath = path.join(rootDir, 'public', 'wasm', 'validate.wasm');

const kb = (bytes) => `${(bytes / 1024).toFixed(1)} KB`;

function fail(message) {
  console.error(`FAIL  ${message}`);
  process.exitCode = 1;
}

if (!fs.existsSync(assetsDir)) {
  fail(`dist/assets not found at ${assetsDir} — run \`npm run build\` first`);
  process.exit();
}

const files = fs
  .readdirSync(assetsDir)
  .filter((name) => name.endsWith('.js'))
  .map((name) => {
    const full = path.join(assetsDir, name);
    const raw = fs.readFileSync(full);
    return { name, raw: raw.length, gzip: gzipSync(raw).length };
  })
  .sort((a, b) => b.gzip - a.gzip);

if (files.length === 0) {
  fail(`no *.js files in ${assetsDir} — run \`npm run build\` first`);
  process.exit();
}

const totalGzip = files.reduce((sum, f) => sum + f.gzip, 0);
const totalRaw = files.reduce((sum, f) => sum + f.raw, 0);
const maxGzip = files[0].gzip;

console.log('dist/assets bundle (gzip):');
console.log(`${'file'.padEnd(44)} ${'raw'.padStart(10)} ${'gzip'.padStart(10)}`);
for (const f of files) {
  console.log(`${f.name.padEnd(44)} ${kb(f.raw).padStart(10)} ${kb(f.gzip).padStart(10)}`);
}
console.log(`${'TOTAL'.padEnd(44)} ${kb(totalRaw).padStart(10)} ${kb(totalGzip).padStart(10)}`);
console.log(`budget: total <= ${kb(TOTAL_LIMIT)} gzip, single chunk <= ${kb(CHUNK_LIMIT)} gzip`);

if (totalGzip > TOTAL_LIMIT) {
  fail(`total gzip ${kb(totalGzip)} exceeds budget ${kb(TOTAL_LIMIT)}`);
}
if (maxGzip > CHUNK_LIMIT) {
  fail(`largest chunk ${files[0].name} gzip ${kb(maxGzip)} exceeds budget ${kb(CHUNK_LIMIT)}`);
}
if (process.exitCode !== 1) {
  console.log(`ok  bundle within budget (total ${kb(totalGzip)} / largest ${kb(maxGzip)})`);
}

if (fs.existsSync(wasmPath)) {
  const wasmSize = fs.statSync(wasmPath).size;
  console.log(`public/wasm/validate.wasm raw ${kb(wasmSize)} (warn above ${kb(WASM_WARN_LIMIT)})`);
  if (wasmSize > WASM_WARN_LIMIT) {
    console.log(
      `::warning::validate.wasm is ${kb(wasmSize)}, above the ${kb(WASM_WARN_LIMIT)} warning threshold`,
    );
  }
} else {
  console.log('::warning::public/wasm/validate.wasm not found — bundle check covered JS only');
}
