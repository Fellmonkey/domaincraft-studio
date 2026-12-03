import { lazy, Suspense, useEffect } from 'react';
import { X } from 'lucide-react';
import { ReactFlowProvider } from '@xyflow/react';
import { useUIStore } from '@/stores/ui-store';
import { useDomainStore } from '@/stores/domain-store';
import Toolbar from './Toolbar';
import Explorer from '@/components/explorer/Explorer';
import Inspector from '@/components/inspector/Inspector';
import Canvas from '@/components/canvas/Canvas';
import ValidationErrors from './ValidationErrors';
import ApiSurface from '@/components/api/ApiSurface';
import StarterPicker from '@/components/starter/StarterPicker';
import EntitySearch from '@/components/search/EntitySearch';
import AgentPanel from '@/components/agent/AgentPanel';
import SnapshotsPanel from '@/components/snapshots/SnapshotsPanel';
import { useUndoRedo } from '@/hooks/useUndoRedo';
import { useEntitySearchHotkey } from '@/hooks/useEntitySearch';

const YamlEditor = lazy(() => import('@/components/editor/YamlEditor'));
const GeneratePanel = lazy(() => import('@/components/generate/GeneratePanel'));

function LoadingFallback() {
  return (
    <div className="flex items-center justify-center h-full w-full">
      <div className="animate-pulse motion-reduce:animate-none text-muted-foreground text-sm">Loading...</div>
    </div>
  );
}

export default function AppLayout() {
  useUndoRedo();
  useEntitySearchHotkey();
  const viewMode = useUIStore((s) => s.viewMode);
  const leftPanelOpen = useUIStore((s) => s.leftPanelOpen);
  const rightPanelOpen = useUIStore((s) => s.rightPanelOpen);
  const starterOpen = useUIStore((s) => s.starterOpen);
  const searchOpen = useUIStore((s) => s.searchOpen);

  // On narrow screens panels are overlays: start with both closed so the
  // canvas is usable on first paint, and let Esc dismiss overlays (native
  // dialogs handle their own Esc first and stop this via the dialog check).
  useEffect(() => {
    if (window.innerWidth < 1024) {
      const ui = useUIStore.getState();
      ui.setLeftPanelOpen(false);
      ui.setRightPanelOpen(false);
    }
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (document.querySelector('dialog[open]')) return;
      if (window.innerWidth >= 1024) return;
      const ui = useUIStore.getState();
      ui.setLeftPanelOpen(false);
      ui.setRightPanelOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleDrop = async (e: React.DragEvent) => {
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    e.preventDefault();
    const text = await file.text();
    const store = useDomainStore.getState();
    store.setYamlText(text);
    store.syncFromYaml();
  };

  return (
    <ReactFlowProvider>
      <div
        className="flex flex-col h-screen w-screen overflow-hidden bg-background relative"
        onDragOver={(e) => e.preventDefault()}
        onDrop={handleDrop}
      >
        <Toolbar />
        <div className="flex flex-1 min-h-0">
          <div
            className={`shrink-0 overflow-hidden transition-[width] duration-300 ease-drawer ${leftPanelOpen ? 'lg:w-64' : 'lg:w-0'}`}
            inert={!leftPanelOpen}
          >
            <div
              className={`w-64 lg:h-full border-r border-themed shrink-0 overflow-y-auto scrollbar-thin bg-themed-card transition-[transform,translate,visibility] duration-300 ease-drawer max-lg:absolute max-lg:left-0 max-lg:top-10 max-lg:bottom-0 max-lg:z-30 max-lg:shadow-xl ${
                leftPanelOpen
                  ? 'max-lg:translate-x-0 max-lg:visible [transition-delay:0ms,0ms,0ms]'
                  : 'max-lg:-translate-x-full max-lg:invisible max-lg:pointer-events-none [transition-delay:0ms,0ms,300ms]'
              }`}
            >
              <button
                type="button"
                className="hidden max-lg:flex w-full items-center justify-end px-2 py-1 text-muted-foreground hover:text-foreground"
                aria-label="Close explorer panel"
                onClick={() => useUIStore.getState().setLeftPanelOpen(false)}
              >
                <X size={16} />
              </button>
              <Explorer />
            </div>
          </div>

          <div className="flex-1 min-w-0 flex flex-col">
            {viewMode === 'api' ? (
              <div className="flex-1 min-h-0">
                <ApiSurface />
              </div>
            ) : (
              <div className="flex-1 min-h-0 flex flex-col md:flex-row">
                {(viewMode === 'graph' || viewMode === 'split') && (
                  <div className={viewMode === 'split' ? 'w-full h-1/2 md:w-1/2 md:h-full' : 'w-full h-full'}>
                    <Canvas />
                  </div>
                )}
                {(viewMode === 'code' || viewMode === 'split') && (
                  <div className={`${viewMode === 'split' ? 'w-full h-1/2 md:w-1/2 md:h-full border-t md:border-t-0 md:border-l' : 'w-full h-full'} border-themed`}>
                    <Suspense fallback={<LoadingFallback />}>
                      <YamlEditor />
                    </Suspense>
                  </div>
                )}
              </div>
            )}
            <ValidationErrors />
          </div>

          <div
            className={`shrink-0 overflow-hidden transition-[width] duration-300 ease-drawer ${rightPanelOpen ? 'lg:w-80' : 'lg:w-0'}`}
            inert={!rightPanelOpen}
          >
            <div
              className={`w-80 max-lg:w-[85vw] lg:h-full border-l border-themed shrink-0 overflow-y-auto scrollbar-thin bg-themed-card transition-[transform,translate,visibility] duration-300 ease-drawer max-lg:absolute max-lg:right-0 max-lg:top-10 max-lg:bottom-0 max-lg:z-30 max-lg:shadow-xl ${
                rightPanelOpen
                  ? 'max-lg:translate-x-0 max-lg:visible [transition-delay:0ms,0ms,0ms]'
                  : 'max-lg:translate-x-full max-lg:invisible max-lg:pointer-events-none [transition-delay:0ms,0ms,300ms]'
              }`}
            >
              <button
                type="button"
                className="hidden max-lg:flex w-full items-center justify-end px-2 py-1 text-muted-foreground hover:text-foreground"
                aria-label="Close inspector panel"
                onClick={() => useUIStore.getState().setRightPanelOpen(false)}
              >
                <X size={16} />
              </button>
              <Inspector />
            </div>
          </div>
        </div>

        <Suspense fallback={null}>
          <GeneratePanel />
        </Suspense>
        {searchOpen && <EntitySearch />}
        {starterOpen && <StarterPicker />}
        <AgentPanel />
        <SnapshotsPanel />
      </div>
    </ReactFlowProvider>
  );
}
