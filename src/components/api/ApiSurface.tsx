import { useMemo } from 'react';
import { useDomainStore } from '@/stores/domain-store';
import { buildApiSurface, type ApiRow } from '@/lib/api-surface';

// Read-only projection of what the bridges will generate: REST endpoints per
// entity with their permission plan, plus the auth routes. Mirrors the core
// IR rules (internal/ir/endpoints.go) on the client.

function accessClass(kind: ApiRow['accessKind']): string {
  switch (kind) {
    case 'public':
    case 'anonymous':
      return 'text-blue-500';
    case 'owner':
      return 'text-amber-500';
    case 'none':
      return 'text-red-500';
    default:
      return 'text-foreground';
  }
}

function RowTable({ rows }: { rows: ApiRow[] }) {
  return (
    <div className="overflow-x-auto">
    <table className="w-full text-left text-xs">
      <thead>
        <tr className="border-b border-themed text-muted-foreground">
          <th className="py-1.5 pr-3 font-medium">Entity</th>
          <th className="py-1.5 pr-3 font-medium">Method</th>
          <th className="py-1.5 pr-3 font-medium">Path</th>
          <th className="py-1.5 pr-3 font-medium">Operation</th>
          <th className="py-1.5 pr-3 font-medium">Access</th>
          <th className="py-1.5 font-medium">Success</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={`${r.entity}-${r.method}-${r.path}-${i}`} className="border-b border-themed/50">
            <td className="py-1.5 pr-3 font-medium">{r.entity}</td>
            <td className="py-1.5 pr-3 font-mono">{r.method}</td>
            <td className="py-1.5 pr-3 font-mono">{r.path}</td>
            <td className="py-1.5 pr-3">
              {r.operation}
              {r.badges.length > 0 && (
                <span className="ml-2 text-muted-foreground">({r.badges.join(', ')})</span>
              )}
            </td>
            <td className={`py-1.5 pr-3 ${accessClass(r.accessKind)}`}>{r.access}</td>
            <td className="py-1.5 font-mono">{r.success}</td>
          </tr>
        ))}
      </tbody>
    </table>
    </div>
  );
}

export default function ApiSurface() {
  const schema = useDomainStore((s) => s.schema);
  const surface = useMemo(() => buildApiSurface(schema), [schema]);

  return (
    <div className="w-full h-full overflow-y-auto p-6 space-y-8 bg-background">
      <div>
        <h2 className="text-sm font-semibold mb-1">Generated API surface</h2>
        <p className="text-xs text-muted-foreground mb-3">
          REST contract the bridges generate from this model (same rules as the core IR).
          {schema.api_style && schema.api_style !== 'rest' && (
            <> Current api_style is <span className="font-mono">{schema.api_style}</span>;
            endpoints below still show the REST contract.</>
          )}
        </p>
        {surface.entities.length === 0 ? (
          <p className="text-xs text-muted-foreground">No entities yet.</p>
        ) : (
          <RowTable rows={surface.entities} />
        )}
      </div>

      {surface.auth.length > 0 && (
        <div>
          <h3 className="text-sm font-semibold mb-1">Auth endpoints</h3>
          <p className="text-xs text-muted-foreground mb-3">
            For entity <span className="font-mono">{surface.authEntity}</span>.
          </p>
          <RowTable rows={surface.auth} />
        </div>
      )}
    </div>
  );
}
