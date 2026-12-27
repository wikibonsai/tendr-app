/**
 * revealing the index log (the refused index toast's action): the file tree tab becomes
 * active in its pane, or opens in a pane when the layout has none, and the log is asked
 * to expand
 */
import { describe, it, expect, vi } from 'vitest';
import type { MockInstance } from 'vitest';
import { get } from 'svelte/store';
import { createMultiplexStore } from '$lib/gui/multiplex/store';
import { createLogReveal, type LogReveal } from '$lib/gui/state/log-reveal';
import { createSidebars, type Sidebars } from '$lib/gui/state/sidebars';
import { revealIndexLog } from '$lib/gui/tools/tree/file/reveal-log';

type Multiplex = ReturnType<typeof createMultiplexStore>;

/** the pane holding a FileTree tab, and that tab's id */
function fileTreeTab(m: Multiplex): { node: MultiplexNode; itemId: string } | null {
  const node: MultiplexNode | null = m.findFirstNodeWithViewType('FileTree');
  const itemId: string | undefined = node?.itemIds?.find((id: string): boolean => m.getItemType(id) === 'FileTree');
  return (node && itemId) ? { node, itemId } : null;
}

describe('revealIndexLog', () => {

  it('the file tree tab becomes active in its pane, and the log is asked to expand', () => {
    const m: Multiplex = createMultiplexStore((): void => {});
    const tab = fileTreeTab(m)!;
    m.addItem(tab.node.id, 'other-tab', 'Search', 'Search');   // another tab takes the pane
    expect(m.getNode(tab.node.id)?.activeItemId).toBe('other-tab');
    const reveal: LogReveal = createLogReveal();

    revealIndexLog(m, reveal, createSidebars());

    expect(m.getNode(tab.node.id)?.activeItemId).toBe(tab.itemId);
    expect(get(reveal)).toBe(true);
  });

  it('a reveal after the log took the last one asks again', () => {
    const m: Multiplex = createMultiplexStore((): void => {});
    const reveal: LogReveal = createLogReveal();
    revealIndexLog(m, reveal, createSidebars());
    reveal.take();   // the log expanded and took the request
    revealIndexLog(m, reveal, createSidebars());
    expect(get(reveal)).toBe(true);
  });

  it('the file tree in a sidebar: that sidebar is asked to show', () => {
    const m: Multiplex = createMultiplexStore((): void => {});
    const sidebars: Sidebars = createSidebars();
    const show: MockInstance = vi.spyOn(sidebars, 'reveal');
    revealIndexLog(m, createLogReveal(), sidebars);
    expect(show).toHaveBeenCalledWith('left');   // the default layout keeps the file tree on the left
  });

  // edge
  it('the file tree in the main column: no sidebar is asked to show', () => {
    const m: Multiplex = createMultiplexStore((): void => {});
    const tab = fileTreeTab(m)!;
    m.rmItem(tab.node.id, tab.itemId);
    const main: MultiplexNode = m.getRootNode().children![1];
    const view: MultiplexNode = m.findFirstNodeWithViewType('Editor') ?? main;
    m.addItem(view.id, 'main-tree', 'FileTree', 'File Tree');
    const sidebars: Sidebars = createSidebars();
    const show: MockInstance = vi.spyOn(sidebars, 'reveal');
    revealIndexLog(m, createLogReveal(), sidebars);
    expect(show).not.toHaveBeenCalled();
  });

  it('no file tree tab: one opens in a pane, active', () => {
    const m: Multiplex = createMultiplexStore((): void => {});
    const tab = fileTreeTab(m)!;
    m.rmItem(tab.node.id, tab.itemId);
    expect(fileTreeTab(m)).toBeNull();

    revealIndexLog(m, createLogReveal(), createSidebars());

    const opened = fileTreeTab(m)!;
    expect(opened).not.toBeNull();
    expect(m.getNode(opened.node.id)?.activeItemId).toBe(opened.itemId);
  });

  // failure
  it('no pane can hold it: throws, so the toast reports the failed open', () => {
    const m: Multiplex = createMultiplexStore((): void => {});
    const empty = { ...m, findFirstNodeWithViewType: (): MultiplexNode | null => null } as Multiplex;
    expect(() => revealIndexLog(empty, createLogReveal(), createSidebars())).toThrow(/no pane/);
  });

});
