import { useUIStore } from '@/stores/ui-store';
import { useDomainStore, isModelDirty, exportYamlText } from '@/stores/domain-store';
import { useCanvasStore } from '@/stores/canvas-store';
import { useReactFlow } from '@xyflow/react';
import {
  PanelLeft,
  PanelRight,
  GitBranch,
  Code,
  Columns2,
  Download,
  Upload,
  FileText,
  Moon,
  Sun,
  AlignVerticalSpaceAround,
  Undo2,
  Redo2,
  Link2,
  Check,
  Table2,
  Rocket,
  Search,
  FilePlus2,
  MoveHorizontal,
  MoveVertical,
  Bot,
  History,
} from 'lucide-react';
import { useState } from 'react';
import { exportYaml, importYaml } from '@/lib/file-io';
import { getWasmVersion, wasmGenerateAvailable } from '@/lib/wasm-loader';
import { SHARE_HASH_PREFIX, encodeShare, shareSupported } from '@/lib/share-link';
import { createSnapshot } from '@/lib/snapshots';
import Button from '@/components/ui/Button';

const viewModes = [
  { mode: 'graph' as const, icon: GitBranch, label: 'Graph' },
  { mode: 'code' as const, icon: Code, label: 'Code' },
  { mode: 'split' as const, icon: Columns2, label: 'Split' },
  { mode: 'api' as const, icon: Table2, label: 'API surface' },
];

