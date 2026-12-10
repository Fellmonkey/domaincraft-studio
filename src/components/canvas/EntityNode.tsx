import { memo, useEffect, useRef, type ComponentType } from 'react';
import { Handle, Position, useReactFlow, type NodeProps } from '@xyflow/react';
import { Key, Lock, ShieldCheck } from 'lucide-react';
import type { ParsedField } from '@/types/domain';
import { featureConfig, type FeatureId } from '@/lib/features';
import { useUIStore } from '@/stores/ui-store';
import { useDomainStore } from '@/stores/domain-store';
import { featureIcons } from '@/lib/feature-icons';
import { getTypeIcon, formatFieldType } from '@/lib/type-icons';
import { useReducedMotion } from '@/lib/useReducedMotion';

interface EntityNodeData {
  name: string;
  fields: ParsedField[];
  features: string[];
  highlight?: 'selected' | 'neighbor' | 'dimmed';
}

const seenNodeIds = new Set<string>();
const seenFieldRows = new Set<string>();

function isEntityNodeData(data: Record<string, unknown>): data is EntityNodeData & Record<string, unknown> {
  return typeof data.name === 'string'
    && Array.isArray(data.fields)
    && Array.isArray(data.features);
}

function FieldRow({ entityName, field, typeIcon: TypeIcon }: { entityName: string; field: ParsedField; typeIcon: ComponentType<{ size?: number; className?: string }> }) {
  const freshRef = useRef<boolean | undefined>(undefined);
  if (freshRef.current === undefined) {
    const rowKey = `${entityName}:${field.name}`;
    freshRef.current = !seenFieldRows.has(rowKey);
    // eslint-disable-next-line react-hooks/refs
    if (freshRef.current) seenFieldRows.add(rowKey);
  }
  // eslint-disable-next-line react-hooks/refs
  const freshRow = freshRef.current;
  const isPrimary = field.validations?.primary === 'true';
  const isHidden = field.validations?.hidden === 'true';
  const isReadonly = field.validations?.readonly === 'true';

  return (
    <div
      className={`flex items-center gap-1.5 text-xs py-0.5 px-1 rounded hover:bg-muted/50${freshRow ? ' motion-fade-in' : ''}`}
    >
      {isPrimary ? (
        <Key size={12} className="text-yellow-500 shrink-0" />
      ) : isHidden ? (
        <Lock size={12} className="text-red-500 shrink-0" />
      ) : (
        <TypeIcon size={12} className="text-muted-foreground shrink-0" />
      )}

      <span className={`truncate ${isPrimary ? 'text-yellow-600 dark:text-yellow-400 font-medium' : 'text-foreground'}`}>
        {field.name}
      </span>

      {isReadonly && (
        <ShieldCheck size={10} className="text-sky-500 shrink-0" aria-label="Readonly (server-owned)" />
      )}

      {field.validations?.required === 'true' && (
        <span className="w-1.5 h-1.5 rounded-full bg-red-500 shrink-0" aria-label="Required" />
      )}

      <span className={`ml-auto truncate text-[10px] ${
        field.type === 'relation' ? 'text-blue-500' : 'text-muted-foreground'
      }`}>
        {formatFieldType(field)}
      </span>
    </div>
  );
}

