/**
 * splitAndFocus — the ONE action every split trigger shares (⋯-view-menu,
 * ⌘⇧E / ⌘⇧D hotkeys). A trigger does only trigger-specific work (resolve which
 * node to split); the split + focus-the-new-pane lives HERE, so the triggers
 * can't drift.
 *
 * Returns the new view's id, or null when nothing split (e.g. a fixed container)
 */
import type { Writable } from 'svelte/store';
import type { MultiplexStore } from '$lib/gui/context';

export function splitAndFocus(
  multiplex: MultiplexStore,
  activeNodeId: Writable<string>,
  nodeId: string,
  direction: 'horizontal' | 'vertical',
): string | null {
  const newViewId: string | null = multiplex.splitNode(nodeId, direction);
  if (newViewId) activeNodeId.set(newViewId);
  return newViewId;
}
