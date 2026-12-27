<script lang="ts" generics="T">
  /**
   * Windowed TREE — renders only the rows in/near the viewport for a tree the caller
   * has already FLATTENED into a linear list of rows (each carrying its own depth).
   *
   * Why the caller flattens: Knowtree (names + a nodeMap) and FileTree (fs-nodes with
   * `.children`/`.expanded`) have different node shapes and collapse models, but the hard
   * part they SHARE is the window + scroll machinery — so that lives here, and each tree
   * supplies its own `visible rows` derive. Backed by @tanstack/svelte-virtual.
   *
   * Over VirtualList this adds the two things trees need that flat lists don't:
   *   - scroll-to-active: reveal an off-window row when `activeKey` changes (follow), and
   *   - `scrollToKey` (bindable): the parent calls it for keyboard nav that lands on a row
   *     currently outside the window (which therefore isn't in the DOM to scrollIntoView).
   *
   * Usage:
   *   <VirtualTree {items} getKey={r => r.id} activeKey={activeId}
   *                bind:scrollToKey bind:scrollEl>
   *     {#snippet row(item, i)}<MyRow data={item} />{/snippet}
   *   </VirtualTree>
   */
  import { get } from 'svelte/store';
  import { createVirtualizer } from '@tanstack/svelte-virtual';
  import type { Snippet } from 'svelte';
  import { usePaneScrollPersist } from '$lib/gui/tools/tool-view-state.svelte';
  import { initRevealArb, planReveal, type RevealArb } from './reveal-arb';

  interface Props {
    items: T[];
    getKey: (item: T) => string;
    row: Snippet<[T, number]>;
    activeKey?: string | null;               // reveal this row when it changes (follow)
    estimateSize?: number;                   // px per row — first-paint hint; heights are measured
    overscan?: number;
    scrollToKey?: (key: string) => void;     // $bindable — parent calls for keyboard nav
    scrollEl?: HTMLDivElement;               // $bindable — expose the scroller (scroll
                                             // PERSISTENCE is internal — this is for
                                             // parent measurement/debug only)
  }
  let {
    items,
    getKey,
    row,
    activeKey = null,
    estimateSize = 26,
    overscan = 8,
    scrollToKey = $bindable(),
    scrollEl = $bindable(),
  }: Props = $props();

  // init with static values; the $effect below syncs the real count/overscan on mount.
  const virtualizer = createVirtualizer<HTMLDivElement, HTMLElement>({
    count: 0,
    getScrollElement: () => scrollEl ?? null,
    estimateSize: () => estimateSize,
    overscan: 8,
  });

  // Keep count + the (late-bound) scroll element synced. get() reads the instance WITHOUT
  // subscribing the effect to the store (reading $virtualizer would re-run on every scroll
  // tick and loop against its own setOptions).
  $effect(() => {
    const count = items.length;
    const el = scrollEl;
    get(virtualizer).setOptions({
      count,
      getScrollElement: () => el ?? null,
      estimateSize: () => estimateSize,
      overscan,
    });
  });

  // key → index, for scroll-to (rebuilt when items change).
  let keyIndex = $derived.by(() => {
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- rebuilt whole by the derived; never mutated
    const m: Map<string, number> = new Map<string, number>();
    for (let i = 0; i < items.length; i++) { m.set(getKey(items[i]), i); }
    return m;
  });

  function scrollTo(key: string): void {
    const i: number | undefined = keyIndex.get(key);
    if (i === undefined) { return; }
    get(virtualizer).scrollToIndex(i, { align: 'auto' });
  }
  // expose for keyboard nav (parent binds this)
  scrollToKey = scrollTo;

  // scroll persistence — SELF-owned (pane id via context, registry subkey
  // `scrollTop`): restore on (re)bind, shadow-track, teardown-safe write.
  // Tools carry zero scroll wiring; see tool-view-state.svelte.ts.
  usePaneScrollPersist(() => scrollEl);

  // follow: reveal the active row on a real navigation (rAF so measurement settles
  // first). The boot active-key is SWALLOWED on (re)mount, so returning to a hidden
  // view RESTORES the scroll rather than jumping to the active file — reveal engages
  // only when the key changes afterward. See reveal-arb.ts (unconditional: doesn't
  // depend on the saved scroll surviving, which is what used to make the file tree jump).
  let revealArb: RevealArb = initRevealArb();
  $effect(() => {
    const { reveal, arb } = planReveal(revealArb, activeKey);
    revealArb = arb;
    if (reveal && activeKey) { requestAnimationFrame(() => scrollTo(activeKey)); }
  });

  // measure each rendered row's true height (non-uniform rows + font/zoom)
  function measure(node: HTMLElement) {
    get(virtualizer).measureElement(node);
    return { destroy() {} };
  }
</script>

<div bind:this={scrollEl} class="vtree">
  <div class="vtree-inner" style="height: {$virtualizer.getTotalSize()}px;">
    {#each $virtualizer.getVirtualItems() as v (v.key)}
      <!-- guard: when `items` shrinks the virtualizer can briefly hold a virtual item
           whose index is now out of range (before setOptions({count}) settles), so
           items[v.index] is undefined — don't render a row snippet against it. -->
      {#if items[v.index] !== undefined}
        <div
          class="vtree-row"
          data-index={v.index}
          use:measure
          style="transform: translateY({v.start}px);"
        >
          {@render row(items[v.index], v.index)}
        </div>
      {/if}
    {/each}
  </div>
</div>

<style>
  .vtree {
    height: 100%;
    overflow-y: auto;
    overflow-x: hidden;
  }
  .vtree-inner {
    position: relative;
    width: 100%;
  }
  .vtree-row {
    position: absolute;
    top: 0;
    left: 0;
    width: 100%;
  }
</style>
