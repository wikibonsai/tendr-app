/**
 * reveal the file tree's index log (the refused index toast's action, the knowtree's "Show in
 * file tree" button): the file tree tab comes forward and its status badge is asked to open
 * its popover (tools/tree/reveal.ts)
 */
import type { MultiplexStore } from '$lib/gui/context';
import type { LogReveal } from '$lib/gui/state/log-reveal';
import type { Sidebars } from '$lib/gui/state/sidebars';
import { revealTreeLog } from '../reveal';
import type { TreeView } from '../reveal';

const FILE_TREE: TreeView = { type: 'FileTree', title: 'File Tree' };

export function revealIndexLog(
  multiplex: MultiplexStore,
  reveal: LogReveal,
  sidebars: Sidebars,
): void {
  revealTreeLog(multiplex, FILE_TREE, reveal, sidebars);
}
