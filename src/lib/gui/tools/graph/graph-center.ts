/**
 * graph-centering geometry/policy, extracted from Graph.svelte — the "picking the
 * points" half of centerOnEdges/centerOnFilename. Pure (given the graph data);
 * the treehouze camera moves (centerNode/centerLink/runnerLinks) stay in the component
 */

export interface GraphPoint {
  x: number;
  y: number;
  z?: number;
}

/** an edge endpoint is either a raw id or the resolved node object (post-layout) */
type Endpoint = string | { id: string };
export interface GraphEdge {
  source: Endpoint;
  target: Endpoint;
}

/** a node treehouze has laid out (finite coords) — safe to center the camera on */
export function positioned(n: Partial<GraphPoint> | null | undefined): boolean {
  return !!n && isFinite(n.x as number) && isFinite(n.y as number);
}

/**
 * the centroid of the given points (x/y/z averaged, missing z counts as 0). caller
 * guarantees a non-empty list
 */
export function centroid(nodes: GraphPoint[]): GraphPoint {
  const n: number = nodes.length;
  return {
    x: nodes.reduce((s: number, p: GraphPoint) => s + p.x, 0) / n,
    y: nodes.reduce((s: number, p: GraphPoint) => s + p.y, 0) / n,
    z: nodes.reduce((s: number, p: GraphPoint) => s + (p.z ?? 0), 0) / n,
  };
}

/**
 * the links directly connecting `source` to any node in `targets` (either direction).
 * endpoints may be raw ids or resolved node objects
 */
export function edgesBetween<E extends GraphEdge>(links: readonly E[], source: string, targets: Set<string>): E[] {
  const endId = (e: Endpoint): string => (typeof e === 'object' ? e.id : e);
  return links.filter((l: E) => {
    const s: string = endId(l.source);
    const t: string = endId(l.target);
    return (s === source && targets.has(t)) || (t === source && targets.has(s));
  });
}
