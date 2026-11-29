import { isEmptyDiff, type SchemaDiff } from '@/lib/schema-diff';

// Renders a structured schema diff as collapsible sections. Shared by the
// agent import preview and the snapshots compare view.

const MAX_ENTITIES = 100;

export default function SchemaDiffView({ diff }: { diff: SchemaDiff }) {
  if (isEmptyDiff(diff)) {
    return <p className="text-xs text-muted-foreground">No semantic changes (formatting/comments only).</p>;
  }

  const shown = diff.entities.slice(0, MAX_ENTITIES);
  return (
    <div className="space-y-3 text-xs">
      <p className="text-muted-foreground">
        {diff.summary.entitiesAdded} added, {diff.summary.entitiesRemoved} removed,{' '}
        {diff.summary.entitiesChanged} changed · {diff.summary.fieldsAdded} fields added,{' '}
        {diff.summary.fieldsRemoved} removed, {diff.summary.fieldsChanged} changed
      </p>

      {(diff.project.length > 0 || diff.database || diff.apiStyle) && (
        <details open>
          <summary className="font-medium cursor-pointer">Project</summary>
          <ul className="mt-1 space-y-0.5 font-mono">
            {diff.database && (
              <li className="text-amber-500">
                ~ database: {diff.database.before ?? '(unset)'} → {diff.database.after ?? '(unset)'}
              </li>
            )}
            {diff.apiStyle && (
              <li className="text-amber-500">
                ~ api_style: {diff.apiStyle.before ?? '(unset)'} → {diff.apiStyle.after ?? '(unset)'}
              </li>
            )}
            {diff.project.map((c) => (
              <li key={c.path} className="text-amber-500">
                ~ {c.path}: {c.before ?? '(unset)'} → {c.after ?? '(unset)'}
              </li>
            ))}
          </ul>
        </details>
      )}

      {diff.auth.length > 0 && (
        <details open>
          <summary className="font-medium cursor-pointer">Auth</summary>
          <ul className="mt-1 space-y-0.5 font-mono">
            {diff.auth.map((c) => (
              <li key={c.path} className="text-amber-500">
                ~ {c.path}: {c.before ?? '(unset)'} → {c.after ?? '(unset)'}
              </li>
            ))}
          </ul>
        </details>
      )}

      {diff.enums.length > 0 && (
        <details open>
          <summary className="font-medium cursor-pointer">Enums</summary>
          <ul className="mt-1 space-y-0.5 font-mono">
            {diff.enums.map((e) => (
              <li key={e.name}>
                {e.kind === 'added' && <span className="text-emerald-500">+ enum {e.name}: {e.addedValues.join(', ')}</span>}
                {e.kind === 'removed' && <span className="text-red-400">− enum {e.name}</span>}
                {e.kind === 'changed' && (
                  <span className="text-amber-500">
                    ~ {e.name}: {e.addedValues.map((v) => `+${v}`).join(' ')} {e.removedValues.map((v) => `−${v}`).join(' ')}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}

      <div className="space-y-2">
        {shown.map((ent) => (
          <details key={`${ent.kind}-${ent.name}`} open>
            <summary className="font-medium cursor-pointer">
              {ent.kind === 'added' && <span className="text-emerald-500">+ {ent.name}</span>}
              {ent.kind === 'removed' && <span className="text-red-400">− {ent.name}</span>}
              {ent.kind === 'changed' && <span className="text-amber-500">~ {ent.name}</span>}
              {ent.kind === 'renamed' && (
                <span className="text-amber-500">~ {ent.previousName} → {ent.name}</span>
              )}
            </summary>
            {ent.kind !== 'added' && ent.kind !== 'removed' && (
              <ul className="mt-1 space-y-0.5 font-mono">
                {ent.fields.map((f) => (
                  <li key={`${f.kind}-${f.name}`}>
                    {f.kind === 'added' && <span className="text-emerald-500">+ {f.name}: {f.after}</span>}
                    {f.kind === 'removed' && <span className="text-red-400">− {f.name}: {f.before}</span>}
                    {f.kind === 'changed' && (
                      <span className="text-amber-500">~ {f.name}: {f.before} → {f.after}</span>
                    )}
                    {f.kind === 'renamed' && (
                      <span className="text-amber-500">~ {f.previousName} → {f.name}: {f.before} → {f.after}</span>
                    )}
                  </li>
                ))}
                {(ent.featuresAdded.length > 0 || ent.featuresRemoved.length > 0) && (
                  <li className="text-amber-500">
                    ~ features:{' '}
                    {ent.featuresAdded.map((f) => `+${f}`).join(' ')} {ent.featuresRemoved.map((f) => `−${f}`).join(' ')}
                  </li>
                )}
                {ent.permissions.map((p) => (
                  <li key={p.op} className="text-amber-500">
                    ~ {p.op}: {p.addedRoles.map((r) => `+${r}`).join(' ')} {p.removedRoles.map((r) => `−${r}`).join(' ')}
                  </li>
                ))}
                {ent.indexesAdded.map((ix) => (
                  <li key={`add-${ix}`} className="text-emerald-500">+ index {ix}</li>
                ))}
                {ent.indexesRemoved.map((ix) => (
                  <li key={`rem-${ix}`} className="text-red-400">− index {ix}</li>
                ))}
                {ent.seedDelta && (
                  <li className="text-amber-500">
                    ~ seed: {ent.seedDelta.before} → {ent.seedDelta.after} rows
                  </li>
                )}
              </ul>
            )}
            {ent.kind === 'added' && (
              <p className="mt-1 text-muted-foreground">New entity (see accepted model for fields).</p>
            )}
          </details>
        ))}
        {diff.entities.length > MAX_ENTITIES && (
          <p className="text-muted-foreground">+{diff.entities.length - MAX_ENTITIES} more entities truncated</p>
        )}
      </div>
    </div>
  );
}
