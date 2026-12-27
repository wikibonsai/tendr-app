/**
 * graph node-hover → universal hover-card bridge. treehouze emits onNodeHover(node, pos)
 * on enter (viewport pos) and (null, null) on leave; this drives the shared hover service
 * (interact/hover.ts) so a graph node shows the SAME rich HoverPreview card as every other
 * wikilink surface — ancestor/children bars, interactive collapse, zombie→ZombieHint — and
 * the service's grace period lets the cursor travel onto the card to click it. This replaces
 * the graph's old onNodePreview string tooltip (treehouze owned that DOM, so its fold arrow
 * and links were dead)
 */
import { hoverViewGate, type HoverService } from '$lib/gui/interact/hover';
import type { Tool } from '$lib/gui/tools/tool-contract';

/** the treehouze graph node — only its `id` (the target filename) is needed here */
export interface GraphHoverNode {
  id: string;
}

/** viewport-space cursor position treehouze reports for the hovered node */
export interface GraphHoverPos {
  x: number;
  y: number;
}

/**
 * build the treehouze `onNodeHover` callback: show the shared hover card for the node at
 * its viewport position, hide (debounced) on leave. `node.id` is the target filename;
 * `viewId` is the host view's id, which picks the per-view hover toggle
 */
export function makeNodeHoverHandler(
  hover: { show: HoverService['show']; hide: HoverService['hide'] },
  viewId: string | undefined,
): (node: GraphHoverNode | null, pos: GraphHoverPos | null) => void {
  return (node: GraphHoverNode | null, pos: GraphHoverPos | null): void => {
    if (node && pos) hover.show(node.id, pos.x, pos.y, viewId);
    else hover.hide();
  };
}

// the graph's hover-preview gate is ONE state — settings.views.hover.Graph — shared by
// three reflections: the settings modal's per-view Graph toggle, the hover-service gate
// (the hover service reads it from settings), and the graph pane's app-defined
// 'preview' toggle (treehouze customCtrls). The pane toggle writes here; it does NOT
// persist under views.graph (see graph-ctrls.ts stripHoverPreviewCtrl).

/**
 * read the EFFECTIVE graph hover-preview gate: the global master (wikilinks.hoverPreview)
 * overrides when off — same rule as the hover service and the settings modal's greyed
 * per-view toggles — else the per-view gate (absent → the Graph tool's `hover` default).
 * This drives treehouze's fallback node label too: anything that suppresses the card
 * must read as preview-off here, or node hover shows nothing while links keep their
 * native tooltips
 */
export function graphHoverPreviewEnabled(s: Settings, tool: Tool): boolean {
  if (s.wikilinks?.hoverPreview === false) return false;
  return hoverViewGate(s, tool);
}

/** write the tool's gate back, immutably — the pane preview toggle's onChange target */
export function setGraphHoverPreview(s: Settings, tool: Tool, on: boolean): Settings {
  return { ...s, views: { ...s.views, hover: { ...s.views?.hover, [tool.id]: on } } };
}
