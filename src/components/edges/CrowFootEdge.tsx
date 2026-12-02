import { memo, useRef } from 'react';
import { BaseEdge, getBezierPath, type EdgeProps } from '@xyflow/react';

interface CrowFootData {
  sourceCardinality?: 'one' | 'many';
  targetCardinality?: 'one' | 'many';
}

const seenEdgeIds = new Set<string>();

function CrowFootEdgeInner({
  id,
  source,
  target,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  data,
  style,
  label,
}: EdgeProps) {
  const freshRef = useRef<boolean | undefined>(undefined);
  // Self-referencing relation: source and target handles sit on the same node
  // (bottom source, top target), so a bezier between them collapses to a line
  // behind the node. Draw an explicit loop arcing out to the right instead.
  const isSelfLoop = source === target;
  const [edgePath, labelX, labelY] = isSelfLoop
    ? [
        `M ${sourceX} ${sourceY} C ${sourceX + 90} ${sourceY}, ${targetX + 90} ${targetY}, ${targetX} ${targetY}`,
        sourceX + 95,
        (sourceY + targetY) / 2,
      ]
    : getBezierPath({
        sourceX,
        sourceY,
        targetX,
        targetY,
        sourcePosition,
        targetPosition,
      });

  const crowData = (data ?? {}) as CrowFootData;
  const sourceCardinality = crowData.sourceCardinality ?? 'one';
  const targetCardinality = crowData.targetCardinality ?? 'many';

  if (freshRef.current === undefined) {
    freshRef.current = !seenEdgeIds.has(id);
    // eslint-disable-next-line react-hooks/refs
    if (freshRef.current) seenEdgeIds.add(id);
  }
  // eslint-disable-next-line react-hooks/refs
  const fresh = freshRef.current;

  return (
    <>
      <BaseEdge
        id={id}
        path={edgePath}
        markerStart={`url(#crow-foot-${sourceCardinality})`}
        markerEnd={`url(#crow-foot-${targetCardinality})`}
        style={{ stroke: 'hsl(var(--muted-foreground))', ...style, ...(fresh ? { animation: 'motion-fade-in 180ms var(--ease-out)' } : {}) }}
      />
      {typeof label === 'string' && (
        <text
          x={labelX}
          y={labelY}
          textAnchor="middle"
          dominantBaseline="middle"
          className="react-flow__edgelabel"
          style={{
            fontSize: 10,
            fill: 'hsl(var(--muted-foreground))',
            paintOrder: 'stroke',
            stroke: 'hsl(var(--card))',
            strokeWidth: 3,
            ...(fresh ? { animation: 'motion-fade-in 180ms var(--ease-out)' } : {}),
          }}
        >
          {label}
        </text>
      )}
    </>
  );
}

const CrowFootEdge = memo(CrowFootEdgeInner);
export default CrowFootEdge;
