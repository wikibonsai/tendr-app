/**
 * graph-focus behavior API — the surface a node display reads to jump to the
 * Graph view centered on a given note. Sibling to the wikilink behavior API
 * (gui/wikilinks.ts): where a wikilink click OPENS a note in the editor, a
 * node-link click OPENS (or focuses) the Graph view and CENTERS it on that note.
 *
 * Split into a settings-free module (no platform/store threading) so any view's
 * node component can request a recenter without wiring the Graph view through
 * context. The Graph view subscribes to `graphFocus` and does the centering;
 * this module only carries the request
 */

import type { Writable } from 'svelte/store';
import { writable } from 'svelte/store';

/**
 * the multiplex view type that hosts the graph — the target of a node-link
 * click. Kept here so the click surface and the view registry agree on one id
 */
export const GRAPH_VIEW = 'Graph';

export interface GraphFocusRequest {
  /** wikilink filename (stem, no extension) to center the graph on */
  filename: string;
  /**
   * monotonic token bumped on every request, so clicking the SAME node twice still
   * re-fires the Graph view's centering effect
   */
  n: number;
}

/**
 * the current recenter request. The Graph view watches this and, once its graph
 * is drawn, pans/zooms to the node whose id matches `filename`
 */
export const graphFocus: Writable<GraphFocusRequest> = writable({ filename: '', n: 0 });

let reqN = 0;

/**
 * ask the Graph view to center on `filename`. Assumes the graph is (or is about
 * to be) open — see openGraphAt() for the open-then-center flow. A blank
 * filename is a no-op
 */
export function focusGraphOn(filename: string): void {
  if (!filename) return;
  graphFocus.set({ filename, n: ++reqN });
}

/**
 * the navigate surface a node-link needs to open or focus a view; structural (not the full
 * Navigate type), so this module needs no store or context imports
 */
export interface GraphNavigate {
  openViewInMain(viewType: string): void;
}

/**
 * open the Graph view (or focus it if already open — openViewInMain de-dups),
 * then center it on `filename`. This is the whole node-link click behavior.
 * Order matters: open first so the view exists to receive the recenter, then
 * fire the focus request. A blank filename is a no-op
 */
export function openGraphAt(navigate: GraphNavigate, filename: string): void {
  if (!filename) return;
  navigate.openViewInMain(GRAPH_VIEW);
  focusGraphOn(filename);
}

// edges

/**
 * the EDGE twin of `GraphFocusRequest`: an EdgeLink click frames a reftype's edges at the
 * active note so it and every linked file in the group are in view; only the camera moves
 */
export interface GraphEdgeFocusRequest {
  /** wikilink filename stem of the shared endpoint (the active note) */
  source: string;
  /** the group's other endpoints (fore: the attr's targets; back: the sources) */
  targets: string[];
  /**
   * monotonic token — bumps per request so the same group re-fires (see
   * GraphFocusRequest.n)
   */
  n: number;
}

/**
 * the current edge-frame request. The Graph view watches this and, once drawn,
 * frames the endpoint nodes
 */
export const graphEdgeFocus: Writable<GraphEdgeFocusRequest> = writable({ source: '', targets: [], n: 0 });

let edgeReqN = 0;

/**
 * ask the Graph view to frame the `source` -> `targets` edges. Only the camera moves: no
 * link focus or hover state, and no node's glow changes. A blank source or empty targets
 * is a no-op
 */
export function focusGraphOnEdges(source: string, targets: string[]): void {
  if (!source || targets.length === 0) return;
  graphEdgeFocus.set({ source, targets, n: ++edgeReqN });
}

/**
 * open the Graph view (or focus it — openViewInMain de-dups), then frame the
 * group's edges: the click on an EdgeLink (a context view's attr-group chip, next to the
 * reftype name). Open-then-fire ordering as openGraphAt
 */
export function openGraphAtEdges(navigate: GraphNavigate, source: string, targets: string[]): void {
  if (!source || targets.length === 0) return;
  navigate.openViewInMain(GRAPH_VIEW);
  focusGraphOnEdges(source, targets);
}
