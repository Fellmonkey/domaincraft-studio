import { ReactFlow, Background, Controls, MiniMap, BackgroundVariant, useReactFlow } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import EntityNode from './EntityNode';
import { edgeTypes, CrowFootMarkerDefs } from '@/components/edges/edge-types';
import { useCanvasStore } from '@/stores/canvas-store';
import { useDomainStore } from '@/stores/domain-store';
import { useUIStore } from '@/stores/ui-store';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { parseFieldDefinition } from '@/lib/yaml-parser';
import { relationNeighbors } from '@/lib/canvas-helpers';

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
      fitView({ padding: 0.2, duration: 300 });
    }
  }, [layoutRevision, nodes.length, fitView]);

  useEffect(() => {
    setSelectedNode(selectedEntity);
  }, [selectedEntity, nodes, setSelectedNode]);

  // Neighbor highlight: with an entity selected, its relation neighbors stay
  // lit and everything else dims. Derived display arrays — store positions
  // and drag handling are untouched.
  const { displayNodes, displayEdges } = useMemo(() => {
    if (!selectedEntity) return { displayNodes: nodes, displayEdges: edges };
    const neighbors = relationNeighbors(edges, selectedEntity);
    return {
      displayNodes: nodes.map((n) => {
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
      displayEdges: edges.map((e) => {
        const incident = e.source === selectedEntity || e.target === selectedEntity;
        return {
          ...e,
          animated: incident,
          style: incident ? { strokeWidth: 2 } : { opacity: 0.25 },
        };
      }),
    };
  }, [nodes, edges, selectedEntity]);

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
          <p className="text-sm text-muted-foreground text-center px-4">
            No entities yet — add one in the Explorer or press Ctrl+K
          </p>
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
