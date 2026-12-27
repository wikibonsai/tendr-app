import { describe, expect, it, vi } from 'vitest';
import { get } from 'svelte/store';
import { ctxMenuItems, openEmptySpaceMenu } from '$lib/gui/tools/tree/know/ctx-menu';
import { createKnowtreeState } from '$lib/gui/tools/tree/know/state';

function labels(name: string): string[] {
  return ctxMenuItems(name, 'i.root', vi.fn()).flatMap((e) => ('label' in e ? [e.label] : []));
}

describe('ctxMenuItems', () => {

  it('a node gets the full menu', () => {
    expect(labels('foo')).toEqual(['New index branch here', 'New entry here', 'Rename', 'Delete from tree', 'Show location']);
  });

  it('the root can only be added to: it cannot be renamed here or deleted from its own tree', () => {
    expect(labels('i.root')).toEqual(['New index branch here', 'New entry here']);
  });

  it('an item runs its action on the node', () => {
    const act = vi.fn();
    const item = ctxMenuItems('foo', 'i.root', act).find((e) => 'label' in e && e.label === 'New entry here');
    (item as { onclick: () => void }).onclick();
    expect(act).toHaveBeenCalledWith('createLeaf', 'foo');
  });

});

describe('openEmptySpaceMenu', () => {

  function rightClick(): MouseEvent {
    const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 20 });
    vi.spyOn(event, 'stopPropagation');
    return event;
  }

  it('replaces the browser menu with ours, on the root', () => {
    const state = createKnowtreeState({ initialCollapsed: [], hideHover: (): void => {} });
    const event = rightClick();
    openEmptySpaceMenu(event, state, 'i.root');
    expect(event.defaultPrevented).toBe(true);
    expect(event.stopPropagation).toHaveBeenCalled();
    expect(get(state.ctxMenu)).toEqual({ visible: true, x: 10, y: 20, nodeName: 'i.root' });
  });

  it('with no tree yet, still never shows the browser menu', () => {
    const state = createKnowtreeState({ initialCollapsed: [], hideHover: (): void => {} });
    const event = rightClick();
    openEmptySpaceMenu(event, state, '');
    expect(event.defaultPrevented).toBe(true);
    expect(get(state.ctxMenu).visible).toBe(false);
  });

});
