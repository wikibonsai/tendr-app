import type { CtrlOpts, GraphDim, GraphKind } from '@wikibonsai/treehouze-viz';

/**
 * the ctrl values allowed to restore from settings.json — anything else must not
 * override the graph's defaults (see sanitizeGraphCtrls)
 */
const GRAPH_CTRL_KINDS: string[] = ['tree', 'hybrid', 'web'];
const GRAPH_CTRL_DIMS: string[] = ['2d', '3d', 'vr', 'ar'];
/**
 * NB: no 'preview' — the pane's preview toggle is app-defined (treehouze customCtrls)
 * and persists in views.hover.Graph (the shared per-view hover gate), not views.graph
 */
type GraphCtrlBool = 'fix' | 'follow' | 'glow' | 'nodesize' | 'autosync' | 'click' | 'drag' | 'hover' | 'select';
const GRAPH_CTRL_BOOLS: GraphCtrlBool[] =
  ['fix', 'follow', 'glow', 'nodesize', 'autosync', 'click', 'drag', 'hover', 'select'];

export function isGraphKind(value: unknown): value is GraphKind {
  return typeof value === 'string' && GRAPH_CTRL_KINDS.includes(value);
}

export function isGraphDim(value: unknown): value is GraphDim {
  return typeof value === 'string' && GRAPH_CTRL_DIMS.includes(value);
}

/**
 * keep only known ctrl keys with valid values. The saved blob is spread OVER the
 * graph's defaults (incl. `kind: 'hybrid'`), so a stale/corrupted settings.json —
 * or a ctrl snapshot that ever got persisted mid-init — must not smuggle in an
 * invalid kind/dim the user never chose
 */
export function sanitizeGraphCtrls(raw: GraphViewSettings): CtrlOpts {
  const out: CtrlOpts = {};
  if (isGraphKind(raw.kind)) out.kind = raw.kind;
  if (isGraphDim(raw.dim)) out.dim = raw.dim;
  for (const key of GRAPH_CTRL_BOOLS) {
    const val: unknown = raw[key];
    if (typeof val === 'boolean') out[key] = val;
  }
  return out;
}

/**
 * getCtrls() snapshots include the pane's app-defined 'preview' toggle, but that state
 * lives in views.hover.Graph (see graph-hover.ts) — strip it before persisting to
 * views.graph so the two stores can't grow drifting twins
 */
export function stripHoverPreviewCtrl(ctrls: GraphViewSettings): GraphViewSettings {
  const { preview: _preview, ...rest } = ctrls;
  return rest;
}
