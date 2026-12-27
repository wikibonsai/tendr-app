import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mount, unmount, flushSync } from 'svelte';
import { deserializeViewStates, serializeViewStates, getViewState, onViewStatePersistRequest } from '$lib/gui/tools/tool-state';
import ViewStateHarness, { harnessApis, type HarnessApi } from './fixtures/ViewStateHarness.svelte';
import ToolHostHarness from './fixtures/ToolHostHarness.svelte';
import { usePaneRowToggle } from '$lib/gui/tools/tool-view-state.svelte';
import { createToolAdapter, type ToolAdapter } from '$lib/gui/tools/tool-adapter';
import type { Tool } from '$lib/gui/tools/tool-contract';
import { reactiveProps } from './fixtures/reactive-props.svelte';

/**
 * harness plumbing: mount the fixture through ToolHost (as every tool mounts),
 * capture its api, return a teardown. props are $state-backed so specs can
 * drive REAL prop updates post-mount
 */
function mountHarness(activeItemId: string, toolId: string = 'ViewState') {
  const tool: Tool = { id: toolId, title: toolId, tag: 'view-state', icon: '', component: ViewStateHarness };
  const adapter: ToolAdapter = createToolAdapter();
  adapter.register(tool);
  const props = reactiveProps({ adapter, tool, itemId: activeItemId });
  const target: HTMLElement = document.createElement('div');
  document.body.appendChild(target);
  const before: number = harnessApis.length;
  const instance: Record<string, any> = mount(ToolHostHarness, { target, props });
  flushSync();
  if (harnessApis.length !== before + 1) throw new Error('mountHarness: the harness did not mount once');
  const api: HarnessApi = harnessApis[harnessApis.length - 1];
  return {
    api,
    props,
    destroy: (): void => { unmount(instance); target.remove(); },
  };
}

/**
 * jsdom does no layout — native scrollTop writes read back 0. Back the property
 * with a per-element store at the PROTOTYPE level so it behaves before any
 * element (or effect ordering) exists to care about
 */
const scrollTops: WeakMap<any, number> = new WeakMap();
const nativeScrollTop = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollTop');
beforeEach(() => {
  harnessApis.length = 0;
  deserializeViewStates({});
  // rAF → synchronous: the scroll restore defers its write one frame; jsdom's
  // clock never ticks frames on its own, so run the callback inline.
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback): number => { cb(0); return 0; });
  Object.defineProperty(HTMLElement.prototype, 'scrollTop', {
    get(this: HTMLElement): number { return scrollTops.get(this) ?? 0; },
    set(this: HTMLElement, v: number): void { scrollTops.set(this, v); },
    configurable: true,
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  onViewStatePersistRequest(null);
  if (nativeScrollTop) { Object.defineProperty(HTMLElement.prototype, 'scrollTop', nativeScrollTop); }
});

