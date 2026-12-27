<script lang='ts' module>
  import type { BarLinkHover } from './BarLink.svelte';

  export interface ChildrenBarProps {
    /** the knowtree children (filenames) */
    children: string[];
    /** expansion state — $bindable so the host can reset it on file switch */
    expanded?: boolean;
    /** creatable/missing predicate → zombie styling */
    zombieOf: (name: string) => boolean;
    /** doctype-hover style string for a child */
    styleOf: (name: string) => string;
    /** filename → display label (title vs filename per the global setting). Defaults to
     *  identity so callers/tests that pass raw filenames render them unchanged. */
    labelOf?: (name: string) => string;
    /** modifier-aware navigation: the raw click event + the child filename */
    onactivate: (event: MouseEvent, filename: string) => void;
    /** hover in/out for preview */
    onhover: (detail: BarLinkHover | null) => void;
  }
</script>

<script lang='ts'>
  /**
   * The editor's knowtree children strip. Renders the children as a wrapping row of
   * tokens with a ROW-based clamp: the list clips to CHILD_CLAMP_ROWS rows and a
   * trailing `…` (absolutely anchored to the last visible element) marks the
   * overflow; a caret expands to the full list. clampRows (gui/util/math.ts, tested)
   * does the row math; this owns the measurement wiring + render. Token = BarLink.
   */
  import BarLink from './BarLink.svelte';
  import Caret from '$lib/gui/components/element/Caret.svelte';
  import { clampRows } from '$lib/gui/util/math';
  import type { RowClamp } from '$lib/gui/util/math';

  let {
    children,
    expanded = $bindable(false),
    zombieOf,
    styleOf,
    labelOf = (n: string): string => n,
    onactivate,
    onhover,
  }: ChildrenBarProps = $props();

  const CHILD_CLAMP_ROWS: number = 2;

  let childrenListEl: HTMLDivElement | undefined = $state();
  let childRows: RowClamp = $state({ rows: 0, hidden: 0 });
  // where the trail-off … anchors: right edge of the last element (link OR
  // separator) still on a visible row — absolutely positioned so it can sit
  // inside the clipped container without shifting the wrap it just measured
  let childTrail: { left: number; top: number } | null = $state(null);

  function measureChildRows(): void {
    if (!childrenListEl) return;
    const tops: number[] = Array.from(
      childrenListEl.querySelectorAll<HTMLElement>('.bar-link')
    ).map((el: HTMLElement) => el.offsetTop);
    const next: RowClamp = clampRows(tops, CHILD_CLAMP_ROWS);
    if (next.rows !== childRows.rows || next.hidden !== childRows.hidden) {
      childRows = next;
    }
    let anchor: { left: number; top: number } | null = null;
    if (next.hidden > 0) {
      const rowTops: number[] = [];
      const els: HTMLElement[] = Array.from(
        childrenListEl.querySelectorAll<HTMLElement>('.bar-link, .child-sep'));
      for (const el of els) {
        let idx: number = rowTops.indexOf(el.offsetTop);
        if (idx === -1) {
          rowTops.push(el.offsetTop);
          idx = rowTops.length - 1;
        }
        if (idx < CHILD_CLAMP_ROWS) {
          // keep the … inside the container even when the row runs full
          const left: number = Math.min(
            el.offsetLeft + el.offsetWidth, childrenListEl.clientWidth - 14);
          anchor = { left, top: el.offsetTop };
        }
      }
    }
    if (anchor?.left !== childTrail?.left || anchor?.top !== childTrail?.top) {
      childTrail = anchor;
    }
  }

  // rAF-coalesced measure. measureChildRows() reads offsets (forced layout) and writes
  // childRows/childTrail, which reclamps the row and RESIZES childrenListEl — re-firing the
  // ResizeObserver below. Measuring synchronously from the observer thus thrashes layout and
  // trips "ResizeObserver loop completed with undelivered notifications". Deferring to the
  // next frame runs the measure once, AFTER layout settles, and coalesces the effect + the
  // observer into a single pass — breaking the feedback cycle.
  let measureRaf: number = 0;
  function scheduleMeasureChildRows(): void {
    if (measureRaf) return;               // one measure per frame, no matter how many triggers
    measureRaf = requestAnimationFrame(() => {
      measureRaf = 0;
      measureChildRows();
    });
  }

  // caret shows only when there is genuinely something to unfold/refold
  const childExpandable: boolean = $derived(
    expanded ? childRows.rows > CHILD_CLAMP_ROWS : childRows.hidden > 0);

  // re-measure when the child-set changes or the clamp toggles (the toggle
  // button shares the row, so its width shifts the wrap)
  $effect(() => {
    const _kids = children;
    const _open = expanded;
    const _label = labelOf;   // re-measure on a title↔filename toggle (widths shift)
    scheduleMeasureChildRows();
  });

  // …and when the pane resizes
  $effect(() => {
    if (!childrenListEl) return;
    const ro: ResizeObserver = new ResizeObserver(() => scheduleMeasureChildRows());
    ro.observe(childrenListEl);
    return () => { ro.disconnect(); if (measureRaf) cancelAnimationFrame(measureRaf); };
  });
