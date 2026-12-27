<script lang="ts" generics="T">
  /**
   * Windowed list — renders only the rows in (and near) the viewport, so DOM cost
   * tracks the viewport, not the item count. Backed by @tanstack/svelte-virtual.
   *
   * Own scroll container: short lists render fully; past `maxHeight` the list
   * scrolls internally and virtualizes. Row heights are measured (measureElement),
   * so `estimateSize` is only a first-paint hint — uniform or varied rows both work.
   *
   * Usage:
   *   <VirtualList {items} maxHeight="50vh">
   *     {#snippet row(item, i)}<MyRow data={item} />{/snippet}
   *   </VirtualList>
   */
  import { get } from 'svelte/store';
  import { createVirtualizer } from '@tanstack/svelte-virtual';
  import type { Snippet } from 'svelte';

  interface Props {
    items: T[];
    row: Snippet<[T, number]>;
    estimateSize?: number;   // px per row — a first-paint hint; actual heights are measured
    overscan?: number;       // rows rendered beyond the viewport (smoother fast scroll)
    maxHeight?: string;      // list scrolls internally past this (CSS length)
  }
  let { items, row, estimateSize = 28, overscan = 8, maxHeight = '50vh' }: Props = $props();

  let scrollEl: HTMLDivElement | undefined = $state();

  // init with static values (reading props here would only capture their first
  // value); the $effect below immediately syncs the real count/overscan on mount.
  const virtualizer = createVirtualizer<HTMLDivElement, HTMLElement>({
    count: 0,
    getScrollElement: () => scrollEl ?? null,
    estimateSize: () => estimateSize,
    overscan: 8,
  });

  // Keep count + the (late-bound) scroll element synced. get() reads the instance
  // WITHOUT subscribing the effect to the store — reading $virtualizer here would
  // make the effect re-run on every scroll tick and loop against its own setOptions.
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

  // measure each rendered row's true height (handles non-uniform rows + font/zoom)
  function measure(node: HTMLElement) {
    get(virtualizer).measureElement(node);
    return { destroy() {} };
  }
</script>

<div bind:this={scrollEl} class="vlist" style="max-height: {maxHeight};">
  <div class="vlist-inner" style="height: {$virtualizer.getTotalSize()}px;">
    {#each $virtualizer.getVirtualItems() as v (v.key)}
      <!-- guard: when `items` shrinks the virtualizer can briefly hold a virtual item
           whose index is now out of range (before setOptions({count}) settles), so
           items[v.index] is undefined — don't render a row snippet against it. -->
      {#if items[v.index] !== undefined}
        <div
          class="vlist-row"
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
  .vlist {
    overflow-y: auto;
    overflow-x: hidden;
  }
  .vlist-inner {
    position: relative;
    width: 100%;
  }
  .vlist-row {
    position: absolute;
    top: 0;
    left: 0;
    width: 100%;
  }
</style>
