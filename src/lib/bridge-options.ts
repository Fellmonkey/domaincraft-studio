// Curated bridge list for the Studio generate panel. Only IDs that resolve
// inside the embedded bridge tree work in WASM; partial layers (cores) and
// the archived csharp-restful monolith are deliberately absent.

export interface BridgeOption {
  id: string;
  label: string;
  description: string;
}

export const BRIDGE_OPTIONS: BridgeOption[] = [
  { id: 'csharp-rest', label: 'C# REST API', description: 'ASP.NET Core + EF Core + PostgreSQL, full project' },
  { id: 'react-rest', label: 'React client', description: 'TanStack Query hooks on the typed TS client' },
  { id: 'ts-client', label: 'TypeScript client', description: 'Typed fetch client, Zod validation, query DSL' },
  { id: 'admin-alpine', label: 'Admin panel', description: 'Static HTML/Alpine admin, no build step' },
  { id: 'appwrite', label: 'Appwrite schema', description: 'appwrite.config.json for TablesDB' },
];

// C# package versions in the browser come from the core's pinned fallback
// set (regenerated at release time); the panel notes they may lag latest
// NuGet and offers the equivalent CLI command.