</script>

<div class="editor-children-bar">
  {#if childExpandable}
    <Caret open={expanded} label={expanded ? 'Collapse children' : 'Show all children'} onclick={() => expanded = !expanded} />
  {/if}
  <div class="children-list" class:clamped={!expanded} bind:this={childrenListEl}>
    {#each children as child, i (child)}
      {#if i > 0}<span class="child-sep">•</span>{/if}
      <BarLink
        label={labelOf(child)}
        filename={child}
        zombie={zombieOf(child)}
        style={styleOf(child)}
        onactivate={(e) => onactivate(e, child)}
        {onhover}
      />
    {/each}
    {#if !expanded && childRows.hidden > 0 && childTrail}
      <button
        class="bar-toggle trail"
        style="left: {childTrail.left + 4}px; top: {childTrail.top}px"
        title="Show {childRows.hidden} hidden children"
        onclick={() => expanded = true}
      >…</button>
    {/if}
  </div>
</div>

<style>
  .editor-children-bar {
    display: flex;
    align-items: flex-start;
    padding: 1px 8px;
    min-height: 12px;
    /* faint so the multiplexer bar reads as the heavier pane boundary */
    border-top: 1px solid color-mix(in srgb, var(--wb-accent-color-light) 35%, transparent);
    background-color: var(--wb-editor-banner-bg);
    font-size: 0.75em;
    flex-shrink: 0;
  }

  .children-list {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    flex: 1;
    min-width: 0;
    /* explicit so the clamp height below equals exactly N rows */
    line-height: 1.5;
    /* containing block for the absolutely-anchored trail … */
    position: relative;
  }

  /* row clamp — whole rows clip; the +N toggle (measured via clampRows) sits
     OUTSIDE this container so it survives the clip */
  .children-list.clamped {
    max-height: calc(2 * 1.5em);
    overflow: hidden;
  }

  .child-sep {
    color: var(--wb-accent-text-color);
    margin: 0 5px;
    opacity: 0.4;
  }

  /* fold caret = the shared Caret element; the bar's align-items: flex-start pins
     it to the FIRST row when the list expands to multiple rows */

  /* in the bars the glyph centers in its slot (a bit further left), with room before the list */
  .editor-children-bar :global(.caret) {
    justify-content: center;
    margin-right: 4px;
  }

  /* clamp toggle (the trailing …) — quiet until hover, absolutely anchored */
  .bar-toggle {
    background: none;
    border: none;
    padding: 0 3px;
    font-size: inherit;
    font-family: inherit;
    line-height: inherit;
    color: var(--wb-accent-text-color);
    cursor: pointer;
    opacity: 0.8;
    white-space: nowrap;
  }

  .bar-toggle:hover {
    color: var(--wb-text-color);
    opacity: 1;
  }

  /* children's … trails the last VISIBLE element (anchor measured alongside the
     row clamp) so the clipped list reads as trailing off mid-flow */
  .bar-toggle.trail {
    position: absolute;
  }
</style>
