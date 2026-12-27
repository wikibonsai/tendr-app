/**
 * revealing the knowtree log (the knowtree build failed toast's action): the knowtree tab
 * becomes active in its pane, or opens in a pane when the layout has none, and the log is
 * asked to open
 */
import { describe, it, expect, vi } from 'vitest';
import type { MockInstance } from 'vitest';
import { get } from 'svelte/store';
import { createMultiplexStore } from '$lib/gui/multiplex/store';
import { createLogReveal, type LogReveal } from '$lib/gui/state/log-reveal';
import { createSidebars, type Sidebars } from '$lib/gui/state/sidebars';
import { revealKnowtreeLog } from '$lib/gui/tools/tree/know/reveal-log';

type Multiplex = ReturnType<typeof createMultiplexStore>;

/** the pane holding a Knowtree tab, and that tab's id */
function knowtreeTab(m: Multiplex): { node: MultiplexNode; itemId: string } | null {
  const node: MultiplexNode | null = m.findFirstNodeWithViewType('Knowtree');
  const itemId: string | undefined = node?.itemIds?.find((id: string): boolean => m.getItemType(id) === 'Knowtree');
  return (node && itemId) ? { node, itemId } : null;
}

describe('revealKnowtreeLog', () => {

  it('the knowtree tab becomes active in its pane, and the log is asked to open', () => {
    const m: Multiplex = createMultiplexStore((): void => {});
    const tab = knowtreeTab(m)!;
    m.addItem(tab.node.id, 'other-tab', 'Search', 'Search');   // another tab takes the pane
    expect(m.getNode(tab.node.id)?.activeItemId).toBe('other-tab');
    const reveal: LogReveal = createLogReveal();

    revealKnowtreeLog(m, reveal, createSidebars());

    expect(m.getNode(tab.node.id)?.activeItemId).toBe(tab.itemId);
    expect(get(reveal)).toBe(true);
  });

  it('the knowtree in a sidebar: that sidebar is asked to show', () => {
    const m: Multiplex = createMultiplexStore((): void => {});
    const sidebars: Sidebars = createSidebars();
    const show: MockInstance = vi.spyOn(sidebars, 'reveal');
    revealKnowtreeLog(m, createLogReveal(), sidebars);
    expect(show).toHaveBeenCalledWith('left');   // the default layout keeps the knowtree on the left
  });

  // edge

  it('no knowtree tab: one opens in a pane, active', () => {
    const m: Multiplex = createMultiplexStore((): void => {});
    const tab = knowtreeTab(m)!;
    m.rmItem(tab.node.id, tab.itemId);
    expect(knowtreeTab(m)).toBeNull();

    revealKnowtreeLog(m, createLogReveal(), createSidebars());

    const opened = knowtreeTab(m)!;
    expect(opened).not.toBeNull();
    expect(m.getNode(opened.node.id)?.activeItemId).toBe(opened.itemId);
  });

  // error

  it('no pane can hold it: throws, so the toast reports the failed open', () => {
    const m: Multiplex = createMultiplexStore((): void => {});
    const empty = { ...m, findFirstNodeWithViewType: (): MultiplexNode | null => null } as Multiplex;
    expect(() => revealKnowtreeLog(empty, createLogReveal(), createSidebars())).toThrow(/no pane/);
  });

});
