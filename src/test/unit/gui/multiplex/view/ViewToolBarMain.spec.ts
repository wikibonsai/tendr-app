import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mount, unmount, flushSync, tick } from 'svelte';
import { get, writable } from 'svelte/store';
import ViewToolBarMain from '$lib/gui/multiplex/view/ViewToolBarMain.svelte';
import { CTX, type MultiplexStore } from '$lib/gui/context';
import { createMultiplexStore } from '$lib/gui/multiplex/store';
import { createDragDropIndicator } from '$lib/gui/state';
import { createViewActionStore } from '$lib/gui/state/view';
import { createConfirm } from '$lib/gui/interact/confirm';
import { createToasts } from '$lib/gui/interact/toast';
import { createToolAdapter, type ToolAdapter } from '$lib/gui/tools/tool-adapter';
import type { Tool } from '$lib/gui/tools/tool-contract';

/**
 * the main view tab strip. Pins: a tab's title and leading icon follow its item type,
 * and they follow it through a layout reload that keeps the tab's id while changing
 * its type (the store's items Map is not tracked, so the strip must re-read each
 * tab's type under the layout store). File tabs stay text-only, titled by their document
 */

const KNOWTREE: Tool = { id: 'Knowtree', title: 'Knowtree', tag: 'knowtree-view', icon: '<svg data-icon="knowtree"></svg>' };
const SEARCH: Tool = { id: 'Search', title: 'Search', tag: 'search-view', icon: '<svg data-icon="search"></svg>' };

const TOOL_TAB: string = 'tool-tab';
const DOC_TAB: string = 'doc-tab';

interface Strip {
  multiplex: MultiplexStore;
  tabs: () => HTMLElement[];
}

let mounted: ReturnType<typeof mount> | null = null;

/**
 * jsdom lacks ResizeObserver and scrollIntoView; the strip observes its own box to
 * dock the + button and scrolls the active tab into view
 */
class StubResizeObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}
beforeEach(() => {
  vi.stubGlobal('ResizeObserver', StubResizeObserver);
  HTMLElement.prototype.scrollIntoView = (): void => {};
});

/** reload the layout with one tab retyped in place: same id, new type, as the workspace load path does */
function reload(multiplex: MultiplexStore, itemId: string, type: string): void {
  const snap = multiplex.snapshotLayout();
  snap.items = snap.items.map((item: any) => (item.id === itemId ? { ...item, type } : item));
  multiplex.applyLayout(snap);
  flushSync();
}

/** mounts the main strip with a tool tab typed `toolTabAs` and an editor tab on notes.md */
function setup(toolTabAs: string = 'Knowtree'): Strip {
  const multiplex: MultiplexStore = createMultiplexStore((): void => {});
  const adapter: ToolAdapter = createToolAdapter();
  for (const tool of [KNOWTREE, SEARCH]) adapter.register(tool);
  const node: MultiplexNode = get(multiplex).children[1].children[0];
  multiplex.addItem(node.id, TOOL_TAB, toolTabAs);
  multiplex.addItem(node.id, DOC_TAB, 'Editor', 'notes.md');
  mounted = mount(ViewToolBarMain, {
    target: document.body,
    props: { node, tabsContainer: document.createElement('div') },
    context: new Map<string, unknown>([
      [CTX.MULTIPLEX, multiplex],
      [CTX.DOCUMENTS, writable({ [DOC_TAB]: { filename: 'notes.md' } })],
      [CTX.TOOL_ADAPTER, adapter],
      [CTX.DRAG_DROP_INDICATOR, createDragDropIndicator()],
      [CTX.OPEN_VIEW_MENU, writable<string | null>(null)],
      [CTX.PLATFORM, {}],
      [CTX.CONFIRM, createConfirm({ isSilenced: (): boolean => false, setSilenced: vi.fn() })],
      [CTX.SETTINGS, writable({ path: '/vault' })],
      [CTX.FILE_OPS, {}],
      [CTX.TOASTS, createToasts()],
      [CTX.ACTIVE_NODE_ID, writable('')],
      [CTX.CUSTOM_VIEW_ACTIONS, createViewActionStore()],
    ]),
  });
  flushSync();
  return {
    multiplex,
    tabs: (): HTMLElement[] => [...document.body.querySelectorAll<HTMLElement>('.tab')],
  };
}

function iconOf(tab: HTMLElement): string | null {
  return tab.querySelector('.tab-icon svg')?.getAttribute('data-icon') ?? null;
}

function titleOf(tab: HTMLElement): string {
  return tab.querySelector('.tab-title')?.textContent ?? '';
}

afterEach(() => {
  if (mounted) unmount(mounted);
  mounted = null;
});

/** the strip mounts with its tool tab typed `from`, a reload retypes it `to`, and the tab is read again */
const retyped = (from: string, to: string) => (expected: { icon: string | null; title: string }) => (): void => {
  const strip: Strip = setup(from);
  const before: HTMLElement = strip.tabs()[0];
  reload(strip.multiplex, TOOL_TAB, to);
  const after: HTMLElement = strip.tabs()[0];
  expect(after).toBe(before);
  expect(iconOf(after)).toBe(expected.icon);
  expect(titleOf(after)).toBe(expected.title);
  expect(after.title).toBe(expected.title);
};

describe('ViewToolBarMain', () => {

  it('renders a tool tab with its icon and title, and a file tab text-only by filename', () => {
    const strip: Strip = setup();
    expect(strip.tabs().map(iconOf)).toEqual(['knowtree', null]);
    expect(strip.tabs().map(titleOf)).toEqual(['Knowtree', 'notes.md']);
  });

  it('a tab retyped in place by a layout reload shows the new type\'s icon and title on the same tab',
    retyped('SemTree', 'Knowtree')({ icon: 'knowtree', title: 'Knowtree' }));

  it('a tab retyped between two registered tools swaps icon and title',
    retyped('Knowtree', 'Search')({ icon: 'search', title: 'Search' }));

  it('EDGE: a type with no registered tool renders no icon and is titled by its type',
    retyped('Knowtree', 'SemTree')({ icon: null, title: 'SemTree' }));

  it('EDGE: a tab retyped to Editor drops its icon and takes its document\'s title',
    retyped('Knowtree', 'Editor')({ icon: null, title: 'Untitled' }));

  it('EDGE: an unchanged file tab keeps its element and title through the reload', () => {
    const strip: Strip = setup();
    const before: HTMLElement = strip.tabs()[1];
    reload(strip.multiplex, TOOL_TAB, 'SemTree');
    const after: HTMLElement = strip.tabs()[1];
    expect(after).toBe(before);
    expect(iconOf(after)).toBeNull();
    expect(titleOf(after)).toBe('notes.md');
  });

  it('a resize of the strip or the bar brings the active tab back into view', async () => {
    const observers: ResizeObserverCallback[] = [];
    vi.stubGlobal('ResizeObserver', class CapturingResizeObserver {
      constructor(callback: ResizeObserverCallback) { observers.push(callback); }
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    });
    const scrolled = vi.fn();
    HTMLElement.prototype.scrollIntoView = scrolled;
    setup();
    await tick();
    await tick();
    scrolled.mockClear();
    for (const resized of observers) resized([], {} as ResizeObserver);
    const active: HTMLElement | null = document.body.querySelector<HTMLElement>('.tab.active');
    expect(active).not.toBeNull();
    expect(scrolled).toHaveBeenCalledWith({ block: 'nearest', inline: 'nearest', behavior: 'auto' });
    expect(scrolled.mock.contexts[0]).toBe(active);
  });

});
