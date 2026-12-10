# DomainCraft Studio

**DomainCraft Studio — a visual editor for `domain.yaml`. You design the domain model once on a canvas; the YAML, validation, API surface, and generated code all come from that one model.**

Part of [DomainCraft](https://github.com/DomainCraft/DomainCraft): the same Go core that parses and validates `domain.yaml` on the CLI runs in your browser as WebAssembly, so the editor, the validator, and the code generator cannot drift apart.

## Quick Start

### Use Online

Open **[DomainCraft Studio](https://fellmonkey.github.io/domaincraft-studio/)** in your browser — no installation, no account. Your model autosaves to `localStorage` and survives reloads.

### Run Locally

```bash
git clone https://github.com/Fellmonkey/domaincraft-studio.git
cd domaincraft-studio
npm install
npm run dev
```

Open http://127.0.0.1:5173/domaincraft-studio/ (the `/domaincraft-studio/` suffix is the configured base path; override with `BASE_PATH`).

## Features

### Model & Canvas

- Drag-and-drop entity diagram with crow's-foot relation notation, FK labels on edges, and handles that follow the layout direction (TB/LR)
- Neighbor highlighting: selecting an entity lights its relations and dims the rest
- Auto-layout (dagre) and named diagram views — saved subsets of entities + neighbors, persisted locally
- Full keyboard operation: Enter/Space selects, arrows pan, `+`/`-` zoom (clamped 0.2–2.5), `0` fits the graph
- Entity inspector with sticky header: field/relation/index/seed counts, active feature icons, dirty/saved state; tabs carry count badges

### Editor & Validation

- Monaco YAML editor with IntelliSense for `domain.yaml`: completions for keys, field types, modifiers, relation targets and enum values, plus hover documentation
- Four view modes: graph, code, split, and API surface
- Validation by the Go core in WASM, re-run 500 ms after the last edit. Clicking an error jumps to the entity/field/line and marks it in the editor
- Honest degradation: without WASM, parsing falls back to a TypeScript implementation, but validation is skipped (empty error list) and the vocabulary falls back to a frozen baseline. The toolbar shows the WASM version when loaded

Sync points, stated plainly: YAML edits reach the canvas after 500 ms, GUI edits serialize back to YAML after 200 ms, validation follows 500 ms behind.

### Inspector & Settings

- Fields with types, relations, enums, validations, defaults, `on_delete`, and data-preserving renames (`old_name` hints)
- Indexes (including inline editing), seed data, and a permission matrix over a shared role registry (`*` public, `@Owner`, `@Tenant`)
- Six entity features from the core specmeta: `audit`, `audit_log`, `soft_delete`, `optimistic_lock`, `event_sourced`, `cacheable` — injected fields are listed, never edited inline
- Project settings for auth, cache, CORS, rate limiting, versioning, pagination, infrastructure, and deploy, grouped under collapsible sections with one-line summaries

### Contract Preview & Simulator

- API surface table derived from the model: endpoints, access kinds, auth rows
- Simulator with deterministic mock rows generated from your seed logic — 2 rows per entity (your seed rows win), seeded UUIDs, no network. Permission verdicts (200/401/403), `path:op:value` filters with relation hops, search, sort, pagination, and side-by-side divergence against the TypeScript client's `can()` matrix
- Exports: Markdown data dictionary, Mermaid ER diagram, and a combined export-pack zip

### Generate Preview

- Renders a full project in the browser via the WASM `goGenerate` renderer — file tree, per-file preview (capped at 200,000 chars per file), zip download
- Five bridges: C# REST API, React client, TypeScript client, Admin panel, Appwrite schema; addons (e.g. Dapr) and the optional admin panel are passed as generation options
- C# package versions in the browser come from a pinned fallback set and may lag NuGet; the panel says so and offers the equivalent CLI command, which resolves latest
- A stale badge appears when the model changed after generation

### Agent Loop

- Copy a task prompt or a full context bundle built from the live core vocabulary, paste the agent's reply back: fenced YAML is extracted, validated by the WASM validator on the raw text, and shown as a structured diff before you accept
- Hard validation errors block accept; a safety snapshot is saved before every apply, and the import is undoable
- Prisma schemas can be pasted too: converted by the core importer with lossy-conversion warnings (this path takes a safety snapshot but no validator gate or diff preview — the limits are visible in the panel)

### Snapshots, Undo, Sharing

- Named snapshots in `localStorage`: max 50, ≤256 Ki chars each, names ≤80 chars; compare any two sides, restore with inline confirmation. Safety snapshots are created automatically before agent imports, file imports, and restores
- Undo/redo with history capped at 100; bursts from one source within 800 ms coalesce. Monaco keeps its own undo — Ctrl+Z inside the editor and text fields stays native
- Share links: the model compressed into `#s=` (deflate + base64url, needs a secure context). Restore precedence on load: share link > autosave > starter picker
- Starter scenarios (`shop`, `saas`, `crm`, `blog`) come from the core specmeta payload; when WASM is unavailable only a blank model is offered

### Shell

- Dark mode by default, applied before first paint, persisted across reloads; `prefers-reduced-motion` disables movement while keeping opacity/color feedback
- Panels become overlays under 1024 px; on desktop both sidebars slide smoothly (300 ms)
- No backend, no telemetry: everything runs locally in the browser

## Usage Essentials

1. **Create entities** with `+` in the Explorer, or jump anywhere with Ctrl+K entity search.
2. **Fields tab**: add a field, then set type, validations, relation target, and `on_delete` in the grouped editor.
3. **Permissions tab**: add roles (from `auth.roles`, plus `*` and `@Owner`); they are shared across entities.
4. **Generate tab** (toolbar): pick a bridge, press Generate, browse the tree, download the zip.
5. **Agent tab** (toolbar): copy the prompt, paste the reply, check, accept.

## Tech Stack

| Layer | Technology |
|-------|------------|
| Framework | React 19 + Vite 8 + TypeScript |
| Canvas | React Flow 12 + dagre auto-layout |
| Code Editor | Monaco (`@monaco-editor/react`) with custom IntelliSense |
| State | Zustand — domain store, canvas store, UI store |
| YAML | `yaml` package (fallback parser); Go core via WASM for the real parse |
| Styling | Tailwind CSS v4, CSS-first config |
| WASM (Go core) | `goValidate`, `goParseField`, `goParseDomain`, `goGenerate`, `goImportPrisma`, `goSpecmeta`, `goVersion` |
| ZIP | Hand-rolled store-only writer (no compression library), <4 GB / <65,535 files |
| Testing | Vitest (221 tests) + `tsc` + ESLint in CI |
| Icons | Lucide React |

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for development setup, project structure, conventions, and the WASM integration notes. See [docs/architecture.md](docs/architecture.md) for how the pieces fit together: the WASM pipeline, the store sync model, the snapshot safety model, simulator determinism, and the agent-loop gate.

## License

MIT. Part of the [DomainCraft](https://github.com/DomainCraft/DomainCraft) project.
