/**
 * tests for multiplex/store/migrations — the one-time layout migrations the store applies.
 * Each mutates a deserialized root tree + the items Map in place. The store's applyLayout
 * tests cover them end-to-end (via flags); these lock each transform in isolation
 */
import { describe, it, expect } from 'vitest';
import { ensureWebSibling, splitWebTabs, dropRetiredTabs, seedTagsView } from '$lib/gui/multiplex/store/migrations';

type Items = Map<string, MultiplexItem>;
const items = (...pairs: Array<[string, string]>): Items =>
  new Map(pairs.map(([id, type]) => [id, { id, type } as MultiplexItem]));
const view = (itemIds: string[], activeItemId: string | null = itemIds[0] ?? null): any =>
  ({ type: 'view', itemIds, activeItemId, children: [] });
const typesOf = (m: Items, ids: string[]): string[] => ids.map(id => m.get(id)?.type ?? '(gone)');

describe('ensureWebSibling (context-split)', () => {

  it('inserts a ContextWeb tab right after a ContextTree tab', () => {
    const m = items(['t', 'ContextTree']);
    const root = view(['t']);
    ensureWebSibling(root, m);
    expect(root.itemIds).toHaveLength(2);
    expect(typesOf(m, root.itemIds)).toEqual(['ContextTree', 'ContextWeb']);
  });

  it('is idempotent — a pane that already has a web sibling is untouched', () => {
    const m = items(['t', 'ContextTree'], ['w', 'ContextWeb']);
    const root = view(['t', 'w']);
    ensureWebSibling(root, m);
    expect(root.itemIds).toEqual(['t', 'w']);
  });

  it('recurses into child nodes', () => {
    const m = items(['t', 'ContextTree']);
    const root = { type: 'split', children: [view(['t'])] };
    ensureWebSibling(root, m);
    expect(root.children[0].itemIds).toHaveLength(2);
  });

});

describe('splitWebTabs (web-split)', () => {

  it('replaces a ContextWeb tab with the Back/Fore trio in place, updating active + items', () => {
    const m = items(['w', 'ContextWeb']);
    const root = view(['w'], 'w');
    splitWebTabs(root, m);
    expect(typesOf(m, root.itemIds)).toEqual(['ContextBack', 'ContextFore']);
    expect(root.activeItemId).toBe(root.itemIds[0]);   // focus follows to the first of the trio
    expect(m.has('w')).toBe(false);                    // the web item is removed
  });

  it('preserves tab position around a web tab', () => {
    const m = items(['a', 'Editor'], ['w', 'ContextWeb'], ['b', 'Outline']);
    const root = view(['a', 'w', 'b'], 'a');
    splitWebTabs(root, m);
    expect(typesOf(m, root.itemIds)).toEqual(['Editor', 'ContextBack', 'ContextFore', 'Outline']);
    expect(root.activeItemId).toBe('a');               // untouched active tab stays
  });

});

describe('dropRetiredTabs (idempotent sanitizer)', () => {

  it('drops retired-type tabs and keeps the rest', () => {
    const m = items(['x', 'ContextAttrs'], ['e', 'Editor']);
    const root = view(['x', 'e'], 'x');
    dropRetiredTabs(root, m);
    expect(root.itemIds).toEqual(['e']);
    expect(m.has('x')).toBe(false);
    expect(root.activeItemId).toBe('e');               // active repointed off the dropped tab
  });

  it('leaves a clean layout unchanged', () => {
    const m = items(['e', 'Editor']);
    const root = view(['e'], 'e');
    dropRetiredTabs(root, m);
    expect(root.itemIds).toEqual(['e']);
  });

});

describe('seedTagsView (tags-seed)', () => {

  it('inserts a Tags tab right after Outline', () => {
    const m = items(['o', 'Outline']);
    const root = view(['o']);
    seedTagsView(root, m);
    expect(typesOf(m, root.itemIds)).toEqual(['Outline', 'Tags']);
  });

  it('no-ops when a Tags tab already exists', () => {
    const m = items(['o', 'Outline'], ['tg', 'Tags']);
    const root = view(['o', 'tg']);
    seedTagsView(root, m);
    expect(root.itemIds).toEqual(['o', 'tg']);
  });

  it('falls back to the right sidebar first view when there is no Outline', () => {
    const m = items(['x', 'Editor']);
    const root = { type: 'root', children: [view([]), view([]), view(['x'])] };
    seedTagsView(root, m);
    const right = root.children[2];
    expect(typesOf(m, right.itemIds)).toEqual(['Editor', 'Tags']);
  });

});
