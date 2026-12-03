import { useMemo, useState } from 'react';
import { Check, Copy, X } from 'lucide-react';
import Button from '@/components/ui/Button';
import { useDomainStore, exportYamlText } from '@/stores/domain-store';
import { useUIStore } from '@/stores/ui-store';
import { useModalDialog } from '@/hooks/useModalDialog';
import { copyText } from '@/lib/clipboard';
import { buildAgentPrompt, buildContextBundle } from '@/lib/agent-prompt';
import { checkReply, hardErrors, type ReplyCheck } from '@/lib/agent-import';
import { wasmImportPrisma, type WasmImportResult } from '@/lib/wasm-client';
import { createSnapshot } from '@/lib/snapshots';
import SchemaDiffView from '@/components/diff/SchemaDiffView';

// Agent prompt-pack loop + Prisma paste-import, as one controlled modal
// dialog. The model can only change through the WASM validator gate on
// import (hard errors block accept), and every applied import first saves
// a safety snapshot, so the loop is reversible.
export default function AgentPanel() {
  const setOpen = useUIStore((s) => s.setAgentPanelOpen);
  const panelOpen = useUIStore((s) => s.agentPanelOpen);
  const { ref, dialogProps, close: closeDialog } = useModalDialog(() => setOpen(false), panelOpen);

  const [copiedKind, setCopiedKind] = useState<string | null>(null);
  const [previewForced, setPreviewForced] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [check, setCheck] = useState<ReplyCheck | null>(null);
  const [checkedVersion, setCheckedVersion] = useState<number | null>(null);
  const [acceptWithoutValidation, setAcceptWithoutValidation] = useState(false);
  const [prismaText, setPrismaText] = useState('');
  const [prismaResult, setPrismaResult] = useState<WasmImportResult | null>(null);

  const promptText = useMemo(() => {
    if (!panelOpen) return '';
    return buildAgentPrompt(exportYamlText(useDomainStore.getState()));
  }, [panelOpen]);

  const handleCopy = async (kind: 'prompt' | 'context') => {
    const state = useDomainStore.getState();
    const yaml = exportYamlText(state);
    const text = kind === 'prompt' ? buildAgentPrompt(yaml) : buildContextBundle(state.schema, yaml);
    if (await copyText(text)) {
      setCopiedKind(kind);
      setTimeout(() => setCopiedKind(null), 2000);
    } else {
      setPreviewForced(true);
    }
  };

  const safetySnapshot = (origin: 'pre-import' | 'pre-file-import') => {
    const state = useDomainStore.getState();
    createSnapshot({ yamlText: exportYamlText(state), origin });
  };

  const handleCheck = () => {
    const state = useDomainStore.getState();
    setCheck(checkReply(replyText, state.schema));
    setCheckedVersion(state.schemaVersion);
    setAcceptWithoutValidation(false);
  };

  const hardCount = check ? hardErrors(check.errors).length : 0;
  const canAccept =
    !!check &&
    check.ok &&
    hardCount === 0 &&
    (!check.wasmUnavailable || acceptWithoutValidation) &&
    checkedVersion !== null &&
    checkedVersion === useDomainStore.getState().schemaVersion;

  const handleAccept = () => {
    if (!canAccept || !check?.yamlText) return;
    safetySnapshot('pre-import');
    if (useDomainStore.getState().applyExternalYaml(check.yamlText)) {
      closeDialog();
    }
  };

  const handleImportPrisma = () => {
    const state = useDomainStore.getState();
    setPrismaResult(wasmImportPrisma(prismaText, state.schema.project.name));
  };

  const handleApplyPrisma = () => {
    if (!prismaResult?.yaml) return;
    safetySnapshot('pre-import');
    if (useDomainStore.getState().applyExternalYaml(prismaResult.yaml)) {
      closeDialog();
    }
  };

  return (
    <dialog
      ref={ref}
      {...dialogProps}
      aria-labelledby="agent-title"
      style={{ color: 'hsl(var(--foreground))' }}
      className="m-auto max-h-[90vh] w-[min(48rem,calc(100vw-2rem))] flex-col rounded-lg border border-themed bg-themed-card p-0 shadow-2xl [open]:flex"
    >
      <div className="flex items-center gap-2 px-4 py-3 border-b border-themed">
        <h2 id="agent-title" className="text-sm font-semibold">Agent prompt pack</h2>
        <span className="text-xs text-muted-foreground hidden sm:inline">
          work with your own coding agent — imports are validated before they land
        </span>
        <div className="flex-1" />
        <Button variant="ghost" size="icon" onClick={closeDialog} title="Close" aria-label="Close">
          <X size={16} />
        </Button>
      </div>

      <div className="overflow-y-auto px-4 py-3 space-y-4">
        <section className="space-y-2">
          <div className="flex flex-wrap gap-2">
            <Button variant="ghost" onClick={() => void handleCopy('prompt')}>
              {copiedKind === 'prompt' ? <Check size={14} className="text-emerald-500" /> : <Copy size={14} />}
              Copy agent prompt
            </Button>
            <Button variant="ghost" onClick={() => void handleCopy('context')}>
              {copiedKind === 'context' ? <Check size={14} className="text-emerald-500" /> : <Copy size={14} />}
              Copy context bundle
            </Button>
            <span className="sr-only" role="status">
              {copiedKind ? `${copiedKind === 'prompt' ? 'Agent prompt' : 'Context bundle'} copied` : ''}
            </span>
          </div>
          <details open={previewForced || undefined}>
            <summary className="text-xs text-muted-foreground cursor-pointer">
              Preview prompt ({promptText.length} chars)
            </summary>
            <textarea
              readOnly
              aria-label="Agent prompt preview"
              value={promptText}
              rows={10}
              onFocus={(e) => e.currentTarget.select()}
              className="mt-1 w-full rounded border border-themed bg-transparent p-2 font-mono text-[11px]"
            />
          </details>
        </section>

        <section className="space-y-2 border-t border-themed pt-3">
          <h3 className="text-xs font-semibold uppercase text-muted-foreground">Import agent reply</h3>
          <textarea
            aria-label="Agent reply"
            value={replyText}
            onChange={(e) => setReplyText(e.target.value)}
            placeholder="Paste the agent reply containing a ```yaml block with the complete updated domain.yaml…"
            rows={6}
            className="w-full rounded border border-themed bg-transparent p-2 font-mono text-[11px]"
          />
          <div className="flex items-center gap-2">
            <Button onClick={handleCheck} disabled={replyText.trim() === ''}>
              Check reply
            </Button>
            {check?.extraction && (
              <span className="text-xs text-muted-foreground">
                {check.extraction.source ?? 'no YAML found'}
                {check.extraction.candidates > 1 ? ` · block selected of ${check.extraction.candidates}` : ''}
              </span>
            )}
          </div>

          {check && !check.ok && check.message && (
            <p role="alert" className="text-xs text-red-400 motion-expand">{check.message}</p>
          )}

          {check?.ok && (
            <div key={checkedVersion ?? undefined} className="space-y-2 motion-expand">
              {check.errors.length > 0 && (
                <ul className="space-y-0.5 text-xs">
                  {check.errors.map((e, i) => (
                    <li key={i} className={e.warning ? 'text-amber-500' : 'text-red-400'}>
                      {e.warning ? '⚠' : '✗'} {e.path} — {e.message}
                    </li>
                  ))}
                </ul>
              )}
              {check.wasmUnavailable && (
                <label className="flex items-center gap-2 text-xs text-amber-500">
                  <input
                    type="checkbox"
                    checked={acceptWithoutValidation}
                    onChange={(e) => setAcceptWithoutValidation(e.target.checked)}
                  />
                  Accept without semantic validation (WASM unavailable in this build)
                </label>
              )}
              {check.diff && <SchemaDiffView diff={check.diff} />}
              <div className="flex justify-end gap-2 pt-1">
                <Button variant="ghost" onClick={closeDialog}>
                  Reject
                </Button>
                <Button onClick={handleAccept} disabled={!canAccept} title={hardCount > 0 ? 'Fix validation errors first' : undefined}>
                  Accept import
                </Button>
              </div>
            </div>
          )}
        </section>

        <section className="space-y-2 border-t border-themed pt-3">
          <h3 className="text-xs font-semibold uppercase text-muted-foreground">Import Prisma schema</h3>
          <textarea
            aria-label="Prisma schema"
            value={prismaText}
            onChange={(e) => setPrismaText(e.target.value)}
            placeholder="Paste schema.prisma content…"
            rows={5}
            className="w-full rounded border border-themed bg-transparent p-2 font-mono text-[11px]"
          />
          <div className="flex items-center gap-2">
            <Button variant="ghost" onClick={handleImportPrisma} disabled={prismaText.trim() === ''}>
              Convert Prisma
            </Button>
            {prismaResult?.yaml && (
              <Button onClick={handleApplyPrisma}>
                Apply imported model
              </Button>
            )}
          </div>
          {prismaResult?.error && <p role="alert" className="text-xs text-red-400 motion-expand">{prismaResult.error}</p>}
          {prismaResult && prismaResult.warnings.length > 0 && (
            <ul className="space-y-0.5 text-xs text-amber-500 motion-expand">
              {prismaResult.warnings.map((w, i) => (
                <li key={i}>⚠ {w}</li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </dialog>
  );
}
