import { useMemo, useState } from 'react';
import Editor from '@monaco-editor/react';
import { AlertTriangle, Check, Copy, Download, Loader2, X } from 'lucide-react';
import Button from '@/components/ui/Button';
import Select from '@/components/ui/Select';
import Checkbox from '@/components/ui/Checkbox';
import { SPECMETA } from '@/lib/specmeta';
import { copyText } from '@/lib/clipboard';
import { useDomainStore, exportYamlText } from '@/stores/domain-store';
import { useUIStore } from '@/stores/ui-store';
import { wasmGenerate, type GeneratedFile } from '@/lib/wasm-client';
import { BRIDGE_OPTIONS } from '@/lib/bridge-options';
import { downloadZip } from '@/lib/zip';
import FileTree from './FileTree';
import { useModalDialog } from '@/hooks/useModalDialog';

// In-browser generation preview via the core WASM renderer (goGenerate).
// Generation is synchronous and can take ~1s on first call per bridge, so it
// runs only on explicit click, after a tick that lets the spinner paint.

const PREVIEW_CAP = 200_000;

function languageFor(path: string): string {
  if (path.endsWith('.cs')) return 'csharp';
  if (path.endsWith('.ts') || path.endsWith('.tsx')) return 'typescript';
  if (path.endsWith('.json')) return 'json';
  if (path.endsWith('.yaml') || path.endsWith('.yml')) return 'yaml';
  if (path.endsWith('.md')) return 'markdown';
  if (path.endsWith('.sql')) return 'sql';
  if (path.endsWith('.csproj') || path.endsWith('.xml') || path.endsWith('.sln')) return 'xml';
  if (path.endsWith('.html')) return 'html';
  if (path.endsWith('.js')) return 'javascript';
  return 'plaintext';
}

function sanitizeFilename(name: string): string {
  return name.replace(/[^A-Za-z0-9-_]+/g, '-').replace(/^-+|-+$/g, '') || 'project';
}

