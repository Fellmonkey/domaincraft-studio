import { useMemo, useState } from 'react';
import { Check, Download } from 'lucide-react';
import { useDomainStore } from '@/stores/domain-store';
import { buildApiSurface, type ApiRow } from '@/lib/api-surface';
import { buildDataDictionary, buildMermaidErDiagram } from '@/lib/export-pack';
import { exportTextFile } from '@/lib/file-io';
import { downloadZip } from '@/lib/zip';
import ContractSimulator, { type SimPreset } from './ContractSimulator';
import Button from '@/components/ui/Button';

// Generated API surface (read-only contract tables) plus in-browser
// simulation and export pack downloads. Clicking an endpoint row jumps
// into the simulator preset for that entity/operation.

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

function RowTable({ rows, onRowClick }: { rows: ApiRow[]; onRowClick?: (row: ApiRow) => void }) {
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
            <tr
              key={`${r.entity}-${r.method}-${r.path}-${i}`}
              className={`border-b border-themed/50 transition-colors duration-125 ease ${onRowClick ? 'cursor-pointer hover:bg-accent/40' : ''}`}
              onClick={onRowClick ? () => onRowClick(r) : undefined}
              title={onRowClick ? 'Simulate this endpoint' : undefined}
            >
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
  const [tab, setTab] = useState<'surface' | 'simulate'>('surface');
  const [preset, setPreset] = useState<SimPreset | null>(null);
  const [downloaded, setDownloaded] = useState(false);
  const hasEntities = surface.entities.length > 0;

  const sanitize = (name: string) =>
    name.replace(/[^A-Za-z0-9-_]+/g, '-').replace(/^-+|-+$/g, '') || 'model';

  const handleExportDictionary = () => {
    exportTextFile(buildDataDictionary(schema), `${sanitize(schema.project.name)}-data-dictionary.md`, 'text/markdown');
  };
  const handleExportMermaid = () => {
    exportTextFile(buildMermaidErDiagram(schema), `${sanitize(schema.project.name)}-er-diagram.mmd`, 'text/plain');
  };
  const handleExportPack = () => {
    const base = sanitize(schema.project.name);
    downloadZip(
      [
        { path: `${base}-data-dictionary.md`, content: buildDataDictionary(schema) },
        { path: `${base}-er-diagram.mmd`, content: buildMermaidErDiagram(schema) },
      ],
      `${base}-export-pack.zip`,
    );
    setDownloaded(true);
    setTimeout(() => setDownloaded(false), 2000);
  };

  const simulateRow = (row: ApiRow) => {
    setPreset({
      entity: row.entity,
      operation: row.operation === 'get' ? 'get' : 'list',
    });
    setTab('simulate');
  };

  return (
    <div className="w-full h-full overflow-y-auto p-6 space-y-6 bg-background">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-0.5 rounded-md bg-themed-muted p-0.5 shrink-0" role="tablist" aria-label="API surface mode">
          {(
            [
              { id: 'surface' as const, label: 'Surface' },
              { id: 'simulate' as const, label: 'Simulate' },
            ]
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={`rounded px-2.5 py-1 text-xs font-medium transition-[background-color,color,box-shadow] duration-125 ease ${
                tab === t.id ? 'bg-background shadow-sm text-foreground' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="flex-1" />
        <Button variant="ghost" size="sm" onClick={handleExportDictionary} disabled={!hasEntities} title="Download Markdown data dictionary">
          <Download size={13} /> Dictionary .md
        </Button>
        <Button variant="ghost" size="sm" onClick={handleExportMermaid} disabled={!hasEntities} title="Download Mermaid ER diagram">
          <Download size={13} /> ER diagram .mmd
        </Button>
        <Button variant="ghost" size="sm" onClick={handleExportPack} disabled={!hasEntities} title="Download both as zip">
          {downloaded ? <Check size={13} className="text-emerald-500 motion-fade-in" /> : <Download size={13} />} Export pack .zip
        </Button>
      </div>

      {tab === 'simulate' ? (
        <ContractSimulator preset={preset} />
      ) : (
        <>
          <div>
            <h2 className="text-sm font-semibold mb-1">Generated API surface</h2>
            <p className="text-xs text-muted-foreground mb-3">
              REST contract the bridges generate from this model (same rules as the core IR). Click a row to simulate it.
              {schema.api_style && schema.api_style !== 'rest' && (
                <> Current api_style is <span className="font-mono">{schema.api_style}</span>;
                endpoints below still show the REST contract.</>
              )}
            </p>
            {surface.entities.length === 0 ? (
              <p className="text-xs text-muted-foreground">No entities yet.</p>
            ) : (
              <RowTable rows={surface.entities} onRowClick={simulateRow} />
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
        </>
      )}
    </div>
  );
}
