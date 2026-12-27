/**
 * tests for registerAppHotkeys — the global keybinding wall behind
 * routes/+page.svelte. The component supplies its services + a bag of callbacks;
 * this function owns the id→action wiring plus the self-contained multiplex logic
 * (close-tab branching, circular tab nav). DOM/component-coupled bits (focusView,
 * split, sidebar, zoom, the modal toggles) are opaque injected callbacks.
 *
 * A capturing `register` mock lets each test invoke a handler by id and assert the
 * downstream service/callback calls — no Svelte, no DOM
 */
import { describe, it, expect, vi } from 'vitest';
import { registerAppHotkeys } from '$lib/gui/interact/hotkeys/app-hotkeys';
import { VIEW_TOOLS } from '../../tools/fixtures/view-tools';

/** every id the wall must register (the regression guard against a dropped/dup id) */
const EXPECTED_IDS = [
  'global.wizard', 'global.searchAll', 'global.settings', 'global.newNote', 'global.save',
  'global.navBack', 'global.navForward', 'global.zenMode', 'global.multiplexMode',
  'global.closeTab', 'global.reopenTab', 'global.tabLeft', 'global.tabRight',
  'global.focusViewLeft', 'global.focusViewRight', 'global.focusViewUp', 'global.focusViewDown',
  'global.splitH', 'global.splitV', 'global.toggleLeftSidebar', 'global.toggleRightSidebar',
  'global.zoomIn', 'global.zoomOut', 'global.zoomReset',
  'global.viewFileTree', 'global.viewEditor', 'global.viewGraph', 'global.viewSearch',
  'global.viewOutline', 'global.viewTags', 'global.viewKnowtree',
  'global.viewContextFore', 'global.viewContextBack', 'global.viewContextPhase',
];

/**
 * wire a deps bag whose fns are all spies; `register` records id→handler so tests
 * can fire a binding and inspect the fallout. `nodes` seeds multiplex.findNode
 */
function setup(opts: { activeNodeId?: string; focusItemId?: string; nodes?: Record<string, MultiplexNode>; itemType?: string; confirmClose?: boolean } = {}) {
  const handlers: Record<string, () => void | Promise<void>> = {};
  const nodes = opts.nodes ?? {};
  const deps = {
    hotkeys: { register: vi.fn((id: string, h: () => void) => { handlers[id] = h; }) },
    tools: VIEW_TOOLS,
    navigate: { openViewInMain: vi.fn(), createAndOpen: vi.fn(), navigateStack: vi.fn() },
    documents: { save: vi.fn() },
    multiplex: {
      findNode: vi.fn((id: string): MultiplexNode | null => nodes[id] ?? null),
      getItemType: vi.fn((_id: string): string => opts.itemType ?? 'Editor'),
      rmItem: vi.fn(), rmNode: vi.fn(),
      reopenLastClosed: vi.fn(),
      setActiveItem: vi.fn(),
    },
    getActiveNodeId: vi.fn((): string => opts.activeNodeId ?? 'n1'),
    getFocusItemId: vi.fn((): string => opts.focusItemId ?? 'doc1'),
    confirmCloseTab: vi.fn((): Promise<boolean> => Promise.resolve(opts.confirmClose ?? true)),
    bumpSearchFocus: vi.fn(),
    toZen: vi.fn(), toMultiplex: vi.fn(),
    toggleWizard: vi.fn(), toggleSettings: vi.fn(),
    focusView: vi.fn(), splitActive: vi.fn(), toggleSidebar: vi.fn(),
    zoomIn: vi.fn(), zoomOut: vi.fn(), zoomReset: vi.fn(),
  };
  registerAppHotkeys(deps);
  return { deps, handlers };
}