export default function GeneratePanel() {
  const setOpen = useUIStore((s) => s.setGeneratePanelOpen);
  const panelOpen = useUIStore((s) => s.generatePanelOpen);
  const { ref, dialogProps, close: closeDialog } = useModalDialog(() => setOpen(false), panelOpen);
  const darkMode = useUIStore((s) => s.darkMode);
  const [bridgeId, setBridgeId] = useState(BRIDGE_OPTIONS[0]!.id);
  const [files, setFiles] = useState<GeneratedFile[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [cmdCopied, setCmdCopied] = useState(false);
  const [downloaded, setDownloaded] = useState(false);
  const [generatedBridge, setGeneratedBridge] = useState('');
  const [generatedWithAdmin, setGeneratedWithAdmin] = useState(false);
  const [generatedVersion, setGeneratedVersion] = useState<number | null>(null);
  const [genWarnings, setGenWarnings] = useState<string[]>([]);
  const [selectedAddons, setSelectedAddons] = useState<ReadonlySet<string>>(new Set());
  const [withAdmin, setWithAdmin] = useState(false);
  const schemaVersion = useDomainStore((s) => s.schemaVersion);
  const modelStale = files.length > 0 && generatedVersion !== null && schemaVersion !== generatedVersion;

  const selected = useMemo(
    () => files.find((f) => f.path === selectedPath) ?? null,
    [files, selectedPath],
  );
  const totalBytes = useMemo(
    () => files.reduce((sum, f) => sum + new TextEncoder().encode(f.content).length, 0),
    [files],
  );

  const handleGenerate = () => {
    setGenerating(true);
    setError(null);
    setGenWarnings([]);
    setTimeout(() => {
      const s = useDomainStore.getState();
      const yaml = exportYamlText(s);
      const options = {
        ...(selectedAddons.size > 0 ? { addons: [...selectedAddons] } : {}),
        ...(withAdmin && bridgeId !== 'admin-alpine' ? { admin: 'admin-alpine' } : {}),
      };
      const result = wasmGenerate(
        yaml,
        bridgeId,
        undefined,
        Object.keys(options).length > 0 ? options : undefined,
      );
      setGenerating(false);
      if (result === null) {
        setError('WASM renderer unavailable. Rebuild the Studio WASM binary (make build-wasm-gui).');
        setFiles([]);
        setSelectedPath(null);
        return;
      }
      if (result.error) {
        setError(result.error);
        setFiles([]);
        setSelectedPath(null);
        return;
      }
      setFiles(result.files);
      setSelectedPath(result.files[0]?.path ?? null);
      setGeneratedBridge(bridgeId);
      setGeneratedWithAdmin(withAdmin && bridgeId !== 'admin-alpine');
      setGenWarnings(result.warnings ?? []);
      setGeneratedVersion(useDomainStore.getState().schemaVersion);
    }, 30);
  };

  const handleDownload = () => {
    if (files.length === 0) return;
    const project = sanitizeFilename(useDomainStore.getState().schema.project.name);
    downloadZip(files, `${project}-${generatedBridge || bridgeId}${generatedWithAdmin ? '+admin' : ''}.zip`);
    setDownloaded(true);
    setTimeout(() => setDownloaded(false), 2000);
  };

  const cliCommand =
    `domaincraft generate --domain domain.yaml --bridge ${bridgeId} --output ./generated` +
    (selectedAddons.size > 0 ? ` --addons ${[...selectedAddons].join(',')}` : '') +
    (withAdmin && bridgeId !== 'admin-alpine' ? ' --admin' : '');

  const handleCopyCommand = async () => {
    await copyText(cliCommand);
    setCmdCopied(true);
    setTimeout(() => setCmdCopied(false), 2000);
  };

  const toggleAddon = (name: string, checked: boolean) => {
    setSelectedAddons((prev) => {
      const next = new Set(prev);
      if (checked) next.add(name);
      else next.delete(name);
      return next;
    });
  };

  return (
    <dialog
      ref={ref}
      {...dialogProps}
      aria-labelledby="generate-title"
      style={{ color: 'hsl(var(--foreground))' }}
      className="@container fixed inset-y-0 right-0 left-auto m-0 h-full w-[780px] max-w-[94vw] flex-col border-l border-themed bg-themed-card p-0 shadow-2xl [open]:flex generate-drawer"
    >
      <div className="flex items-center gap-2 px-3 py-2 border-b border-themed">
        <h2 id="generate-title" className="text-sm font-semibold">Generate preview</h2>
        <span className="text-xs text-muted-foreground hidden sm:inline">rendered in-browser by the core WASM compiler</span>
        <div className="flex-1" />
        <Button variant="ghost" size="icon" onClick={closeDialog} title="Close">
          <X size={16} />
        </Button>
      </div>

      <div className="flex flex-wrap items-end gap-2 px-3 py-2 border-b border-themed">
        <div className="w-64 max-w-full min-w-0">
          <Select
            label="Bridge"
            value={bridgeId}
            onChange={(e) => setBridgeId(e.target.value)}
            disabled={generating}
          >
            {BRIDGE_OPTIONS.map((b) => (
              <option key={b.id} value={b.id}>{b.label} ({b.id})</option>
            ))}
          </Select>
        </div>
        <div className="flex flex-wrap items-center gap-3 pb-1">
          {SPECMETA.addons.map((addon) => (
            <Checkbox
              key={addon}
              checked={selectedAddons.has(addon)}
              onChange={(checked) => toggleAddon(addon, checked)}
              label={addon}
            />
          ))}
          {bridgeId !== 'admin-alpine' && (
            <Checkbox
              checked={withAdmin}
              onChange={setWithAdmin}
              label="also admin panel"
            />
          )}
        </div>
        <Button onClick={handleGenerate} disabled={generating}>
          {generating ? <><Loader2 className="animate-spin motion-reduce:animate-none" size={14} /> Generating…</> : 'Generate'}
        </Button>
        <Button variant="ghost" onClick={handleDownload} disabled={files.length === 0} title="Download generated project as zip">
          {downloaded ? <Check size={14} className="text-emerald-500 motion-fade-in" /> : <Download size={14} />} Download .zip
        </Button>
        <span className="flex-1" />
        {files.length > 0 && (
          <span className="text-xs text-muted-foreground whitespace-nowrap motion-fade-in">
            {files.length} files · {(totalBytes / 1024).toFixed(0)} KB
            {modelStale && <span className="text-amber-500"> · model changed — regenerate</span>}
          </span>
        )}
      </div>

      {bridgeId.startsWith('csharp') && (
        <div className="px-3 py-2 text-xs border-b border-themed flex items-start gap-2 motion-expand">
          <AlertTriangle size={14} className="text-amber-500 shrink-0 mt-0.5" />
          <div>
            <span>
              NuGet versions here are pinned from an embedded fallback set and may lag the latest.
              The CLI resolves latest:
            </span>
            <span className="flex items-center gap-1 mt-1">
              <code className="font-mono bg-themed-muted rounded px-1.5 py-0.5">{cliCommand}</code>
              <Button variant="ghost" size="icon" onClick={handleCopyCommand} title="Copy CLI command">
                {cmdCopied ? <Check size={12} className="text-emerald-500 motion-fade-in" /> : <Copy size={12} />}
              </Button>
            </span>
          </div>
        </div>
      )}

      {error && (
        <div className="px-3 py-2 text-xs border-b border-themed text-red-400 whitespace-pre-wrap break-words motion-expand">
          {error}
        </div>
      )}

      {genWarnings.length > 0 && (
        <ul className="px-3 py-2 text-xs border-b border-themed text-amber-500 space-y-0.5 motion-expand">
          {genWarnings.map((w, i) => (
            <li key={i}>⚠ {w}</li>
          ))}
        </ul>
      )}

      <div className="flex flex-col @min-[480px]:flex-row flex-1 min-h-0">
        <div className="w-full @min-[480px]:w-72 shrink-0 border-b @min-[480px]:border-b-0 @min-[480px]:border-r border-themed overflow-y-auto max-h-44 @min-[480px]:max-h-none">
          {files.length === 0 && !error && (
            <p className="px-3 py-2 text-xs text-muted-foreground">
              No generation yet. Pick a bridge and press Generate — files appear here as a tree.
            </p>
          )}
          {files.length > 0 && (
            <FileTree
              key={`${generatedBridge}@${generatedVersion}`}
              paths={files.map((f) => f.path)}
              selectedPath={selectedPath}
              onSelect={setSelectedPath}
            />
          )}
        </div>
        <div className={`flex-1 min-w-0 min-h-[180px] transition-opacity duration-150 ease-out ${generating ? 'opacity-60' : ''}`}>
          {selected ? (
            selected.content.length > PREVIEW_CAP ? (
              <p className="p-3 text-xs text-muted-foreground">
                {selected.path} is {(selected.content.length / 1024).toFixed(0)} KB — too large to preview.
                Download the zip to inspect it.
              </p>
            ) : (
              <Editor
                language={languageFor(selected.path)}
                value={selected.content}
                theme={darkMode ? 'vs-dark' : 'vs'}
                options={{
                  readOnly: true,
                  minimap: { enabled: false },
                  fontSize: 12,
                  scrollBeyondLastLine: false,
                  automaticLayout: true,
                }}
              />
            )
          ) : files.length > 0 ? (
            <p className="p-3 text-xs text-muted-foreground">Select a generated file to preview it.</p>
          ) : null}
        </div>
      </div>
    </dialog>
  );
}
