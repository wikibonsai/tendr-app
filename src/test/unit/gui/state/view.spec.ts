/**
 * tests for the view-state module: the view action store (set/remove/clear,
 * keyed by item id).
 *
 * No throw paths here, so the failure tier is the GUARD branch: removing a
 * missing item leaves the store unchanged
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { get } from 'svelte/store';
import { createViewActionStore } from '$lib/gui/state/view';
import type { ViewActionStore } from '$lib/gui/state/view';

const act = (id: string, label: string = id): ViewMenuAction => ({ id, label, handler: (): void => {} });

describe('view state', () => {

  describe('customViewActions', () => {

    let customViewActions: ViewActionStore;
    beforeEach(() => { customViewActions = createViewActionStore(); });

    it('set lists actions under their item, in order', () => {
      customViewActions.set('item-1', [act('a'), act('b')]);
      expect(get(customViewActions)['item-1'].map((a: ViewMenuAction) => a.id)).toEqual(['a', 'b']);
    });

    it('set replaces what the item listed before', () => {
      customViewActions.set('item-1', [act('a', 'old')]);
      customViewActions.set('item-1', [act('a', 'new')]);
      expect(get(customViewActions)['item-1'].map((a: ViewMenuAction) => a.label)).toEqual(['new']);
    });

    it('remove takes out one item and leaves the others', () => {
      customViewActions.set('item-1', [act('a')]);
      customViewActions.set('item-2', [act('b')]);
      customViewActions.remove('item-1');
      expect(Object.keys(get(customViewActions))).toEqual(['item-2']);
    });

    it('removing a missing item leaves the store unchanged', () => {
      customViewActions.set('item-1', [act('a')]);
      customViewActions.remove('nope');
      expect(Object.keys(get(customViewActions))).toEqual(['item-1']);
    });

    it('clear empties the store', () => {
      customViewActions.set('item-1', [act('a')]);
      customViewActions.set('item-2', [act('b')]);
      customViewActions.clear();
      expect(get(customViewActions)).toEqual({});
    });

  });

});