function EntityNode({ data, selected }: NodeProps) {
  const layoutDirection = useUIStore((s) => s.layoutDirection);
  const selectEntity = useDomainStore((s) => s.selectEntity);
  const { getViewport, setViewport, fitView } = useReactFlow();
  const reduceMotion = useReducedMotion();
  const cardRef = useRef<HTMLDivElement>(null);
  const freshRef = useRef<boolean | undefined>(undefined);

  // Keyboard support lives on the React Flow node wrapper (the focusable
  // element), reached from this card via closest(). All hooks stay above
  // the early return below. Arrow keys pan the viewport opposite to the
  // key direction in screen space (Left: +40x, Right: -40x, Up: +40y,
  // Down: -40y), so content follows the intuitive drag direction.
  useEffect(() => {
    const wrapper = cardRef.current?.closest('.react-flow__node') as HTMLElement | null;
    if (!wrapper) return;

    const handler = (e: KeyboardEvent) => {
      // Only handle keys targeted at the wrapper itself, never keys from
      // an inner button/input (e.g. Space on a focused control).
      if ((e.target as HTMLElement) !== wrapper) return;

      const name = (data as Record<string, unknown>)?.name;
      const isActivate = e.key === 'Enter' || e.key === ' ' || e.key === 'Space' || e.key === 'Spacebar';
      if (isActivate) {
        if (typeof name !== 'string') return;
        e.preventDefault();
        selectEntity(name);
        useUIStore.getState().setActiveTab('entities');
        return;
      }

      const pan: Record<string, [number, number]> = {
        ArrowLeft: [40, 0],
        ArrowRight: [-40, 0],
        ArrowUp: [0, 40],
        ArrowDown: [0, -40],
      };
      const delta = pan[e.key];
      if (delta) {
        e.preventDefault();
        const viewport = getViewport();
        setViewport({ ...viewport, x: viewport.x + delta[0], y: viewport.y + delta[1] });
        return;
      }

      if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        const viewport = getViewport();
        const zoom = Math.min(2.5, Math.max(0.2, viewport.zoom * 1.1));
        setViewport({ ...viewport, zoom });
        return;
      }
      if (e.key === '-') {
        e.preventDefault();
        const viewport = getViewport();
        const zoom = Math.min(2.5, Math.max(0.2, viewport.zoom / 1.1));
        setViewport({ ...viewport, zoom });
        return;
      }
      if (e.key === '0') {
        e.preventDefault();
        fitView({ padding: '20%', duration: reduceMotion ? 0 : 300 });
      }
    };

    wrapper.addEventListener('keydown', handler);
    return () => wrapper.removeEventListener('keydown', handler);
  }, [data, selectEntity, getViewport, setViewport, fitView, reduceMotion]);

  const nodeData = data as Record<string, unknown>;
  if (!isEntityNodeData(nodeData)) return null;

  const { name, fields = [], features = [], highlight } = nodeData;
  if (freshRef.current === undefined) {
    freshRef.current = !seenNodeIds.has(name);
    // eslint-disable-next-line react-hooks/refs
    if (freshRef.current) seenNodeIds.add(name);
  }
  // eslint-disable-next-line react-hooks/refs
  const freshNode = freshRef.current;
  const activeFeatures = [...new Set(features)].filter((f): f is FeatureId => f in featureConfig);
  const isSelected = selected;
  const targetPosition = layoutDirection === 'LR' ? Position.Left : Position.Top;
  const sourcePosition = layoutDirection === 'LR' ? Position.Right : Position.Bottom;

  return (
    <div
      ref={cardRef}
      className={`entity-card rounded-lg shadow-lg min-w-[220px] max-w-[300px] transition-[opacity,background-color,border-color,box-shadow] duration-150 ease-out ${
        isSelected
          ? 'border-2 border-blue-500 bg-popover ring-2 ring-blue-500/30'
          : highlight === 'neighbor'
            ? 'border-2 border-sky-400/70 bg-popover/95'
            : highlight === 'dimmed'
              ? 'border-2 border-transparent bg-popover/95 opacity-40'
              : 'border-2 border-transparent bg-popover/95 hover:border-muted-foreground/30'
      }${freshNode ? ' motion-fade-in' : ''}`}
    >
      <Handle type="target" position={targetPosition} className="!bg-blue-500 !w-3 !h-3" />

      <div className={`rounded-t-lg px-3 py-2 flex items-center gap-2 transition-colors duration-150 ease-out ${
        isSelected ? 'bg-blue-500/10' : highlight === 'neighbor' ? 'bg-sky-400/10' : 'bg-muted'
      }`}>
        <span className="font-bold text-foreground text-sm truncate">{name}</span>
        <div className="flex gap-1 ml-auto">
          {activeFeatures.map(feat => {
            const config = featureConfig[feat];
            const Icon = featureIcons[feat];
            return (
              <span
                key={feat}
                aria-label={config.label}
                className={`${config.color} rounded p-0.5 flex items-center justify-center`}
              >
                <Icon size={12} className="text-white" />
              </span>
            );
          })}
        </div>
      </div>

      <div className="px-2 py-1.5 space-y-0.5 max-h-[250px] overflow-y-auto scrollbar-thin">
        {fields.map(field => (
          <FieldRow key={field.name} entityName={name} field={field} typeIcon={getTypeIcon(field.type)} />
        ))}
      </div>

      <Handle type="source" position={sourcePosition} className="!bg-blue-500 !w-3 !h-3" />
    </div>
  );
}

export default memo(EntityNode);
