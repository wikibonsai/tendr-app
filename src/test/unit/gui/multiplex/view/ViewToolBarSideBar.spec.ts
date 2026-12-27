import { describe, it, expect, afterEach } from 'vitest';
import { mount, unmount, flushSync } from 'svelte';
import { get, writable } from 'svelte/store';
import ViewToolBarSideBar from '$lib/gui/multiplex/view/ViewToolBarSideBar.svelte';
import { CTX, type MultiplexStore } from '$lib/gui/context';
import { createMultiplexStore } from '$lib/gui/multiplex/store';
import { createSidebars } from '$lib/gui/state/sidebars';
import { createDragDropIndicator } from '$lib/gui/state';
import { createToolAdapter, type ToolAdapter } from '$lib/gui/tools/tool-adapter';
import type { Tool } from '$lib/gui/tools/tool-contract';

/**
 * the sidebar icon strip. Pins: a tab's icon and tooltip follow its item type, and
 * they follow it through a layout reload that keeps the tab's id while changing its
 * type (the store's items Map is not tracked, so the strip must re-read each tab's
 * type under the layout store)
 */

const FILES: Tool = { id: 'FileTree', title: 'Files', tag: 'file-tree-view', icon: '<svg data-icon="files"></svg>' };
const KNOWTREE: Tool = { id: 'Knowtree', title: 'Knowtree', tag: 'knowtree-view', icon: '<svg data-icon="knowtree"></svg>' };
const SEARCH: Tool = { id: 'Search', title: 'Search', tag: 'search-view', icon: '<svg data-icon="search"></svg>' };

interface Strip {
  multiplex: MultiplexStore;
  /** the left sidebar view's tab ids, in strip order (FileTree, Knowtree, Search) */
  tabIds: string[];
  buttons: () => HTMLButtonElement[];
}

let mounted: ReturnType<typeof mount> | null = null;

/** reload the layout with one tab retyped in place: same id, new type, as the workspace load path does */
function reload(multiplex: MultiplexStore, itemId: string, type: string): void {
  const snap = multiplex.snapshotLayout();
  snap.items = snap.items.map((item: any) => (item.id === itemId ? { ...item, type } : item));
  multiplex.applyLayout(snap);
  flushSync();
}

/** mounts the left sidebar strip; `knowtreeAs` retypes its knowtree tab before the mount */
function setup(knowtreeAs: string = 'Knowtree'): Strip {
  const multiplex: MultiplexStore = createMultiplexStore((): void => {});
  const adapter: ToolAdapter = createToolAdapter();
  for (const tool of [FILES, KNOWTREE, SEARCH]) adapter.register(tool);
  const node: MultiplexNode = get(multiplex).children[0].children[0];
  reload(multiplex, (node.itemIds ?? [])[1], knowtreeAs);
  mounted = mount(ViewToolBarSideBar, {
    target: document.body,
    props: { node, tabsContainer: document.createElement('div') },
    context: new Map<string, unknown>([
      [CTX.MULTIPLEX, multiplex],
      [CTX.DOCUMENTS, writable({})],
      [CTX.TOOL_ADAPTER, adapter],
      [CTX.SIDEBARS, createSidebars()],
      [CTX.DRAG_DROP_INDICATOR, createDragDropIndicator()],
    ]),
  });
  flushSync();
  return {
    multiplex,
    tabIds: node.itemIds ?? [],
    buttons: (): HTMLButtonElement[] => [...document.body.querySelectorAll<HTMLButtonElement>('.icon-tab')],
  };
}

function iconOf(button: HTMLButtonElement): string | null {
  return button.querySelector('svg')?.getAttribute('data-icon') ?? null;
}

afterEach(() => {
  if (mounted) unmount(mounted);
  mounted = null;
});

/** the strip mounts with its knowtree tab typed `from`, a reload retypes it `to`, and its button is read again */
const retyped = (from: string, to: string) => (expected: { icon: string | null; tooltip: string }) => (): void => {
  const strip: Strip = setup(from);
  const before: HTMLButtonElement = strip.buttons()[1];
  reload(strip.multiplex, strip.tabIds[1], to);
  const after: HTMLButtonElement = strip.buttons()[1];
  expect(after).toBe(before);
  expect(iconOf(after)).toBe(expected.icon);
  expect(after.title).toBe(expected.tooltip);
};

describe('ViewToolBarSideBar', () => {

  it('renders each tab with its tool icon and title', () => {
    const strip: Strip = setup();
    expect(strip.buttons().map(iconOf)).toEqual(['files', 'knowtree', 'search']);
    expect(strip.buttons().map((b: HTMLButtonElement): string => b.title)).toEqual(['Files', 'Knowtree', 'Search']);
  });

  it('a tab retyped in place by a layout reload shows the new type\'s icon on the same button',
    retyped('SemTree', 'Knowtree')({ icon: 'knowtree', tooltip: 'Knowtree' }));

  it('a tab retyped between two registered tools swaps icon and tooltip',
    retyped('Knowtree', 'Search')({ icon: 'search', tooltip: 'Search' }));

  it('EDGE: a type with no registered tool renders no icon and is titled by its type',
    retyped('Knowtree', 'SemTree')({ icon: null, tooltip: 'SemTree' }));

  it('EDGE: an unchanged tab keeps its button and icon through the reload', () => {
    const strip: Strip = setup();
    const before: HTMLButtonElement = strip.buttons()[0];
    reload(strip.multiplex, strip.tabIds[1], 'SemTree');
    const after: HTMLButtonElement = strip.buttons()[0];
    expect(after).toBe(before);
    expect(iconOf(after)).toBe('files');
    expect(after.title).toBe('Files');
  });

});
