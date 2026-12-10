import { ReactFlow, Background, Controls, MiniMap, BackgroundVariant, useReactFlow } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import EntityNode from './EntityNode';
import { edgeTypes, CrowFootMarkerDefs } from '@/components/edges/edge-types';
import { useCanvasStore } from '@/stores/canvas-store';
import { useDomainStore } from '@/stores/domain-store';
import { useUIStore } from '@/stores/ui-store';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Plus, X } from 'lucide-react';

interface DiagramView {
  id: string;
  name: string;
  entities: string[];
}

const VIEWS_KEY = 'domaincraft-studio:views:v1';

function loadViews(): DiagramView[] {
  try {
    const raw = localStorage.getItem(VIEWS_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (v): v is DiagramView =>
        typeof v === 'object' && v !== null &&
        typeof (v as DiagramView).id === 'string' &&
        typeof (v as DiagramView).name === 'string' &&
        Array.isArray((v as DiagramView).entities),
    );
  } catch {
    return [];
  }
}

function saveViews(views: DiagramView[]): void {
  try {
    localStorage.setItem(VIEWS_KEY, JSON.stringify(views));
  } catch {
    // Storage unavailable/full: views simply do not persist.
  }
}
import { parseFieldDefinition } from '@/lib/yaml-parser';
import { relationNeighbors } from '@/lib/canvas-helpers';
import { useReducedMotion } from '@/lib/useReducedMotion';

const nodeTypes = { entity: EntityNode };