export default function Toolbar() {
  const viewMode = useUIStore((s) => s.viewMode);
  const setViewMode = useUIStore((s) => s.setViewMode);
  const leftPanelOpen = useUIStore((s) => s.leftPanelOpen);
  const rightPanelOpen = useUIStore((s) => s.rightPanelOpen);

  // Panels are overlays below lg: opening one closes the other so a phone
  // screen is never trapped under two stacked drawers.
  const handleToggleLeftPanel = () => {
    const ui = useUIStore.getState();
    const next = !ui.leftPanelOpen;
    ui.setLeftPanelOpen(next);
    if (next && window.innerWidth < 1024) ui.setRightPanelOpen(false);
  };
  const handleToggleRightPanel = () => {
    const ui = useUIStore.getState();
    const next = !ui.rightPanelOpen;
    ui.setRightPanelOpen(next);
    if (next && window.innerWidth < 1024) ui.setLeftPanelOpen(false);
  };
  const darkMode = useUIStore((s) => s.darkMode);
  const toggleDarkMode = useUIStore((s) => s.toggleDarkMode);
  const loadSample = useDomainStore((s) => s.loadSample);
  const setYamlText = useDomainStore((s) => s.setYamlText);
  const syncFromYaml = useDomainStore((s) => s.syncFromYaml);
  const autoLayout = useCanvasStore((s) => s.autoLayout);
  const { fitView } = useReactFlow();
  const wasmVersion = getWasmVersion();
  const canUndo = useDomainStore((s) => s.canUndo);
  const canRedo = useDomainStore((s) => s.canRedo);
  const undo = useDomainStore((s) => s.undo);
  const redo = useDomainStore((s) => s.redo);
  const isDirty = useDomainStore((s) => isModelDirty(s));
  const savedAt = useDomainStore((s) => s.savedAt);
  const [linkCopied, setLinkCopied] = useState(false);

  const layoutDirection = useUIStore((s) => s.layoutDirection);
  const agentPanelOpen = useUIStore((s) => s.agentPanelOpen);
  const snapshotsOpen = useUIStore((s) => s.snapshotsOpen);

  const handleAutoLayout = (direction: 'TB' | 'LR') => {
    autoLayout(direction);
    setTimeout(() => fitView({ duration: 400, padding: 0.15 }), 100);
  };

  const handleToggleDirection = () => {
    const next = layoutDirection === 'TB' ? 'LR' : 'TB';
    useUIStore.getState().setLayoutDirection(next);
    handleAutoLayout(next);
  };

  const handleExport = () => {
    const yamlText = useDomainStore.getState().yamlText;
    exportYaml(yamlText);
  };

  const handleShare = async () => {
    const s = useDomainStore.getState();
    const yaml = exportYamlText(s);
    const encoded = await encodeShare(yaml);
    const url = `${window.location.origin}${window.location.pathname}${SHARE_HASH_PREFIX}${encoded}`;
    window.history.replaceState(null, '', url);
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = url;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    setLinkCopied(true);
    setTimeout(() => setLinkCopied(false), 2000);
  };

  const handleImport = async () => {
    const text = await importYaml();
    if (text) {
      // Safety snapshot of the outgoing model (best-effort: silently
      // skipped when the current text does not parse or storage is full).
      createSnapshot({ yamlText: exportYamlText(useDomainStore.getState()), origin: 'pre-file-import' });
      setYamlText(text);
      syncFromYaml();
    }
  };

  return (
    <div className="h-10 border-b border-themed flex items-center px-2 gap-1 shrink-0 bg-themed-card">
      <div className="flex flex-1 min-w-0 items-center gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [&>*]:shrink-0">
      <Button variant="ghost" size="icon" onClick={handleToggleLeftPanel} aria-pressed={leftPanelOpen} title="Toggle Explorer">
        <PanelLeft size={16} />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        onClick={() => useUIStore.getState().setSearchOpen(true)}
        title="Search entities (Ctrl+K)"
      >
        <Search size={16} />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        onClick={() => useUIStore.getState().setStarterOpen(true)}
        title="New model (starter picker)"
      >
        <FilePlus2 size={16} />
      </Button>

      <div className="flex items-center gap-0.5 mx-2 p-0.5 rounded-md bg-themed-muted shrink-0">
        {viewModes.map(({ mode, icon: Icon, label }) => (
          <Button
            key={mode}
            variant="ghost"
            aria-pressed={viewMode === mode}
            onClick={() => setViewMode(mode)}
            className={`flex items-center gap-1.5 px-2.5 py-1 font-medium ${
              viewMode === mode
                ? 'bg-background shadow-sm text-foreground'
                : 'text-muted-foreground hover:text-foreground'
            }`}
            title={label}
          >
            <Icon size={14} />
            <span className="hidden sm:inline">{label}</span>
          </Button>
        ))}
      </div>

      {(viewMode === 'graph' || viewMode === 'split') && (
        <>
          <Button
            variant="ghost"
            size="icon"
            aria-pressed={layoutDirection === 'LR'}
            onClick={handleToggleDirection}
            title={`Layout direction: ${layoutDirection === 'TB' ? 'top→bottom' : 'left→right'} (click to switch)`}
          >
            {layoutDirection === 'TB' ? <MoveVertical size={16} /> : <MoveHorizontal size={16} />}
          </Button>
          <Button variant="ghost" size="icon" onClick={() => handleAutoLayout(layoutDirection)} title="Auto-layout graph">
            <AlignVerticalSpaceAround size={16} />
          </Button>
        </>
      )}

      <div className="w-px h-5 bg-slate-500/30 mx-1 shrink-0" aria-hidden="true" />

      <div className="flex-1" />
      </div>

      <span
        role="status"
        aria-live="polite"
        className="text-xs px-2 select-none flex items-center gap-1.5 shrink-0 min-w-6 justify-center md:min-w-[8rem] md:justify-end"
        title={isDirty ? 'Changes are saved locally automatically' : 'All changes saved locally'}
      >
        {isDirty ? (
          <>
            <span className="w-2 h-2 rounded-full bg-amber-500 inline-block" />
            <span className="text-muted-foreground hidden md:inline">Unsaved</span>
          </>
        ) : savedAt > 0 ? (
          <>
            <Check size={12} className="text-emerald-500" />
            <span className="text-muted-foreground hidden md:inline">
              Saved {new Date(savedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
            </span>
          </>
        ) : null}
      </span>

      {wasmVersion && (
        <span
          title="Core validator version"
          className="text-xs text-muted-foreground font-mono px-2 select-none hidden lg:inline-block"
        >
          {wasmVersion}
        </span>
      )}

      <div className="w-px h-5 bg-slate-500/30 mx-1 shrink-0" aria-hidden="true" />

      <div className="flex items-center gap-1 shrink-0">
        <Button variant="ghost" size="icon" onClick={undo} disabled={!canUndo} title="Undo (Ctrl+Z)">
          <Undo2 size={16} />
        </Button>
        <Button variant="ghost" size="icon" onClick={redo} disabled={!canRedo} title="Redo (Ctrl+Shift+Z)">
          <Redo2 size={16} />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-pressed={agentPanelOpen}
          onClick={() => useUIStore.getState().setAgentPanelOpen(true)}
          title="Agent prompt pack"
        >
          <Bot size={16} />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-pressed={snapshotsOpen}
          onClick={() => useUIStore.getState().setSnapshotsOpen(true)}
          title="Snapshots"
        >
          <History size={16} />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          onClick={handleShare}
          disabled={!shareSupported()}
          title={
            shareSupported()
              ? 'Copy share link (model encoded in URL)'
              : 'Share links need a secure context (https or localhost) in a modern browser'
          }
        >
          {linkCopied ? <Check size={16} className="text-emerald-500" /> : <Link2 size={16} />}
        </Button>
        <span className="sr-only" role="status">{linkCopied ? 'Share link copied' : ''}</span>
        <Button
          variant="ghost"
          size="icon"
          onClick={() => useUIStore.getState().setGeneratePanelOpen(true)}
          disabled={!wasmGenerateAvailable()}
          title={
            wasmGenerateAvailable()
              ? 'Generate preview (WASM renderer)'
              : 'WASM renderer unavailable in this build (rebuild with make build-wasm-gui)'
          }
        >
          <Rocket size={16} />
        </Button>
        <Button variant="ghost" size="icon" onClick={handleImport} title="Import domain.yaml">
          <Upload size={16} />
        </Button>
        <Button variant="ghost" size="icon" onClick={handleExport} title="Export domain.yaml">
          <Download size={16} />
        </Button>
        <Button variant="ghost" size="icon" onClick={loadSample} title="Load sample domain">
          <FileText size={16} />
        </Button>
        <Button variant="ghost" size="icon" aria-pressed={darkMode} onClick={toggleDarkMode} title="Toggle dark mode">
          {darkMode ? <Sun size={16} /> : <Moon size={16} />}
        </Button>
        <Button variant="ghost" size="icon" aria-pressed={rightPanelOpen} onClick={handleToggleRightPanel} title="Toggle Inspector">
          <PanelRight size={16} />
        </Button>
      </div>
    </div>
  );
}
