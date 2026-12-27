/**
 * tests for the graph-centering geometry/policy behind Graph.svelte — the
 * "picking the points" half of centerOnEdges/centerOnFilename (the treehouze camera
 * calls stay in the component). Pure: layout predicate, centroid, edge selection
 */
import { describe, it, expect } from 'vitest';
import { positioned, centroid, edgesBetween } from '$lib/gui/tools/graph/graph-center';

describe('positioned', () => {

  it('true only for a node with finite x/y', () => {
    expect(positioned({ x: 1, y: 2 })).toBe(true);
    expect(positioned({ x: 0, y: 0, z: 5 })).toBe(true);
  });

  it('false for missing/NaN/Infinite coords or a null node', () => {
    expect(positioned(null)).toBe(false);
    expect(positioned(undefined)).toBe(false);
    expect(positioned({ x: NaN, y: 2 })).toBe(false);
    expect(positioned({ x: 1, y: Infinity })).toBe(false);
    expect(positioned({})).toBe(false);
  });

});

describe('centroid', () => {

  it('averages x/y/z across the points', () => {
    expect(centroid([{ x: 0, y: 0, z: 0 }, { x: 2, y: 4, z: 6 }])).toEqual({ x: 1, y: 2, z: 3 });
  });

  it('treats a missing z as 0', () => {
    expect(centroid([{ x: 2, y: 2 }, { x: 4, y: 4 }])).toEqual({ x: 3, y: 3, z: 0 });
  });

  it('returns the point itself for a single node', () => {
    expect(centroid([{ x: 7, y: 8, z: 9 }])).toEqual({ x: 7, y: 8, z: 9 });
  });

});

describe('edgesBetween', () => {

  const targets = new Set(['b', 'c']);

  it('keeps links connecting source↔a target, either direction', () => {
    const links = [
      { source: 'a', target: 'b' },   // a→b keep (a=source, b target)
      { source: 'c', target: 'a' },   // c→a keep (c target → a source)
      { source: 'a', target: 'z' },   // z not a target → drop
      { source: 'b', target: 'c' },   // neither endpoint is source → drop
    ];
    expect(edgesBetween(links, 'a', targets)).toEqual([
      { source: 'a', target: 'b' },
      { source: 'c', target: 'a' },
    ]);
  });

  it('handles endpoints given as node objects (treehouze resolves them post-layout)', () => {
    const links = [
      { source: { id: 'a' }, target: { id: 'b' } },
      { source: { id: 'a' }, target: { id: 'x' } },
    ];
    expect(edgesBetween(links, 'a', targets)).toEqual([{ source: { id: 'a' }, target: { id: 'b' } }]);
  });

});
