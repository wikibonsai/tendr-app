/**
 * multiplex store: rmNode keeps the main column's last view. Sibling store-nodes.spec.ts
 * pins the ordinary removal (a split left with one child collapses into it); this file
 * pins the main column's floor: the last pane under Main is emptied, never removed
 */
import { describe, it, expect } from 'vitest';
import { get } from 'svelte/store';

import { createMultiplexStore } from '$lib/gui/multiplex/store/store';

type Store = ReturnType<typeof createMultiplexStore>;

interface Released {
  /** the keep set of each release call, in order */
  calls: Set<string>[];
  release: (keep: Set<string>) => void;
}

function recorder(): Released {
  const calls: Set<string>[] = [];
  return { calls, release: (keep: Set<string>): void => { calls.push(keep); } };
}

const main = (multiplex: Store): MultiplexNode => get(multiplex).children[1];

describe('rmNode on the main column', () => {

  it('happy path: the last view is emptied in place and keeps its id', () => {
    const r: Released = recorder();
    const multiplex: Store = createMultiplexStore(r.release);
    const view: MultiplexNode = main(multiplex).children[0];
    multiplex.addItem(view.id, 'tab-a', 'Editor', 'a.md');
    multiplex.rmNode(view.id);
    expect(main(multiplex).children).toHaveLength(1);
    expect(main(multiplex).children[0].id).toBe(view.id);
    expect(main(multiplex).children[0].itemIds).toEqual([]);
    expect(main(multiplex).children[0].activeItemId).toBeNull();
    expect(r.calls).toHaveLength(1);
    expect(r.calls[0].has('tab-a')).toBe(false);
  });

  it('edge case: the split holding every main pane is replaced by one empty view', () => {
    const r: Released = recorder();
    const multiplex: Store = createMultiplexStore(r.release);
    const view: MultiplexNode = main(multiplex).children[0];
    const other: string = multiplex.splitNode(view.id, 'vertical') as string;
    multiplex.addItem(view.id, 'tab-a', 'Editor', 'a.md');
    multiplex.addItem(other, 'tab-b', 'Editor', 'b.md');
    const split: MultiplexNode = main(multiplex).children[0];
    expect(split.type).toBe('split');
    multiplex.rmNode(split.id);
    expect(main(multiplex).children).toHaveLength(1);
    expect(main(multiplex).children[0].type).toBe('view');
    expect(main(multiplex).children[0].itemIds).toEqual([]);
    expect(r.calls).toHaveLength(1);
    expect(r.calls[0].has('tab-a')).toBe(false);
    expect(r.calls[0].has('tab-b')).toBe(false);
  });

  it('edge case: one of two views leaves the tree with its tabs, the other keeps its tabs', () => {
    const r: Released = recorder();
    const multiplex: Store = createMultiplexStore(r.release);
    const view: MultiplexNode = main(multiplex).children[0];
    const other: string = multiplex.splitNode(view.id, 'vertical') as string;
    multiplex.addItem(view.id, 'tab-a', 'Editor', 'a.md');
    multiplex.addItem(other, 'tab-b', 'Editor', 'b.md');
    multiplex.rmNode(other);
    expect(main(multiplex).children).toHaveLength(1);
    expect(main(multiplex).children[0].id).toBe(view.id);
    expect(main(multiplex).children[0].itemIds).toEqual(['tab-a']);
    expect(r.calls).toHaveLength(1);
    expect(r.calls[0].has('tab-a')).toBe(true);
    expect(r.calls[0].has('tab-b')).toBe(false);
  });

  it('edge case: an unknown id changes nothing', () => {
    const multiplex: Store = createMultiplexStore((): void => {});
    const before: string = JSON.stringify(multiplex.snapshotLayout());
    multiplex.rmNode('nope');
    expect(JSON.stringify(multiplex.snapshotLayout())).toBe(before);
  });

});
