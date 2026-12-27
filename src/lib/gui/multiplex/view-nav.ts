/**
 * directional pane (view) navigation.
 *
 * Given the active pane and the geometry of all panes, pick the pane to focus
 * when moving in a direction — the geometrically-nearest pane on that side,
 * biased toward panes aligned along the perpendicular axis (so ⌘⌥⇧→ from a
 * left pane lands on the pane directly to its right, not a far corner)
 */

export type Direction = 'up' | 'down' | 'left' | 'right';

export interface PaneRect {
  id: string;
  left: number;
  top: number;
  width: number;
  height: number;
}

/** length of the overlap between two 1-D spans (negative when they don't overlap) */
function spanOverlap(s1: number, e1: number, s2: number, e2: number): number {
  return Math.min(e1, e2) - Math.max(s1, s2);
}

/** id of the pane to focus in `dir` from `activeId`, or null if none lies that way */
export function pickAdjacentPane(activeId: string, panes: PaneRect[], dir: Direction): string | null {
  const active = panes.find(p => p.id === activeId);
  if (!active) return null;
  const aL = active.left, aR = active.left + active.width;
  const aT = active.top, aB = active.top + active.height;
  const aCx = aL + active.width / 2, aCy = aT + active.height / 2;

  interface Cand { id: string; gap: number; overlap: number; primary: number; perp: number; }
  const cands: Cand[] = [];
  for (const p of panes) {
    if (p.id === activeId) continue;
    const pL = p.left, pR = p.left + p.width;
    const pT = p.top, pB = p.top + p.height;
    const pCx = pL + p.width / 2, pCy = pT + p.height / 2;

    let inDir: boolean, gap: number, overlap: number, primary: number, perp: number;
    if (dir === 'right')      { inDir = pCx > aCx; gap = pL - aR; overlap = spanOverlap(aT, aB, pT, pB); primary = pCx - aCx; perp = Math.abs(pCy - aCy); }
    else if (dir === 'left')  { inDir = pCx < aCx; gap = aL - pR; overlap = spanOverlap(aT, aB, pT, pB); primary = aCx - pCx; perp = Math.abs(pCy - aCy); }
    else if (dir === 'down')  { inDir = pCy > aCy; gap = pT - aB; overlap = spanOverlap(aL, aR, pL, pR); primary = pCy - aCy; perp = Math.abs(pCx - aCx); }
    else                      { inDir = pCy < aCy; gap = aT - pB; overlap = spanOverlap(aL, aR, pL, pR); primary = aCy - pCy; perp = Math.abs(pCx - aCx); } // up
    if (!inDir) continue;
    cands.push({ id: p.id, gap, overlap, primary, perp });
  }
  if (!cands.length) return null;

  // Prefer panes that share the perpendicular span with the active pane (a real
  // neighbor on that side): among them the nearest leading edge wins, then the
  // largest overlap, then the closest perpendicular center. This lands on the
  // adjacent pane even when a farther pane happens to be centre-aligned.
  const neighbors = cands.filter(c => c.overlap > 0);
  if (neighbors.length) {
    neighbors.sort((a, b) => a.gap - b.gap || b.overlap - a.overlap || a.perp - b.perp);
    return neighbors[0].id;
  }
  // No perpendicular overlap (diagonal layout) → nearest by center in the direction.
  cands.sort((a, b) => a.primary - b.primary || a.perp - b.perp);
  return cands[0].id;
}

/**
 * content item types — a document/file view (Editor text, Media file). Everything
 * else is a TOOL pane (FileTree, Search, Graph, Context*, …)
 */
export const CONTENT_ITEM_TYPES: ReadonlySet<string> = new Set(['Editor', 'Media']);

/**
 * whether ⌘W may close this tab (I1): CONTENT tabs (documents / files) close;
 * tool panes are protected — closing them via ⌘W is a surprise. An unknown type
 * defaults to protected
 */
export function isClosableTab(itemType: string): boolean {
  return CONTENT_ITEM_TYPES.has(itemType);
}
