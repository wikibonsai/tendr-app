/**
 * the focus item: the item the active editor pane shows. It follows the layout and the pane
 * whose editor last held focus with no component between, and its deferred id follows one
 * idle tick later
 */
import { describe, it, expect, vi } from 'vitest';
import { get, writable, type Writable } from 'svelte/store';

import type { MultiplexStore } from '$lib/gui/context';
import { createMultiplexStore } from '$lib/gui/multiplex/store';
import { createFocusItem, type FocusItem } from '$lib/gui/state/focus-item';

interface Rig {
  multiplex: MultiplexStore;
  activeNodeIdWithEditor: Writable<string>;
  focusItem: FocusItem;
  main: MultiplexNode;
  side: MultiplexNode;
}

function rig(): Rig {
  const multiplex: MultiplexStore = createMultiplexStore((): void => {});
  const activeNodeIdWithEditor: Writable<string> = writable('');
  const focusItem: FocusItem = createFocusItem({
    layout: multiplex,
    findNode: multiplex.findNode,
    activeNodeIdWithEditor,
  });
  const main: MultiplexNode = get(multiplex).children[1].children[0];
  const side: MultiplexNode = get(multiplex).children[2].children[0];
  return { multiplex, activeNodeIdWithEditor, focusItem, main, side };
}

/** every value the store hands its subscribers, in order */
function record(store: { subscribe: (run: (value: string) => void) => () => void }): { seen: string[]; stop: () => void } {
  const seen: string[] = [];
  const stop: () => void = store.subscribe((value: string): void => { seen.push(value); });
  return { seen, stop };
}

describe('createFocusItem', () => {

  // happy path

  it('happy path: the active editor pane\'s visible tab is the focus item', () => {
    const r: Rig = rig();
    r.multiplex.addItem(r.main.id, 'doc-a', 'Editor', 'a.md');
    r.activeNodeIdWithEditor.set(r.main.id);
    expect(get(r.focusItem.focusItemId)).toBe('doc-a');
  });

  it('happy path: a tab switch in that pane moves it, with no component between', () => {
    const r: Rig = rig();
    r.multiplex.addItem(r.main.id, 'doc-a', 'Editor', 'a.md');
    r.multiplex.addItem(r.main.id, 'doc-b', 'Editor', 'b.md');
    r.activeNodeIdWithEditor.set(r.main.id);
    const { seen, stop } = record(r.focusItem.focusItemId);
    r.multiplex.setActiveItem(r.main.id, 'doc-a');
    stop();
    expect(seen).toEqual(['doc-b', 'doc-a']);
  });

  it('happy path: focusing another pane\'s editor moves it', () => {
    const r: Rig = rig();
    r.multiplex.addItem(r.main.id, 'doc-a', 'Editor', 'a.md');
    r.multiplex.addItem(r.side.id, 'doc-b', 'Editor', 'b.md');
    r.activeNodeIdWithEditor.set(r.main.id);
    const { seen, stop } = record(r.focusItem.focusItemId);
    r.activeNodeIdWithEditor.set(r.side.id);
    stop();
    expect(seen).toEqual(['doc-a', 'doc-b']);
  });

  it('happy path: a layout change that keeps the visible tab does not re-announce it', () => {
    const r: Rig = rig();
    r.multiplex.addItem(r.main.id, 'doc-a', 'Editor', 'a.md');
    r.activeNodeIdWithEditor.set(r.main.id);
    const { seen, stop } = record(r.focusItem.focusItemId);
    r.multiplex.addItem(r.side.id, 'doc-b', 'Editor', 'b.md');
    stop();
    expect(seen).toEqual(['doc-a']);
  });

  it('happy path: the deferred id follows one idle tick later', async () => {
    const r: Rig = rig();
    const { seen, stop } = record(r.focusItem.deferredFocusItemId);
    r.multiplex.addItem(r.main.id, 'doc-a', 'Editor', 'a.md');
    r.activeNodeIdWithEditor.set(r.main.id);
    expect(get(r.focusItem.focusItemId)).toBe('doc-a');
    expect(seen.at(-1)).toBe('');
    await vi.waitFor((): void => {
      expect(seen.at(-1)).toBe('doc-a');
    });
    stop();
  });

  // edge case

  it('edge case: no pane has held editor focus, so the focus item is empty', () => {
    const r: Rig = rig();
    r.multiplex.addItem(r.main.id, 'doc-a', 'Editor', 'a.md');
    expect(get(r.focusItem.focusItemId)).toBe('');
  });

  it('edge case: a pane id the layout no longer holds gives an empty focus item', () => {
    const r: Rig = rig();
    r.activeNodeIdWithEditor.set('gone');
    expect(get(r.focusItem.focusItemId)).toBe('');
  });

  it('edge case: a focused pane with no tab gives an empty focus item', () => {
    const r: Rig = rig();
    r.activeNodeIdWithEditor.set(r.main.id);
    expect(r.main.activeItemId ?? null).toBe(null);
    expect(get(r.focusItem.focusItemId)).toBe('');
  });

});
