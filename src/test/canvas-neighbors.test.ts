import { describe, it, expect } from 'vitest';
import { relationNeighbors } from '@/lib/canvas-helpers';

const edges = [
  { source: 'Product', target: 'Category' },
  { source: 'OrderItem', target: 'Product' },
  { source: 'OrderItem', target: 'Order' },
  { source: 'User', target: 'User' }, // self-relation
];

describe('relationNeighbors', () => {
  it('collects targets and sources in both directions', () => {
    expect([...relationNeighbors(edges, 'Product')].sort()).toEqual(['Category', 'OrderItem']);
    expect([...relationNeighbors(edges, 'Order')]).toEqual(['OrderItem']);
  });

  it('includes self-relations', () => {
    expect([...relationNeighbors(edges, 'User')]).toEqual(['User']);
  });

  it('returns empty for an unconnected entity', () => {
    expect(relationNeighbors(edges, 'Tag').size).toBe(0);
  });
});
