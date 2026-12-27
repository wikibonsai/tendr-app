/**
 * reveal a tree's log (a toast's action, a button pointing at the other tree): the tree's
 * tab becomes active in its pane, or opens in the first pane that can hold it, and the
 * tree's status badge is asked to open its popover through `reveal`, which holds the request
 * until the tree takes it (state/log-reveal.ts). A tree in a sidebar shows that sidebar
 * through `sidebars` (a collapsed one expands, state/sidebars.ts)
 */
import { v4 as uuidv4 } from 'uuid';
import type { MultiplexStore } from '$lib/gui/context';
import type { LogReveal } from '$lib/gui/state/log-reveal';
import type { SidebarSide } from '$lib/gui/state/sidebar-layout';
import type { Sidebars } from '$lib/gui/state/sidebars';

/** the tree view as the multiplex registers it: its view type and the title a new tab takes */
export interface TreeView {
  type: string;
  title: string;
}

/** the root's children are the left sidebar, the main column, and the right sidebar */
const SIDES: (SidebarSide | null)[] = ['left', null, 'right'];

/** the sidebar a pane sits in, or null in the main column */
function sideOf(multiplex: MultiplexStore, node: MultiplexNode): SidebarSide | null {
  const rootId: string = multiplex.getRootNode().id;
  let top: MultiplexNode = node;
  let parent: MultiplexNode | null = multiplex.findParent(top.id);
  while (parent && parent.id !== rootId) {
    top = parent;
    parent = multiplex.findParent(top.id);
  }
  const at: number = multiplex.getRootNode().children?.findIndex((c: MultiplexNode): boolean => c.id === top.id) ?? -1;
  return SIDES[at] ?? null;
}

export function revealTreeLog(
  multiplex: MultiplexStore,
  view: TreeView,
  reveal: LogReveal,
  sidebars: Sidebars,
): void {
  const node: MultiplexNode | null = multiplex.findFirstNodeWithViewType(view.type);
  if (!node) throw new Error(`no pane can hold the ${view.title.toLowerCase()}`);
  const itemId: string | undefined = node.itemIds?.find((id: string): boolean => multiplex.getItemType(id) === view.type);
  if (itemId) {
    multiplex.setActiveItem(node.id, itemId);
  } else {
    multiplex.addItem(node.id, uuidv4(), view.type, view.title);
  }
  const side: SidebarSide | null = sideOf(multiplex, node);
  if (side) sidebars.reveal(side);
  reveal.request();
}
