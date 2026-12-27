import { describe, it, expect, vi } from 'vitest';
import { itemsToAutoClose, autoCloseDeletedTabs, type AutoCloseTabsDeps } from '$lib/gui/state/auto-close';

describe('itemsToAutoClose (I3 auto-close deleted)', () => {

  it('returns nothing when the setting is off (even with deleted docs)', () => {
    const docs = { a: { isDeleted: true }, b: { isDeleted: false } };
    expect(itemsToAutoClose(docs, false)).toEqual([]);
  });

  it('closes clean deleted docs when the setting is on', () => {
    const docs = { a: { isDeleted: true }, b: { isDeleted: false }, c: {} };
    expect(itemsToAutoClose(docs, true)).toEqual(['a']);
  });

  it('never closes a DIRTY deleted doc (unsaved edits keep the banner + save prompt)', () => {
    const docs = { a: { isDeleted: true, isDirty: true }, b: { isDeleted: true, isDirty: false } };
    expect(itemsToAutoClose(docs, true)).toEqual(['b']);
  });

  it('ignores non-deleted docs regardless of dirtiness', () => {
    const docs = { a: { isDirty: true }, b: { isDeleted: false, isDirty: true } };
    expect(itemsToAutoClose(docs, true)).toEqual([]);
  });

});

describe('autoCloseDeletedTabs (imperative sweep — no effect loop)', () => {

  function makeDeps(over: Partial<AutoCloseTabsDeps> = {}): AutoCloseTabsDeps {
    return {
      autoCloseDeleted: true,
      docs: { a: { isDeleted: true }, b: { isDeleted: false } },
      findNodeWithItem: (id: string) => ({ id: `node-${id}` }),
      rmItem: vi.fn(),
      ...over,
    };
  }

  it('closes each clean deleted tab in its owning node, for no reopen: its file is gone', () => {
    const rmItem = vi.fn();
    const closed = autoCloseDeletedTabs(makeDeps({ rmItem }));
    expect(closed).toBe(1);
    expect(rmItem).toHaveBeenCalledExactlyOnceWith('node-a', 'a', { reopen: false });
  });

  it('does nothing (no rmItem) when the setting is off', () => {
    const rmItem = vi.fn();
    const closed = autoCloseDeletedTabs(makeDeps({ autoCloseDeleted: false, rmItem }));
    expect(closed).toBe(0);
    expect(rmItem).not.toHaveBeenCalled();
  });

  it('skips a deleted tab that is not open in any node (findNodeWithItem → null)', () => {
    const rmItem = vi.fn();
    autoCloseDeletedTabs(makeDeps({ findNodeWithItem: () => null, rmItem }));
    expect(rmItem).not.toHaveBeenCalled();
  });

});
