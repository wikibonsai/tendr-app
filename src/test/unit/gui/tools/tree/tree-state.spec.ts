import { describe, it, expect, beforeEach } from 'vitest';
import { get } from 'svelte/store';
import { createTreeSelection, type TreeSelection } from '$lib/gui/tools/tree/tree-state';

/**
 * the shared selection core both trees compose. Pins the group + anchor
 * semantics so FileTree and Knowtree can't drift on the part they share
 */
describe('tree-state: createTreeSelection', () => {

  const visible: string[] = ['a', 'b', 'c', 'd'];
  let sel: TreeSelection;

  beforeEach(() => {
    sel = createTreeSelection();
  });

  it('starts empty', () => {
    expect(get(sel.selected).size).toBe(0);
    expect(get(sel.selectAnchor)).toBeNull();
  });

  it('plain: single-selects and commits the anchor', () => {
    sel.select('b', visible, { shift: false, meta: false });
    expect(get(sel.selected)).toEqual(new Set(['b']));
    expect(get(sel.selectAnchor)).toBe('b');
  });

  it('meta: toggles membership and commits the anchor', () => {
    sel.select('a', visible, { shift: false, meta: false });
    sel.select('c', visible, { shift: false, meta: true });
    expect(get(sel.selected)).toEqual(new Set(['a', 'c']));
    expect(get(sel.selectAnchor)).toBe('c');
    sel.select('c', visible, { shift: false, meta: true }); // toggle off
    expect(get(sel.selected)).toEqual(new Set(['a']));
  });

  it('shift: ranges from the committed anchor', () => {
    sel.select('a', visible, { shift: false, meta: false });
    sel.select('c', visible, { shift: true, meta: false });
    expect(get(sel.selected)).toEqual(new Set(['a', 'b', 'c']));
  });

  it('shift does NOT move the anchor — successive shifts extend from the SAME anchor', () => {
    sel.select('b', visible, { shift: false, meta: false }); // anchor = b
    sel.select('d', visible, { shift: true, meta: false });  // b..d
    expect(get(sel.selectAnchor)).toBe('b');                 // anchor stayed
    sel.select('a', visible, { shift: true, meta: false });  // a..b (from b, not d)
    expect(get(sel.selectAnchor)).toBe('b');
    expect(get(sel.selected)).toEqual(new Set(['a', 'b', 'c', 'd'])); // union of both ranges
  });

  it('shift with no committed anchor seeds the range from the fallback', () => {
    sel.select('c', visible, { shift: true, meta: false }, 'a');
    expect(get(sel.selected)).toEqual(new Set(['a', 'b', 'c']));
  });

  it('shift with neither anchor nor fallback is a no-op', () => {
    sel.select('c', visible, { shift: true, meta: false });
    expect(get(sel.selected).size).toBe(0);
  });

  it('clearSelected() drops the group but leaves the anchor (caller owns the anchor)', () => {
    sel.select('b', visible, { shift: false, meta: false });
    sel.clearSelected();
    expect(get(sel.selected).size).toBe(0);
    expect(get(sel.selectAnchor)).toBe('b');
  });

});
