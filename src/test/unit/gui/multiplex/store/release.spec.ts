/**
 * multiplex store: the store lets go of the docs no tab references. After each change that
 * takes tabs out (a tab close, a pane close, the reopen buffer dropping its oldest entry, a
 * layout load or reset) it calls its release dep with the item ids it still references: the
 * live tabs plus the reopen buffer. The documents store drops the clean docs not kept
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

const mainView = (multiplex: Store): MultiplexNode => get(multiplex).children[1].children[0];

describe('the multiplex store releases the docs no tab references', () => {

  // happy path

  it('happy path: closing a tab releases, keeping it for reopen and the tabs still open', () => {
    const r: Released = recorder();
    const multiplex: Store = createMultiplexStore(r.release);
    const view: MultiplexNode = mainView(multiplex);
    multiplex.addItem(view.id, 'tab-a', 'Editor', 'a.md');
    multiplex.addItem(view.id, 'tab-b', 'Editor', 'b.md');
    multiplex.rmItem(view.id, 'tab-a');
    expect(r.calls).toHaveLength(1);
    expect(r.calls[0].has('tab-a')).toBe(true);
    expect(r.calls[0].has('tab-b')).toBe(true);
  });

  it('happy path: closing a tab with reopen off releases it, keeps nothing to reopen, and keeps the tabs still open', () => {
    const r: Released = recorder();
    const multiplex: Store = createMultiplexStore(r.release);
    const view: MultiplexNode = mainView(multiplex);
    multiplex.addItem(view.id, 'tab-a', 'Editor', 'a.md');
    multiplex.addItem(view.id, 'tab-b', 'Editor', 'b.md');
    multiplex.rmItem(view.id, 'tab-a', { reopen: false });
    expect(r.calls).toHaveLength(1);
    expect(r.calls[0].has('tab-a')).toBe(false);
    expect(r.calls[0].has('tab-b')).toBe(true);
    expect(multiplex.reopenLastClosed()).toBeNull();
  });

  it('happy path: closing a tab the reopenable dep refuses releases it, keeps nothing to reopen, and keeps the tabs still open', () => {
    const r: Released = recorder();
    const multiplex: Store = createMultiplexStore(r.release, null, (itemId: string): boolean => itemId !== 'tab-a');
    const view: MultiplexNode = mainView(multiplex);
    multiplex.addItem(view.id, 'tab-a', 'Editor', 'a.md');
    multiplex.addItem(view.id, 'tab-b', 'Editor', 'b.md');
    multiplex.rmItem(view.id, 'tab-a');
    expect(r.calls).toHaveLength(1);
    expect(r.calls[0].has('tab-a')).toBe(false);
    expect(r.calls[0].has('tab-b')).toBe(true);
    expect(multiplex.reopenLastClosed()).toBeNull();
  });

  it('happy path: a closed tab the reopenable dep later refuses is let go by dropUnreopenable: released, nothing to reopen', () => {
    const r: Released = recorder();
    const gone: Set<string> = new Set();
    const multiplex: Store = createMultiplexStore(r.release, null, (itemId: string): boolean => !gone.has(itemId));
    const view: MultiplexNode = mainView(multiplex);
    multiplex.addItem(view.id, 'tab-a', 'Editor', 'a.md');
    multiplex.addItem(view.id, 'tab-b', 'Editor', 'b.md');
    multiplex.rmItem(view.id, 'tab-a');
    expect(r.calls[0].has('tab-a')).toBe(true);
    gone.add('tab-a');
    multiplex.dropUnreopenable();
    expect(r.calls).toHaveLength(2);
    expect(r.calls[1].has('tab-a')).toBe(false);
    expect(r.calls[1].has('tab-b')).toBe(true);
    expect(multiplex.reopenLastClosed()).toBeNull();
  });

  it('edge case: dropUnreopenable with every closed tab still reopenable releases nothing and keeps the buffer', () => {
    const r: Released = recorder();
    const multiplex: Store = createMultiplexStore(r.release);
    const view: MultiplexNode = mainView(multiplex);
    multiplex.addItem(view.id, 'tab-a', 'Editor', 'a.md');
    multiplex.addItem(view.id, 'tab-b', 'Editor', 'b.md');
    multiplex.rmItem(view.id, 'tab-a');
    multiplex.dropUnreopenable();
    expect(r.calls).toHaveLength(1);
    expect(multiplex.reopenLastClosed()?.itemId).toBe('tab-a');
  });

  it('happy path: closing a pane releases without its tabs', () => {
    const r: Released = recorder();
    const multiplex: Store = createMultiplexStore(r.release);
    const view: MultiplexNode = mainView(multiplex);
    const other: string = multiplex.splitNode(view.id, 'vertical') as string;
    multiplex.addItem(view.id, 'tab-a', 'Editor', 'a.md');
    multiplex.addItem(other, 'tab-b', 'Editor', 'b.md');
    multiplex.rmNode(other);
    expect(r.calls).toHaveLength(1);
    expect(r.calls[0].has('tab-a')).toBe(true);
    expect(r.calls[0].has('tab-b')).toBe(false);
  });

  it('happy path: loading a layout releases, keeping only the tabs it holds', () => {
    const r: Released = recorder();
    const multiplex: Store = createMultiplexStore(r.release);
    const view: MultiplexNode = mainView(multiplex);
    multiplex.addItem(view.id, 'tab-a', 'Editor', 'a.md');
    const snap = multiplex.snapshotLayout();
    multiplex.addItem(view.id, 'tab-b', 'Editor', 'b.md');
    multiplex.applyLayout(snap);
    expect(r.calls).toHaveLength(1);
    expect(r.calls[0].has('tab-a')).toBe(true);
    expect(r.calls[0].has('tab-b')).toBe(false);
  });

  it('happy path: resetting the layout releases the tabs it held', () => {
    const r: Released = recorder();
    const multiplex: Store = createMultiplexStore(r.release);
    multiplex.addItem(mainView(multiplex).id, 'tab-a', 'Editor', 'a.md');
    multiplex.resetLayout();
    expect(r.calls).toHaveLength(1);
    expect(r.calls[0].has('tab-a')).toBe(false);
  });

  // edge case

  it('edge case: the 21st close pushes the oldest closed tab out of the reopen buffer, and releases it', () => {
    const r: Released = recorder();
    const multiplex: Store = createMultiplexStore(r.release);
    const view: MultiplexNode = mainView(multiplex);
    multiplex.addItem(view.id, 'tab-open', 'Editor', 'open.md');
    for (let i = 0; i < 21; i++) multiplex.addItem(view.id, `tab-${i}`, 'Editor', `${i}.md`);
    for (let i = 0; i < 21; i++) multiplex.rmItem(view.id, `tab-${i}`);
    expect(r.calls).toHaveLength(21);
    expect(r.calls[19].has('tab-0')).toBe(true);
    expect(r.calls[20].has('tab-0')).toBe(false);
    expect(r.calls[20].has('tab-1')).toBe(true);
    expect(r.calls[20].has('tab-20')).toBe(true);
    expect(r.calls[20].has('tab-open')).toBe(true);
  });

  it('edge case: opening, splitting and reopening take no tab out, so they release nothing', () => {
    const r: Released = recorder();
    const multiplex: Store = createMultiplexStore(r.release);
    const view: MultiplexNode = mainView(multiplex);
    multiplex.addItem(view.id, 'tab-a', 'Editor', 'a.md');
    multiplex.splitNode(view.id, 'vertical');
    expect(r.calls).toEqual([]);
    multiplex.rmItem(view.id, 'tab-a');
    multiplex.reopenLastClosed();
    expect(r.calls).toHaveLength(1);
  });

});
