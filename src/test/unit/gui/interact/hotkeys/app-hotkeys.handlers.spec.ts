/**
 * registerAppHotkeys — handler coverage beyond app-hotkeys.spec.ts: the
 * delegation bindings that spec leaves unfired (newNote, nav stack, zoom,
 * the remaining focusView/split/view-activation ids), two multiplex edge
 * shapes, and the failure tier (deps that throw / reject)
 */
import { describe, it, expect, vi } from 'vitest';
import { registerAppHotkeys } from '$lib/gui/interact/hotkeys/app-hotkeys';
import { VIEW_TOOLS } from '../../tools/fixtures/view-tools';

/** same capturing-register harness as the sibling spec */
function setup(opts: { nodes?: Record<string, MultiplexNode>; itemType?: string } = {}) {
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
    getActiveNodeId: vi.fn((): string => 'n1'),
    getFocusItemId: vi.fn((): string => 'doc1'),
    confirmCloseTab: vi.fn((): Promise<boolean> => Promise.resolve(true)),
    bumpSearchFocus: vi.fn(),
    toZen: vi.fn(), toMultiplex: vi.fn(),
    toggleWizard: vi.fn(), toggleSettings: vi.fn(),
    focusView: vi.fn(), splitActive: vi.fn(), toggleSidebar: vi.fn(),
    zoomIn: vi.fn(), zoomOut: vi.fn(), zoomReset: vi.fn(),
  };
  registerAppHotkeys(deps);
  return { deps, handlers };
}

describe('registerAppHotkeys — remaining delegations', () => {

  it('newNote routes through the one create path, with editor focus', () => {
    const { deps, handlers } = setup();
    handlers['global.newNote']();
    expect(deps.navigate.createAndOpen).toHaveBeenCalledWith('', { focusEditor: true });
  });

  it('navBack / navForward drive the navstack directions', () => {
    const { deps, handlers } = setup();
    handlers['global.navBack']();
    handlers['global.navForward']();
    expect(deps.navigate.navigateStack).toHaveBeenNthCalledWith(1, 'back');
    expect(deps.navigate.navigateStack).toHaveBeenNthCalledWith(2, 'forward');
  });

  it('zoomIn / zoomOut delegate', () => {
    const { deps, handlers } = setup();
    handlers['global.zoomIn']();
    handlers['global.zoomOut']();
    expect(deps.zoomIn).toHaveBeenCalledTimes(1);
    expect(deps.zoomOut).toHaveBeenCalledTimes(1);
  });

  it('the remaining focusView directions pass through', () => {
    const { deps, handlers } = setup();
    handlers['global.focusViewRight']();
    handlers['global.focusViewUp']();
    handlers['global.focusViewDown']();
    expect(deps.focusView).toHaveBeenNthCalledWith(1, 'right');
    expect(deps.focusView).toHaveBeenNthCalledWith(2, 'up');
    expect(deps.focusView).toHaveBeenNthCalledWith(3, 'down');
  });

  it('splitV splits vertically', () => {
    const { deps, handlers } = setup();
    handlers['global.splitV']();
    expect(deps.splitActive).toHaveBeenCalledWith('vertical');
  });

  it('every remaining view-activation binding opens its view by name', () => {
    const { deps, handlers } = setup();
    const pairs: [string, string][] = [
      ['global.viewFileTree', 'FileTree'], ['global.viewEditor', 'Editor'],
      ['global.viewSearch', 'Search'], ['global.viewOutline', 'Outline'],
      ['global.viewTags', 'Tags'], ['global.viewKnowtree', 'Knowtree'],
      ['global.viewContextFore', 'ContextFore'], ['global.viewContextBack', 'ContextBack'],
    ];
    for (const [id, view] of pairs) {
      handlers[id]();
      expect(deps.navigate.openViewInMain).toHaveBeenCalledWith(view);
    }
    expect(deps.navigate.openViewInMain).toHaveBeenCalledTimes(pairs.length);
  });

});

describe('registerAppHotkeys — multiplex edge shapes', () => {

  it('closeTab removes the whole pane when activeItemId is set but itemIds is empty (stale pointer)', async () => {
    const nodes = { n1: { id: 'n1', type: 'view', name: '', children: [], activeItemId: 'missing', itemIds: [] } as MultiplexNode };
    const { deps, handlers } = setup({ nodes });
    await handlers['global.closeTab']();
    expect(deps.multiplex.rmItem).not.toHaveBeenCalled();
    expect(deps.multiplex.rmNode).toHaveBeenCalledWith('n1');
  });

  it('tab nav no-ops when the pane has items but no ACTIVE item', () => {
    const nodes = { n1: { id: 'n1', type: 'view', name: '', children: [], activeItemId: null, itemIds: ['a', 'b'] } as MultiplexNode };
    const { deps, handlers } = setup({ nodes });
    handlers['global.tabLeft']();
    handlers['global.tabRight']();
    expect(deps.multiplex.setActiveItem).not.toHaveBeenCalled();
  });

});

describe('registerAppHotkeys — failure tier (deps able to fail)', () => {

  it('a throwing documents.save escapes the save handler (not swallowed)', () => {
    const { deps, handlers } = setup();
    (deps.documents.save as ReturnType<typeof vi.fn>).mockImplementation(() => { throw new Error('write failed'); });
    expect(() => handlers['global.save']()).toThrow('write failed');
  });

  it('a throwing multiplex.reopenLastClosed escapes the reopen handler', () => {
    const { deps, handlers } = setup();
    (deps.multiplex.reopenLastClosed as ReturnType<typeof vi.fn>).mockImplementation(() => { throw new Error('buffer corrupt'); });
    expect(() => handlers['global.reopenTab']()).toThrow('buffer corrupt');
  });

  // the closeTab handler is async but the registry's `register` signature is
  // `() => void` — the registry invokes it fire-and-forget, so this rejection
  // has no catcher at the seam. Pinned here at the handler boundary.
  it('a rejecting confirmCloseTab propagates out of the closeTab handler (tab untouched)', async () => {
    const nodes = { n1: { id: 'n1', type: 'view', name: '', children: [], activeItemId: 'i1', itemIds: ['i1'] } as MultiplexNode };
    const { deps, handlers } = setup({ nodes });
    (deps.confirmCloseTab as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('dialog host gone'));
    await expect(handlers['global.closeTab']()).rejects.toThrow('dialog host gone');
    expect(deps.multiplex.rmItem).not.toHaveBeenCalled();
  });

  // the closeTab handler RETURNS its promise so the dispatcher can attach a reporting
  // .catch (the seam fix + floating-promise proof live in handler.spec.ts). Here we
  // only assert the handler surfaces the promise rather than swallowing it internally.
  it('the closeTab handler returns its promise so the dispatcher can report a rejection', async () => {
    const nodes = { n1: { id: 'n1', type: 'view', name: '', children: [], activeItemId: 'i1', itemIds: ['i1'] } as MultiplexNode };
    const { handlers } = setup({ nodes });
    const result = handlers['global.closeTab']();
    expect(result).toBeInstanceOf(Promise);
    await result;   // settle it (confirmCloseTab resolves true by default) so it doesn't float in-test
  });

});
