/**
 * reveal the knowtree log (the knowtree build failed toast's action): the knowtree tab
 * comes forward and its status badge is asked to open its popover (tools/tree/reveal.ts)
 */
import type { MultiplexStore } from '$lib/gui/context';
import type { LogReveal } from '$lib/gui/state/log-reveal';
import type { Sidebars } from '$lib/gui/state/sidebars';
import { revealTreeLog } from '../reveal';
import type { TreeView } from '../reveal';

const KNOWTREE: TreeView = { type: 'Knowtree', title: 'Knowledge Tree' };

export function revealKnowtreeLog(
  multiplex: MultiplexStore,
  reveal: LogReveal,
  sidebars: Sidebars,
): void {
  revealTreeLog(multiplex, KNOWTREE, reveal, sidebars);
}
