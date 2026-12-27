/**
 * the editor's view-menu actions (Save, Reveal) and their round trip through the app's
 * customViewActions store, keyed by the item each editor hosts: each pane's menu lists the
 * actions of its own editor, the remover takes out only that editor's, Save closes the menu
 * and saves through the one user save, and Reveal closes the menu, reveals the open doc, and
 * tells the user when the reveal fails
 */
import { describe, it, expect, beforeEach, vi, type Mock } from 'vitest';
import { get } from 'svelte/store';
import { createViewActionStore } from '$lib/gui/state';
import type { ViewActionStore } from '$lib/gui/state';
import { REVEAL_LABEL } from '$lib/gui/interact/reveal-label';
import { createViewActions, addViewActions, type ViewActionDeps } from '$lib/gui/tools/editor/view-actions';

interface SpiedViewActionDeps extends ViewActionDeps {
  save: Mock<() => Promise<void>>;
  docPath: Mock<() => string | undefined>;
  closeMenu: Mock<() => void>;
  reveal: Mock<(path: string) => Promise<void>>;
  fail: Mock<(title: string, error: unknown) => void>;
}

function spiedDeps(path: string | undefined): SpiedViewActionDeps {
  return {
    save: vi.fn<() => Promise<void>>(async (): Promise<void> => {}),
    docPath: vi.fn<() => string | undefined>((): string | undefined => path),
    closeMenu: vi.fn<() => void>(),
    reveal: vi.fn<(path: string) => Promise<void>>(async (): Promise<void> => {}),
    fail: vi.fn<(title: string, error: unknown) => void>(),
  };
}

let customViewActions: ViewActionStore;

function listed(itemId: string): ViewMenuAction[] {
  return get(customViewActions)[itemId] ?? [];
}

function labels(itemId: string): string[] {
  return listed(itemId).map((action: ViewMenuAction): string => action.label);
}

describe('editor view actions', () => {

  beforeEach(() => { customViewActions = createViewActionStore(); });

  it('the view menu lists both Save and Reveal once the editor adds them', () => {
    addViewActions(customViewActions, 'item-1', createViewActions(spiedDeps('/vault/note.md')));
    expect(labels('item-1')).toEqual(['Save', REVEAL_LABEL]);
  });

  it('the remover takes both actions out of the view menu', () => {
    const remove: () => void = addViewActions(customViewActions, 'item-1', createViewActions(spiedDeps('/vault/note.md')));
    remove();
    expect(labels('item-1')).toEqual([]);
  });

  it('two editors each list their own Save and Reveal', () => {
    addViewActions(customViewActions, 'item-1', createViewActions(spiedDeps('/vault/one.md')));
    addViewActions(customViewActions, 'item-2', createViewActions(spiedDeps('/vault/two.md')));
    expect(labels('item-1')).toEqual(['Save', REVEAL_LABEL]);
    expect(labels('item-2')).toEqual(['Save', REVEAL_LABEL]);
  });

  it('Reveal in the second editor\'s menu reveals the second editor\'s file', async () => {
    const first: SpiedViewActionDeps = spiedDeps('/vault/one.md');
    const second: SpiedViewActionDeps = spiedDeps('/vault/two.md');
    addViewActions(customViewActions, 'item-1', createViewActions(first));
    addViewActions(customViewActions, 'item-2', createViewActions(second));
    await listed('item-2')[1].handler();
    expect(second.reveal).toHaveBeenCalledWith('/vault/two.md');
    expect(first.reveal).not.toHaveBeenCalled();
  });

  it('removing one editor\'s actions leaves the other editor\'s', () => {
    addViewActions(customViewActions, 'item-1', createViewActions(spiedDeps('/vault/one.md')));
    const removeSecond: () => void = addViewActions(customViewActions, 'item-2', createViewActions(spiedDeps('/vault/two.md')));
    removeSecond();
    expect(labels('item-1')).toEqual(['Save', REVEAL_LABEL]);
    expect(labels('item-2')).toEqual([]);
  });

  it('an item with no editor lists no actions', () => {
    addViewActions(customViewActions, 'item-1', createViewActions(spiedDeps('/vault/one.md')));
    expect(labels('graph-item')).toEqual([]);
  });

  it('Save closes the menu and saves the open doc', async () => {
    const deps: SpiedViewActionDeps = spiedDeps('/vault/note.md');
    const [save] = createViewActions(deps);
    await save.handler();
    expect(deps.closeMenu).toHaveBeenCalledTimes(1);
    expect(deps.save).toHaveBeenCalledTimes(1);
    expect(deps.fail).not.toHaveBeenCalled();
  });

  it('Reveal closes the menu and reveals the open doc', async () => {
    const deps: SpiedViewActionDeps = spiedDeps('/vault/note.md');
    const [, reveal] = createViewActions(deps);
    await reveal.handler();
    expect(deps.closeMenu).toHaveBeenCalledTimes(1);
    expect(deps.reveal).toHaveBeenCalledWith('/vault/note.md');
    expect(deps.fail).not.toHaveBeenCalled();
  });

  it('Reveal on a tab with no doc closes the menu and reveals nothing', async () => {
    const deps: SpiedViewActionDeps = spiedDeps(undefined);
    const [, reveal] = createViewActions(deps);
    await reveal.handler();
    expect(deps.closeMenu).toHaveBeenCalledTimes(1);
    expect(deps.reveal).not.toHaveBeenCalled();
  });

  it('a failed reveal tells the user, naming the file and keeping the error', async () => {
    const deps: SpiedViewActionDeps = spiedDeps('/vault/note.md');
    const error: Error = new Error('no file manager');
    deps.reveal.mockRejectedValue(error);
    const [, reveal] = createViewActions(deps);
    await reveal.handler();
    expect(deps.fail).toHaveBeenCalledWith('Could not reveal "note.md"', error);
  });

});
