# DomainCraft Studio — Architecture

How the pieces fit together. File paths are the grounding; line-level detail lives in the code.

## 1. WASM Pipeline

The Go core (`DomainCraft/cmd/wasm-validator`) is compiled to WebAssembly and does all parsing, validation, and generation in the browser:

- **Loader** (`src/lib/wasm-loader.ts`): shared in-flight promise (StrictMode double-mount cannot skip specmeta), `WebAssembly.instantiateStreaming`, loaded from `${import.meta.env.BASE_URL}wasm/`. Feature-detect exports, never version-sniff.
- **Boot gate** (`src/App.tsx`): the app shows a splash until WASM reports ready, so restores run against a parsed schema and `fieldOrder` survives.
- **Exports**: `goValidate`, `goParseField`, `goParseDomain`, `goGenerate`, `goImportPrisma`, `goSpecmeta`, `goVersion`. TypeScript wrappers in `src/lib/wasm-client.ts` shape-validate every payload before use.
- **Degraded modes** (no WASM): parsing falls back to a TypeScript implementation (`src/lib/yaml-parser-fallback.ts`, parity-pinned by `src/test/wasm-fallback-parity.test.ts`); validation is skipped (empty error list, `src/lib/validator.ts`); vocabulary falls back to a frozen baseline (`src/lib/specmeta.ts`). Generation and Prisma import are unavailable outright.

## 2. Store Sync Model

Single source of truth: `src/stores/domain-store.ts` holds `schema`, `yamlText`, and `fieldOrder`.

- **Editor → store**: Monaco is uncontrolled (`defaultValue` + imperative sync). Typing sets `yamlPendingSync` and debounces `syncFromYaml` by 500 ms. External changes are pushed into the editor with echo suppression (the echoed `onChange` is recognized and ignored) and view-state preservation.
- **Flush points**: GUI mutations flush pending editor text first (never apply on top of a stale schema); editor unmount flushes instead of dropping; every export/generate/share/autosave read goes through `exportYamlText`, which flushes and serializes the freshest state.
- **Store → editor**: GUI mutations serialize to YAML after a 200 ms debounce; editor typing cancels the pending serialize.
- **No-op syncs**: `syncFromYaml` compares canonically (normalized for parser-materialized defaults) — echo syncs and parse round-trips of identical content are no-ops: no history push, no `schemaVersion` bump.

## 3. Boot Restore + Autosave

Precedence on load: **share hash > autosave > starter picker** (`src/App.tsx`).

- Autosave debounces 500 ms and writes only text that parses; one delayed retry on quota errors.
- The save decision compares against the actual storage content, not just in-memory marks: if the stored text parses to the same schema, it is kept verbatim (comments and key order survive reload) and only the saved-marks are updated.
- Corrupt or foreign autosave entries never break boot (`src/lib/persistence.ts`).

## 4. Undo History

Snapshots of `{schema, fieldOrder}` (structured clone), cap 100.

- Per-source coalescing: same-source pushes within 800 ms collapse; cross-source pushes (`gui` / `yaml` / `external`) never coalesce.
- Undo/redo clears pending YAML timers, drops dangling selections, and bumps `historyEpoch` — debounced field writes captured the old epoch and abort instead of landing stale values after an undo.
- `applyExternalYaml` (agent/file import) pushes history, so imports are undoable; `restoreFromYaml` (boot/share/snapshot restore) clears it.
- Ctrl+Z inside Monaco and native text inputs stays native (theirs); the global handler ignores key repeat.

## 5. Snapshot Safety Model

Named snapshots (`src/lib/snapshots.ts`): one localStorage blob, atomic-ish writes, caps of 50 snapshots / 256 Ki chars each / 80-char names. Origins: `manual`, `pre-import`, `pre-restore`, `pre-file-import`.

- At the cap, only safety snapshots may be evicted (oldest first); manual snapshots are never evicted silently.
- Quota failures leave the previous blob intact.
- Safety snapshots are created before every agent accept, Prisma apply, file import, and snapshot restore — every destructive path is reversible.

## 6. Simulator Determinism

`src/lib/simulator/` is a pure function of the schema — no network, no clocks:

- Mock rows: topological FK order, 2 rows per entity (your seed entries win and are completed), seeded UUID counter, defaults and bound clamps applied; `hidden`/`password` fields are never projected.
- Permission verdicts mirror bridge semantics (explicit roles, auth-PK / FK-to-auth / `createdBy` owner conventions, `@Owner` row scoping) and are shown side by side with the TypeScript client's `can()` matrix; divergence is flagged, including for write operations.
- The `path:op:value` filter grammar enforces per-type operator sets at compile time (`filter.ts`), with one-hop relation paths and JSON roots.

## 7. Agent Loop Safety

- Prompt/context builders read vocabulary from the live `SPECMETA`, so prompts cannot drift from the validator (`src/lib/agent-prompt.ts`).
- Import pipeline (`src/lib/agent-import.ts`): fenced-YAML extraction only (never slices YAML out of prose; replies capped at 512 Ki chars), strict shape pre-check, then **WASM validation of the raw text**. Hard errors block accept; the accept button is gated on the checked `schemaVersion` still being current. The only bypass is an explicit checkbox shown when WASM is unavailable.
- A structured diff is computed before accept; accept applies through the undoable `applyExternalYaml` after a safety snapshot.
- **Asymmetry, stated plainly**: the Prisma paste-import path converts via `goImportPrisma` and applies after a safety snapshot, without the validator gate or diff preview. Lossy conversions are warned in the panel.

## 8. Generation Preview

- In-browser rendering via `goGenerate` (`RenderMemory` in the core): no network, no filesystem. Package versions are caller-supplied; the Studio passes none, so C# projects use the core's pinned fallback set (the panel banners this and offers the CLI equivalent, which resolves latest).
- Only bridge IDs that resolve inside the embedded tree are offered (`src/lib/bridge-options.ts`); addons and the admin flag travel as generation options JSON.
- First render costs ~1 s synchronous WASM work — generation runs on explicit click only, with a spinner and a dimmed stale preview while busy.
- Downloads use a hand-rolled store-only ZIP writer (`src/lib/zip.ts`, CRC32, no compression library). A stale badge tracks `schemaVersion` drift after generation.
