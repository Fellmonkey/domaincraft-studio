import { useState } from 'react';
import { useDomainStore } from '@/stores/domain-store';
import Select from '@/components/ui/Select';
import Input from '@/components/ui/Input';
import { generateMockDataset, projectForRead } from '@/lib/simulator/mock-data';
import { compileFilter, parseSort, applyFilter, applySearch, applySort, paginateRows } from '@/lib/simulator/filter';
import { canSimulate, tsCan, applyOwnerScope, decomposePlan, type PermissionOp } from '@/lib/simulator/permissions';
import { resolveAuthEntity } from '@/lib/api-surface';

// Read-only contract simulator: runs list/get against deterministic mock
// rows with the real permission plans and filter grammar. No writes —
// the point is to feel the contract (403s, owner scoping, 400s) before
// any backend exists.

export interface SimPreset {
  entity: string;
  operation: 'list' | 'get';
}

const OPS: PermissionOp[] = ['read', 'create', 'update', 'delete'];

export default function ContractSimulator({ preset }: { preset: SimPreset | null }) {
  const schema = useDomainStore((s) => s.schema);
  const entityNames = Object.keys(schema.entities).sort();
  const authEntity = resolveAuthEntity(schema);

  // Plain computation (React Compiler memoizes automatically); mock rows
  // are tiny (2 per entity), so recomputation per render is fine.
  const dataset = generateMockDataset(schema);

  const [entityName, setEntityName] = useState('');
  const [operation, setOperation] = useState<'list' | 'get'>('list');
  const [role, setRole] = useState<string>('');
  const [userId, setUserId] = useState<string>('');
  const [filterText, setFilterText] = useState('');
  const [searchText, setSearchText] = useState('');
  const [sortText, setSortText] = useState('');
  const [page, setPage] = useState(1);

  // Preset from clicking an endpoint row in the surface table.
  const [appliedPreset, setAppliedPreset] = useState<SimPreset | null>(null);
  const effectivePreset = preset && preset !== appliedPreset ? preset : appliedPreset;
  const activeEntity =
    (entityName && schema.entities[entityName] ? entityName : undefined) ||
    (effectivePreset?.entity && schema.entities[effectivePreset.entity] ? effectivePreset.entity : undefined) ||
    entityNames[0] ||
    '';

  const roles = (() => {
    const set = new Set<string>();
    for (const r of schema.auth?.roles ?? []) set.add(r);
    for (const ent of Object.values(schema.entities)) {
      for (const op of OPS) {
        for (const r of ent.permissions?.[op] ?? []) {
          if (r !== '*' && !r.startsWith('@')) set.add(r);
        }
      }
    }
    return [...set].sort();
  })();

  const authRows = authEntity ? (dataset.rowsByEntity.get(authEntity) ?? []) : [];
  const authPk = authEntity ? dataset.pkFieldByEntity.get(authEntity) : undefined;
  const fallbackUserId = authPk && authRows[0] ? String(authRows[0][authPk]) : null;
  const effectiveUserId =
    userId && authPk && authRows.some((row) => String(row[authPk]) === userId) ? userId : fallbackUserId;
  const effectiveRole = role && roles.includes(role) ? role : null;

  const result = (() => {
    if (!activeEntity || !schema.entities[activeEntity]) return null;
    const entity = schema.entities[activeEntity]!;
    const rows = dataset.rowsByEntity.get(activeEntity) ?? [];
    const request = { role: effectiveRole, userId: effectiveUserId };

    if (operation === 'get') {
      const first = rows[0];
      if (!first) return { status: 404 as const, reason: 'no mock rows', rows: [] as never[], total: 0 };
      const verdict = canSimulate(schema, activeEntity, 'read', request, first);
      if (!verdict.allowed) return { status: verdict.status, reason: verdict.reason, rows: [], total: 0 };
      return { status: 200 as const, reason: verdict.reason, rows: [first], total: 1 };
    }

    const verdict = canSimulate(schema, activeEntity, 'read', request);
    if (!verdict.allowed) return { status: verdict.status, reason: verdict.reason, rows: [], total: 0 };

    const compiled = compileFilter(schema, activeEntity, filterText);
    if (!compiled.ok) return { status: 400 as const, reason: compiled.error, rows: [], total: 0 };
    const sort = parseSort(schema, activeEntity, sortText);
    if (!sort.ok) return { status: 400 as const, reason: sort.error, rows: [], total: 0 };

    let scoped = verdict.scoped ? applyOwnerScope(schema, activeEntity, rows, effectiveUserId) : rows;
    scoped = applyFilter(scoped, compiled, dataset, schema);
    scoped = applySearch(scoped, entity, searchText);
    scoped = applySort(scoped, sort.keys);
    const pageSize = schema.project.pagination?.default_page_size ?? 20;
    const { page: pageRows, totalCount } = paginateRows(scoped, page, pageSize);
    return { status: 200 as const, reason: verdict.reason, rows: pageRows, total: totalCount };
  })();

  const projected = !result || !activeEntity ? [] : result.rows.map((row, i) => projectForRead(schema, activeEntity, row, i, dataset));

  const columns: string[] = [];
  for (const row of projected) {
    for (const k of Object.keys(row)) {
      if (!columns.includes(k)) columns.push(k);
    }
  }

  const testerRows = (() => {
    const request = { role: effectiveRole, userId: effectiveUserId };
    return entityNames.flatMap((name) =>
      OPS.map((op) => ({
        entity: name,
        op,
        sim: canSimulate(schema, name, op, request),
        ts: tsCan(schema, name, op, effectiveRole),
        plan: decomposePlan(schema.entities[name]!, op),
      })),
    );
  })();

  if (entityNames.length === 0) {
    return <p className="text-xs text-muted-foreground">No entities to simulate yet.</p>;
  }

  const statusColor =
    result?.status === 200 ? 'bg-emerald-500/15 text-emerald-500' : result?.status === 400 ? 'bg-amber-500/15 text-amber-500' : 'bg-red-500/15 text-red-400';

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-2">
        <div className="w-44 max-w-full">
          <Select label="Entity" value={activeEntity} onChange={(e) => { setEntityName(e.target.value); setAppliedPreset(null); }}>
            {entityNames.map((n) => (
              <option key={n} value={n}>{n}</option>
            ))}
          </Select>
        </div>
        <div className="w-32 max-w-full">
          <Select label="Operation" value={operation} onChange={(e) => setOperation(e.target.value as 'list' | 'get')}>
            <option value="list">list</option>
            <option value="get">get first</option>
          </Select>
        </div>
        <div className="w-40 max-w-full">
          <Select label="Acting role" value={roles.includes(role) ? role : ''} onChange={(e) => setRole(e.target.value)}>
            <option value="">Anonymous</option>
            {roles.map((r) => (
              <option key={r} value={r}>{r}</option>
            ))}
          </Select>
        </div>
        {authEntity && authPk && (
          <div className="w-48 max-w-full">
            <Select label={`Acting user (${authEntity})`} value={effectiveUserId ?? ''} onChange={(e) => setUserId(e.target.value)}>
              {authRows.map((row, i) => (
                <option key={i} value={String(row[authPk])}>
                  {String(row[authPk])}
                </option>
              ))}
            </Select>
          </div>
        )}
      </div>

      <div className="grid gap-2 sm:grid-cols-3">
        <Input
          label="Filter (path:op:value)"
          value={filterText}
          onChange={(e) => { setFilterText(e.target.value); setPage(1); }}
          placeholder="price:gte:10,category.name:eq:Tools"
        />
        <Input
          label="Search"
          value={searchText}
          onChange={(e) => { setSearchText(e.target.value); setPage(1); }}
          placeholder="free text"
        />
        <Input
          label="Sort (-field)"
          value={sortText}
          onChange={(e) => setSortText(e.target.value)}
          placeholder="price,-createdAt"
        />
      </div>

      {result && (
        <div key={`${activeEntity}:${operation}`} className="space-y-2 motion-fade-in">
          <div className="flex items-center gap-2 text-xs">
            <span className={`rounded px-2 py-0.5 font-mono font-semibold transition-[background-color,color] duration-150 ease ${statusColor}`}>{result.status}</span>
            <span className="text-muted-foreground">
              {result.reason} · total {result.total}
            </span>
            {operation === 'list' && result.status === 200 && (
              <span className="ml-auto flex items-center gap-1">
                <button type="button" className="rounded border border-themed px-2 py-0.5 hover:bg-accent/50" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
                  Prev
                </button>
                <span className="text-muted-foreground">page {page}</span>
                <button type="button" className="rounded border border-themed px-2 py-0.5 hover:bg-accent/50" onClick={() => setPage((p) => p + 1)}>
                  Next
                </button>
              </span>
            )}
          </div>

          {projected.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-themed text-muted-foreground">
                    {columns.map((c) => (
                      <th key={c} className="py-1.5 pr-3 font-medium">{c}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {projected.map((row, i) => (
                    <tr key={i} className="border-b border-themed/50">
                      {columns.map((c) => (
                        <td key={c} className="py-1.5 pr-3 font-mono">{row[c] === null || row[c] === undefined ? '∅' : String(row[c])}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            result.status === 200 && <p className="text-xs text-muted-foreground">No rows match.</p>
          )}
        </div>
      )}

      <details>
        <summary className="text-xs font-medium cursor-pointer">Permission tester (simulator vs TS client can())</summary>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-themed text-muted-foreground">
                <th className="py-1.5 pr-3 font-medium">Entity</th>
                <th className="py-1.5 pr-3 font-medium">Op</th>
                <th className="py-1.5 pr-3 font-medium">Plan</th>
                <th className="py-1.5 pr-3 font-medium">Simulator</th>
                <th className="py-1.5 font-medium">TS can()</th>
              </tr>
            </thead>
            <tbody>
              {testerRows.map((r) => {
                const divergent = r.sim.allowed !== r.ts;
                return (
                  <tr key={`${r.entity}-${r.op}`} className="border-b border-themed/50">
                    <td className="py-1.5 pr-3">{r.entity}</td>
                    <td className="py-1.5 pr-3">{r.op}</td>
                    <td className="py-1.5 pr-3 text-muted-foreground">
                      {r.plan.kind}
                      {r.plan.hasOwner && r.plan.kind === 'roles' ? ' + @Owner' : ''}
                    </td>
                    <td className={`py-1.5 pr-3 ${r.sim.allowed ? 'text-emerald-500' : 'text-red-400'}`}>{r.sim.allowed ? 'allow' : `${r.sim.status} deny`}</td>
                    <td className="py-1.5">
                      {r.ts ? 'true' : 'false'}
                      {divergent && <span className="ml-2 text-amber-500" title="TS can() answers true for any @-token list; the backend enforces row-level ownership">⚠ diverges</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </details>

      <p className="text-[11px] text-muted-foreground">
        Mock rows are deterministic (seed data wins, then generated values); feature fields marked synthesized in the projection are simulated, not stored.
      </p>
    </div>
  );
}