export default function Canvas() {
  const nodes = useCanvasStore((s) => s.nodes);
  const edges = useCanvasStore((s) => s.edges);
  const onNodesChange = useCanvasStore((s) => s.onNodesChange);
  const onEdgesChange = useCanvasStore((s) => s.onEdgesChange);
  const syncFromSchema = useCanvasStore((s) => s.syncFromSchema);
  const setSelectedNode = useCanvasStore((s) => s.setSelectedNode);
  const layoutRevision = useCanvasStore((s) => s.layoutRevision);
  const { fitView } = useReactFlow();
  const reduceMotion = useReducedMotion();
  const schemaVersion = useDomainStore((s) => s.schemaVersion);
  const entities = useDomainStore((s) => s.schema.entities);
  const selectEntity = useDomainStore((s) => s.selectEntity);
  const selectedEntity = useDomainStore((s) => s.selectedEntity);
  const darkMode = useUIStore((s) => s.darkMode);
  const setActiveTab = useUIStore((s) => s.setActiveTab);
  // -1 sentinel: the first effect must always sync from the schema. The
  // boot restore can land before this component first renders (batched with
  // setBooted), in which case schemaVersion already equals the restored
  // version and a ref initialized from it would skip the sync forever,
  // leaving the canvas empty until the next mutation.
  const prevVersionRef = useRef(-1);
  const fitRef = useRef(layoutRevision);

  useEffect(() => {
    if (schemaVersion !== prevVersionRef.current) {
      prevVersionRef.current = schemaVersion;
      syncFromSchema(entities, parseFieldDefinition);
    }
  }, [schemaVersion, entities, syncFromSchema]);

  // Refit whenever the graph is laid out fresh (sample import / auto-layout),
  // so newly-placed nodes are actually in view instead of hanging off-screen.
  useEffect(() => {
    if (layoutRevision !== fitRef.current && nodes.length > 0) {
      fitRef.current = layoutRevision;
      fitView({ padding: '20%', duration: reduceMotion ? 0 : 300 });
    }
  }, [layoutRevision, nodes.length, fitView, reduceMotion]);

  useEffect(() => {
    setSelectedNode(selectedEntity);
  }, [selectedEntity, nodes, setSelectedNode]);

  // Diagram views: named subsets (selected entity + relation neighbors at
  // creation time), persisted locally. Filtering happens on derived arrays.
  const [views, setViews] = useState<DiagramView[]>(loadViews);
  const [activeViewId, setActiveViewId] = useState<string | null>(null);
  const activeView = views.find((v) => v.id === activeViewId) ?? null;

  const createViewFromSelection = useCallback(() => {
    if (!selectedEntity) return;
    const members = new Set([selectedEntity, ...relationNeighbors(edges, selectedEntity)]);
    const view: DiagramView = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      name: `View ${views.length + 1}`,
      entities: [...members].sort(),
    };
    const next = [...views, view];
    setViews(next);
    saveViews(next);
    setActiveViewId(view.id);
  }, [selectedEntity, edges, views]);

  const deleteView = useCallback((id: string) => {
    const next = views.filter((v) => v.id !== id);
    setViews(next);
    saveViews(next);
    if (activeViewId === id) setActiveViewId(null);
  }, [views, activeViewId]);

  // Neighbor highlight: with an entity selected, its relation neighbors stay
  // lit and everything else dims. Derived display arrays — store positions
  // and drag handling are untouched. Active view filter applies first.
  const { displayNodes, displayEdges } = useMemo(() => {
    const viewSet = activeView ? new Set(activeView.entities) : null;
    const baseNodes = viewSet ? nodes.filter((n) => viewSet.has(n.id)) : nodes;
    const baseEdges = viewSet ? edges.filter((e) => viewSet.has(e.source) && viewSet.has(e.target)) : edges;
    if (!selectedEntity) return { displayNodes: baseNodes, displayEdges: baseEdges };
    const neighbors = relationNeighbors(baseEdges, selectedEntity);
    return {
      displayNodes: baseNodes.map((n) => {
        const highlight =
          n.id === selectedEntity ? 'selected' : neighbors.has(n.id) ? 'neighbor' : 'dimmed';
        return {
          ...n,
          // Dimmed nodes stay clickable (inspecting them changes the
          // neighborhood) but do not drag out from under the dim layer.
          draggable: highlight !== 'dimmed',
          data: { ...n.data, highlight },
        };
      }),
      displayEdges: baseEdges.map((e) => {
        const incident = e.source === selectedEntity || e.target === selectedEntity;
        return {
          ...e,
          animated: incident && !reduceMotion,
          style: incident ? { strokeWidth: 2 } : { opacity: 0.25 },
        };
      }),
    };
  }, [nodes, edges, selectedEntity, activeView, reduceMotion]);

  const onNodeClick = useCallback((_: React.MouseEvent, node: { data: Record<string, unknown> }) => {
    const name = node.data.name;
    if (typeof name === 'string') {
      selectEntity(name);
      setActiveTab('entities');
    }
  }, [selectEntity, setActiveTab]);

  const onPaneClick = useCallback(() => {
    selectEntity(null);
  }, [selectEntity]);

  const onEdgeClick = useCallback(
    (_: React.MouseEvent, edge: { source: string; data?: Record<string, unknown> }) => {
      selectEntity(edge.source);
      const fieldName = edge.data?.fieldName;
      if (typeof fieldName === 'string') {
        useDomainStore.getState().selectField(fieldName);
      }
      setActiveTab('entities');
    },
    [selectEntity, setActiveTab]
  );

  return (
    <div className="w-full h-full relative">
      {Object.keys(entities).length === 0 && (
        <div className="absolute inset-0 z-10 flex items-center justify-center pointer-events-none">
          <p className="text-sm text-muted-foreground text-center px-4 motion-fade-in">
            No entities yet — add one in the Explorer or press Ctrl+K
          </p>
        </div>
      )}
      {Object.keys(entities).length > 0 && (
        <div className="absolute left-2 top-2 z-20 flex flex-wrap items-center gap-1 max-w-[70%]">
          <button
            type="button"
            aria-pressed={activeView === null}
            onClick={() => setActiveViewId(null)}
            className={`rounded-full px-2 py-0.5 text-[11px] border transition-[background-color,border-color,color] duration-150 ease ${
              activeView === null
                ? 'bg-blue-500/15 border-blue-500/50 font-medium'
                : 'border-themed bg-themed-card hover:bg-accent/50'
            }`}
          >
            All
          </button>
          {views.map((view) => (
            <span
              key={view.id}
              className={`inline-flex items-center gap-0.5 rounded-full border px-2 py-0.5 text-[11px] transition-[background-color,border-color,color] duration-150 ease ${
                activeViewId === view.id
                  ? 'bg-blue-500/15 border-blue-500/50 font-medium'
                  : 'border-themed bg-themed-card hover:bg-accent/50'
              }`}
            >
              <button type="button" onClick={() => setActiveViewId(view.id)} title={`${view.entities.length} entities`}>
                {view.name}
              </button>
              <button
                type="button"
                aria-label={`Delete view ${view.name}`}
                title="Delete view"
                onClick={() => deleteView(view.id)}
                className="text-muted-foreground hover:text-foreground"
              >
                <X size={11} />
              </button>
            </span>
          ))}
          <button
            type="button"
            disabled={!selectedEntity}
            onClick={createViewFromSelection}
            title={selectedEntity ? 'Save selected entity + neighbors as a view' : 'Select an entity first'}
            className="inline-flex items-center gap-0.5 rounded-full border border-dashed border-themed bg-themed-card px-2 py-0.5 text-[11px] text-muted-foreground hover:text-foreground disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <Plus size={11} /> View
          </button>
        </div>
      )}
      <ReactFlow
        nodes={displayNodes}
        edges={displayEdges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onNodeClick={onNodeClick}
        onEdgeClick={onEdgeClick}
        onPaneClick={onPaneClick}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        panActivationKeyCode={null}
        fitView
        proOptions={{ hideAttribution: true }}
      >
        <svg width={0} height={0} style={{ position: 'absolute' }}>
          {CrowFootMarkerDefs}
        </svg>
        <Background
          variant={BackgroundVariant.Dots}
          gap={16}
          size={1}
          color={darkMode ? 'rgba(255,255,255,0.15)' : 'rgba(0,0,0,0.15)'}
        />
        <Controls />
        <MiniMap
          nodeColor={darkMode ? '#374151' : '#e5e7eb'}
          maskColor={darkMode ? 'rgba(0,0,0,0.7)' : 'rgba(255,255,255,0.7)'}
          pannable={false}
          zoomable={false}
          style={{ background: darkMode ? '#1f2937' : '#f9fafb', width: 120, height: 84 }}
        />
      </ReactFlow>
    </div>
  );
}