describe('usePersistedViewState', () => {

  it('hands back the state saved under the item id at mount', () => {
    deserializeViewStates({ 'item-a': { value: 7 } });
    const h = mountHarness('item-a');
    expect(h.api.saved.value).toBe(7);
    h.destroy();
  });

  it('a registry dump collects the CURRENT state of a live tool', () => {
    const h = mountHarness('item-a');
    h.api.setValue(42);
    flushSync();
    expect(serializeViewStates()['item-a']).toMatchObject({ value: 42 });
    h.destroy();
  });

  it('destroy-save lands under the SNAPSHOT id even after the prop moved on', () => {
    // the live-getter regression: on tab switch / pane close the activeItemId
    // prop reads as the NEXT item (or null) by onDestroy time — state must
    // still land under the id this instance mounted with. The switch remounts
    // the tool, so item-b holds only its own fresh state.
    const h = mountHarness('item-a');
    h.api.setValue(13);
    flushSync();
    h.props.itemId = 'item-b';
    flushSync();
    h.destroy();
    const dumped = serializeViewStates();
    expect(dumped['item-a']).toMatchObject({ value: 13 });
    expect(dumped['item-b']).toMatchObject({ value: 0 });
  });

  it('destroy unregisters the flusher — later dumps see the final state, not later mutations', () => {
    const h = mountHarness('item-a');
    h.api.setValue(42);
    flushSync();
    h.destroy();
    h.api.setValue(99);   // mutation after teardown must NOT reach the registry
    expect(serializeViewStates()['item-a']).toMatchObject({ value: 42 });
  });

  it('a reactive state change lands in the registry WITHOUT waiting for a dump', () => {
    // collapse/scroll toggles never call setViewState themselves — if state
    // only reached the registry when a dump's flush pulled it, nothing would
    // ever REQUEST the dump. The helper mirrors collect() reactively.
    const h = mountHarness('item-a');
    h.api.setValue(21);
    flushSync();
    expect(getViewState('item-a').value).toBe(21);   // no serializeViewStates() ran
    h.destroy();
  });

  it('a reactive state change requests a persist (schedules the dump)', () => {
    const h = mountHarness('item-a');
    let requests: number = 0;
    onViewStatePersistRequest(() => { requests++; });
    h.api.setValue(5);
    flushSync();
    expect(requests).toBeGreaterThan(0);
    h.destroy();
  });

  it('a NESTED in-place mutation is captured — collect() spreads, so the mirror subscribes to props', () => {
    // ContextPhase's `bind:collapsed={collapsedPanes.x}` mutates a nested prop in
    // place. The mirror only re-runs + saves if collect() READS those props
    // (spread), not the bare object ref (its identity never changes) — the
    // "phase view collapse not saving" bug.
    const h = mountHarness('item-a');
    h.api.setNested('orphans', true);
    flushSync();
    expect(serializeViewStates()['item-a'].nested).toEqual({ orphans: true });
    h.destroy();
  });

  it('two instances persist independently under their own ids', () => {
    const h1 = mountHarness('item-1');
    const h2 = mountHarness('item-2');
    h1.api.setValue(1);
    h2.api.setValue(2);
    flushSync();
    const dumped = serializeViewStates();
    expect(dumped['item-1']).toMatchObject({ value: 1 });
    expect(dumped['item-2']).toMatchObject({ value: 2 });
    h1.destroy();
    h2.destroy();
  });

});

describe('usePaneScrollPersist', () => {

  it('scroll position SURVIVES the scroller being unbound before destroy', () => {
    // the clobber that ate every tool's scroll: Svelte nulls bind: refs BEFORE
    // onDestroy, so a destroy-save reading el?.scrollTop || 0 wrote 0 over the
    // real position on every tab switch. The shadow value must survive.
    const h = mountHarness('item-a');
    h.api.showScroller();
    flushSync();
    h.api.scrollTo(980);
    h.api.hideScroller();   // unbind (tab-switch teardown order)
    flushSync();
    h.destroy();
    expect(serializeViewStates()['item-a'].scrollTop).toBe(980);
  });

  it('destroy before the scroller ever binds does NOT clobber the saved position', () => {
    // boot double-mount: the default-layout instance dies before its tree loads
    deserializeViewStates({ 'item-a': { value: 0, scrollTop: 120 } });
    const h = mountHarness('item-a');
    h.destroy();            // no scroller was ever shown
    expect(serializeViewStates()['item-a'].scrollTop).toBe(120);
  });

  it('a scrolled position lands in the registry (destroy write, no dump needed)', () => {
    const h = mountHarness('item-a');
    h.api.showScroller();
    flushSync();
    h.api.scrollTo(55);
    h.destroy();
    expect(serializeViewStates()['item-a'].scrollTop).toBe(55);
  });

  it('a PROGRAMMATIC scroll (no user gesture) is NOT persisted', () => {
    // the file-tree bug: navigating with the sidebar unfocused fires a follow-reveal
    // scroll (and rebuilds clamp to 0) with no user gesture, which used to overwrite
    // the user's saved position. Only user-driven scrolls persist now.
    const h = mountHarness('item-a');
    h.api.showScroller();
    flushSync();
    h.api.scrollProgrammatic(500);   // follow-reveal / rebuild clamp — must be ignored
    h.destroy();
    expect(serializeViewStates()['item-a'].scrollTop ?? 0).toBe(0);
  });

  it('restores scrollTop once a LATE-mounted scroller binds', () => {
    // mirrors the virtualized trees: the scroll element does not exist at
    // onMount — it binds only after an async load. the restore must wait.
    deserializeViewStates({ 'item-a': { value: 0, scrollTop: 120 } });
    const h = mountHarness('item-a');
    expect(h.api.getScrollEl()).toBeUndefined();
    h.api.showScroller();
    flushSync();
    expect(h.api.getScrollEl()!.scrollTop).toBe(120);
    h.destroy();
  });

  it('a REBOUND scroller is re-scrolled to the shadow position (cycles keep your place)', () => {
    deserializeViewStates({ 'item-a': { value: 0, scrollTop: 120 } });
    const h = mountHarness('item-a');
    h.api.showScroller();
    flushSync();
    h.api.hideScroller();
    flushSync();
    h.api.showScroller();   // fresh el arrives at 0 — must return to the shadow
    flushSync();
    expect(h.api.getScrollEl()!.scrollTop).toBe(120);
    h.destroy();
  });

  it('no saved scrollTop → no write', () => {
    const h = mountHarness('item-a');
    h.api.showScroller();
    flushSync();
    expect(h.api.getScrollEl()!.scrollTop).toBe(0);
    h.destroy();
  });

  it('RE-APPLIES the restore as async content grows tall enough', () => {
    // fore's bug: content (virtualized lists, derived scans) fills over many
    // frames, so a single-frame restore clamps against a still-short container.
    // manual frame queue so the container can grow BETWEEN frames.
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback): number => { frames.push(cb); return frames.length; });
    const step = (): void => { frames.splice(0).forEach((cb) => cb(0)); };

    deserializeViewStates({ 'item-a': { value: 0, scrollTop: 200 } });
    const h = mountHarness('item-a');
    h.api.setScrollMax(50);     // container starts short
    h.api.showScroller();
    flushSync();
    step();                     // frame 1: 200 clamps to 50
    expect(h.api.getScrollEl()!.scrollTop).toBe(50);
    h.api.setScrollMax(1000);   // content grew
    step();                     // next frame: now reaches the saved 200
    expect(h.api.getScrollEl()!.scrollTop).toBe(200);
    h.destroy();
  });

});