describe('registerAppHotkeys', () => {

  it('registers exactly the expected set of hotkey ids (no drops, no dupes)', () => {
    const { deps } = setup();
    const registered = deps.hotkeys.register.mock.calls.map(c => c[0]);
    expect(registered).toHaveLength(EXPECTED_IDS.length);
    expect(new Set(registered)).toEqual(new Set(EXPECTED_IDS));
    expect(registered.length).toBe(new Set(registered).size);   // no duplicate registration
  });

  // delegations (representative)

  it('wizard / settings toggle their injected callbacks', () => {
    const { deps, handlers } = setup();
    handlers['global.wizard']();
    handlers['global.settings']();
    expect(deps.toggleWizard).toHaveBeenCalledTimes(1);
    expect(deps.toggleSettings).toHaveBeenCalledTimes(1);
  });

  it('searchAll opens the Search view AND bumps the focus signal', () => {
    const { deps, handlers } = setup();
    handlers['global.searchAll']();
    expect(deps.navigate.openViewInMain).toHaveBeenCalledWith('Search');
    expect(deps.bumpSearchFocus).toHaveBeenCalledTimes(1);
  });

  it('save saves the focused item', () => {
    const { deps, handlers } = setup({ focusItemId: 'docX' });
    handlers['global.save']();
    expect(deps.documents.save).toHaveBeenCalledWith('docX');
  });

  it('view-activation bindings open their view by name', () => {
    const { deps, handlers } = setup();
    handlers['global.viewGraph']();
    handlers['global.viewContextPhase']();
    expect(deps.navigate.openViewInMain).toHaveBeenCalledWith('Graph');
    expect(deps.navigate.openViewInMain).toHaveBeenCalledWith('ContextPhase');
  });

  it('zen / multiplex mode + focusView + split + zoom delegate to their callbacks', () => {
    const { deps, handlers } = setup();
    handlers['global.zenMode']();
    handlers['global.multiplexMode']();
    handlers['global.focusViewLeft']();
    handlers['global.splitH']();
    handlers['global.zoomReset']();
    expect(deps.toZen).toHaveBeenCalledTimes(1);
    expect(deps.toMultiplex).toHaveBeenCalledTimes(1);
    expect(deps.focusView).toHaveBeenCalledWith('left');
    expect(deps.splitActive).toHaveBeenCalledWith('horizontal');
    expect(deps.zoomReset).toHaveBeenCalledTimes(1);
  });

  it('sidebar toggles pass the side', () => {
    const { deps, handlers } = setup();
    handlers['global.toggleLeftSidebar']();
    handlers['global.toggleRightSidebar']();
    expect(deps.toggleSidebar).toHaveBeenNthCalledWith(1, 'left');
    expect(deps.toggleSidebar).toHaveBeenNthCalledWith(2, 'right');
  });

  // closeTab logic (moved in)

  it('closeTab on a content tab confirms and removes the item', async () => {
    const nodes = { n1: { id: 'n1', type: 'view', name: '', children: [], activeItemId: 'i1', itemIds: ['i1', 'i2'] } as MultiplexNode };
    const { deps, handlers } = setup({ nodes, itemType: 'Editor', confirmClose: true });
    await handlers['global.closeTab']();
    expect(deps.multiplex.rmItem).toHaveBeenCalledWith('n1', 'i1');
    expect(deps.multiplex.rmNode).not.toHaveBeenCalled();
  });

  it('closeTab aborts when the close-deleted guard is declined', async () => {
    const nodes = { n1: { id: 'n1', type: 'view', name: '', children: [], activeItemId: 'i1', itemIds: ['i1'] } as MultiplexNode };
    const { deps, handlers } = setup({ nodes, itemType: 'Editor', confirmClose: false });
    await handlers['global.closeTab']();
    expect(deps.multiplex.rmItem).not.toHaveBeenCalled();
  });

  it('closeTab does nothing for a non-closable (tool) tab', async () => {
    const nodes = { n1: { id: 'n1', type: 'view', name: '', children: [], activeItemId: 'i1', itemIds: ['i1'] } as MultiplexNode };
    const { deps, handlers } = setup({ nodes, itemType: 'Graph' });
    await handlers['global.closeTab']();
    expect(deps.multiplex.rmItem).not.toHaveBeenCalled();
    expect(deps.multiplex.rmNode).not.toHaveBeenCalled();
  });

  it('closeTab removes the whole pane when it has no tabs', async () => {
    const nodes = { n1: { id: 'n1', type: 'view', name: '', children: [], activeItemId: null, itemIds: [] } as MultiplexNode };
    const { deps, handlers } = setup({ nodes });
    await handlers['global.closeTab']();
    expect(deps.multiplex.rmNode).toHaveBeenCalledWith('n1');
  });

  it('closeTab is a no-op when the active node is missing', async () => {
    const { deps, handlers } = setup({ nodes: {} });
    await handlers['global.closeTab']();
    expect(deps.multiplex.rmItem).not.toHaveBeenCalled();
    expect(deps.multiplex.rmNode).not.toHaveBeenCalled();
  });

  // circular tab nav (moved in)

  it('tabRight wraps from the last tab to the first', () => {
    const nodes = { n1: { id: 'n1', type: 'view', name: '', children: [], activeItemId: 'c', itemIds: ['a', 'b', 'c'] } as MultiplexNode };
    const { deps, handlers } = setup({ nodes });
    handlers['global.tabRight']();
    expect(deps.multiplex.setActiveItem).toHaveBeenCalledWith('n1', 'a');
  });

  it('tabLeft wraps from the first tab to the last', () => {
    const nodes = { n1: { id: 'n1', type: 'view', name: '', children: [], activeItemId: 'a', itemIds: ['a', 'b', 'c'] } as MultiplexNode };
    const { deps, handlers } = setup({ nodes });
    handlers['global.tabLeft']();
    expect(deps.multiplex.setActiveItem).toHaveBeenCalledWith('n1', 'c');
  });

  it('tabRight moves to the adjacent tab mid-list', () => {
    const nodes = { n1: { id: 'n1', type: 'view', name: '', children: [], activeItemId: 'a', itemIds: ['a', 'b', 'c'] } as MultiplexNode };
    const { deps, handlers } = setup({ nodes });
    handlers['global.tabRight']();
    expect(deps.multiplex.setActiveItem).toHaveBeenCalledWith('n1', 'b');
  });

  it('tab nav is a no-op when the pane has no tabs', () => {
    const nodes = { n1: { id: 'n1', type: 'view', name: '', children: [], activeItemId: null, itemIds: [] } as MultiplexNode };
    const { deps, handlers } = setup({ nodes });
    handlers['global.tabLeft']();
    handlers['global.tabRight']();
    expect(deps.multiplex.setActiveItem).not.toHaveBeenCalled();
  });

  it('reopenTab delegates to the multiplex reopen buffer', () => {
    const { deps, handlers } = setup();
    handlers['global.reopenTab']();
    expect(deps.multiplex.reopenLastClosed).toHaveBeenCalledTimes(1);
  });

});