describe('usePaneRowToggle', () => {

  it('a toggled row persists under the pane and restores on remount', () => {
    // accordion rows are virtualized + rebuilt on derive recomputes — local
    // expand state dies on every rebuild ("collapse state doesn't save").
    const h1 = mountHarness('item-a');
    expect(h1.api.rowInitial).toBe(false);
    h1.api.rowSet(true);
    h1.destroy();
    expect(serializeViewStates()['item-a'].expandedRows).toContain('pane:row-1');

    const h2 = mountHarness('item-a');    // rebuild/remount — same pane
    expect(h2.api.rowInitial).toBe(true);
    h2.api.rowSet(false);
    h2.destroy();
    expect(serializeViewStates()['item-a'].expandedRows ?? []).not.toContain('pane:row-1');
  });

  it('a toggle saves each row once and keeps a re-expanded row in place', () => {
    deserializeViewStates({ 'item-a': { expandedRows: ['pane:row-1', 'other', 'other'] } });
    const h = mountHarness('item-a');
    h.api.rowSet(true);
    h.destroy();
    expect(serializeViewStates()['item-a'].expandedRows).toEqual(['pane:row-1', 'other']);
  });

  it('no persistKey → null (row stays purely local)', () => {
    expect(usePaneRowToggle(undefined)).toBeNull();
  });

});

describe('usePaneBlob', () => {

  it('captures the current blob at flush (dump) and destroy, and restores it', () => {
    // the graph's imperative treehouze state: no reactive mirror — capture()
    // only runs at flush/destroy, snapshotting whatever the lib holds now.
    const h1 = mountHarness('item-a');
    expect(h1.api.blobSaved).toBeUndefined();
    h1.api.setBlob({ camera: { zoom: 2 }, coords: { a: [1, 2] } });
    // a dump captures the live blob without waiting for destroy
    expect(serializeViewStates()['item-a'].blob).toEqual({ camera: { zoom: 2 }, coords: { a: [1, 2] } });
    h1.destroy();

    const h2 = mountHarness('item-a');    // reopen — blob restored at init
    expect(h2.api.blobSaved).toEqual({ camera: { zoom: 2 }, coords: { a: [1, 2] } });
    h2.destroy();
  });

  it('an undefined capture does NOT clobber a previously-saved blob', () => {
    // the graph gates capture on graphReady: a flush before the first draw
    // returns undefined and must leave the good saved blob intact.
    deserializeViewStates({ 'item-a': { blob: { camera: { zoom: 3 } } } });
    const h = mountHarness('item-a');     // never calls setBlob → capture() undefined
    serializeViewStates();                // a dump fires while blobValue is undefined
    h.destroy();
    expect(serializeViewStates()['item-a'].blob).toEqual({ camera: { zoom: 3 } });
  });

});

describe('useHost', () => {

  it('reads the tool its host mounted', () => {
    const h = mountHarness('item-a', 'ContextFore');
    expect(h.api.hostToolId).toBe('ContextFore');
    h.destroy();
  });

});
