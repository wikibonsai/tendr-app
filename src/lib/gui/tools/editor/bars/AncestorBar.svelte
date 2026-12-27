<script lang='ts' module>
  import type { BarLinkHover } from './BarLink.svelte';

  export interface AncestorBarProps {
    /** the breadcrumb trail, root-first (filenames) */
    ancestors: string[];
    /** the current node's title, shown as the trailing (bold) crumb */
    current: string;
    /** expansion state — $bindable so the host can reset it on file switch */
    expanded?: boolean;
    /** creatable/missing predicate → zombie styling */
    zombieOf: (name: string) => boolean;
    /** doctype-hover style string for a crumb */
    styleOf: (name: string) => string;
    /** filename → display label (title vs filename per the global setting). Defaults to
     *  identity so callers/tests that pass raw filenames render them unchanged. */
    labelOf?: (name: string) => string;
    /** same-tab navigation for a clicked ancestor */
    onnavigate: (filename: string) => void;
    /** hover in/out for preview */
    onhover: (detail: BarLinkHover | null) => void;
  }
</script>

<script lang='ts'>
  /**
   * The editor's ancestor breadcrumb strip. Renders the trail with a WIDTH-driven
   * middle clamp: keep as many crumbs from both ends as fit the bar, hiding the
   * middle behind a `…`; a caret expands to the full (wrapping) trail. The clamp
   * math lives in gui/util/math.ts (clampToWidth, tested); this owns the measurement
   * wiring + render. See BarLink for the token.
   */
  import BarLink from './BarLink.svelte';
  import Caret from '$lib/gui/components/element/Caret.svelte';
  import { clampToWidth } from '$lib/gui/util/math';
  import type { ClampedList, WidthClamp, CrumbWidths } from '$lib/gui/util/math';

  let {
    ancestors,
    current,
    expanded = $bindable(false),
    zombieOf,
    styleOf,
    labelOf = (n: string): string => n,
    onnavigate,
    onhover,
  }: AncestorBarProps = $props();

  // WIDTH-driven clamp: keep as many crumbs from BOTH ends as fit the bar, hiding
  // the middle behind a `…` (measured below). Count-agnostic — even a SHORT trail
  // clamps when the pane is narrow. crumbFit stores COUNTS; crumbClamp slices the
  // current ancestors so a trail change can't leave stale head/tail on screen.
  let crumbFit: WidthClamp = $state({ clamped: false, headCount: 0, tailCount: 0, hidden: 0 });
  const crumbCollapsible: boolean = $derived(crumbFit.clamped);
  const crumbClamp: ClampedList = $derived.by((): ClampedList => {
    const hidden: number = ancestors.length - crumbFit.headCount - crumbFit.tailCount;
    if (expanded || !crumbFit.clamped || hidden <= 0) {
      return { clamped: false, head: ancestors, tail: [], hidden: 0 };
    }
    return {
      clamped: true,
      head: ancestors.slice(0, crumbFit.headCount),
      tail: crumbFit.tailCount > 0 ? ancestors.slice(ancestors.length - crumbFit.tailCount) : [],
      hidden,
    };
  });

  // measure the FULL trail (hidden, no-wrap) against the bar's width. A separate
  // measurer avoids the render↔measure oscillation a clamp-on-the-visible-bar
  // would cause. We read each crumb's ADVANCE (rect-left deltas, margins included)
  // so the fit is genuinely width-driven, not a fixed head/tail count.
  let crumbBarEl: HTMLDivElement | undefined = $state();
  let crumbMeasureEl: HTMLDivElement | undefined = $state();
  const CRUMB_CARET_RESERVE: number = 24; // the shared Caret's 20px click slot + its 4px margin
  function measureCrumbFit(): void {
    if (!crumbBarEl || !crumbMeasureEl) return;
    const crumbEls: HTMLElement[] = Array.from(crumbMeasureEl.querySelectorAll<HTMLElement>('.breadcrumb'));
    const curEl: HTMLElement | null = crumbMeasureEl.querySelector<HTMLElement>('.breadcrumb-current');
    const ellEl: HTMLElement | null = crumbMeasureEl.querySelector<HTMLElement>('.crumb-ellipsis-measure');
    const ellSep: Element | null = ellEl?.nextElementSibling ?? null;
    if (!curEl) return;
    const lefts: number[] = crumbEls.map((el: HTMLElement): number => el.getBoundingClientRect().left);
    const curLeft: number = curEl.getBoundingClientRect().left;
    const items: number[] = crumbEls.map((_el: HTMLElement, i: number): number =>
      (i + 1 < lefts.length ? lefts[i + 1] : curLeft) - lefts[i]);
    const ellAdvance: number = (ellEl && ellSep)
      ? ellSep.getBoundingClientRect().right - ellEl.getBoundingClientRect().left
      : 24;
    const widths: CrumbWidths = {
      items,
      current: curEl.getBoundingClientRect().width,
      ellipsis: ellAdvance,
    };
    crumbFit = clampToWidth(ancestors, widths, crumbBarEl.clientWidth, CRUMB_CARET_RESERVE);
  }
  let crumbRaf: number = 0;
  function scheduleMeasureCrumbFit(): void {
    if (crumbRaf) return;
    crumbRaf = requestAnimationFrame(() => { crumbRaf = 0; measureCrumbFit(); });
  }

  // re-measure when the trail changes, the LABELS change (title↔filename toggle shifts
  // every crumb's width), or the bar resizes
  $effect(() => {
    const _crumbs = ancestors;
    const _label = labelOf;
    scheduleMeasureCrumbFit();
  });
  $effect(() => {
    if (!crumbBarEl) return;
    const ro: ResizeObserver = new ResizeObserver(() => scheduleMeasureCrumbFit());
    ro.observe(crumbBarEl);
    // window resize as a belt-and-suspenders — some pane layouts don't reflow the
    // bar's box in a way the ResizeObserver catches, but the view width changed.
    const onResize = (): void => scheduleMeasureCrumbFit();
    window.addEventListener('resize', onResize);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', onResize);
      if (crumbRaf) cancelAnimationFrame(crumbRaf);
    };
  });
</script>

<div class="editor-ancestor-bar" bind:this={crumbBarEl}>
  {#if crumbCollapsible}
    <Caret open={expanded} label={expanded ? 'Collapse ancestors' : 'Show all ancestors'} onclick={() => expanded = !expanded} />
  {/if}
  <div class="breadcrumbs">
    {#snippet crumb(ancestor: string)}
      <BarLink
        label={labelOf(ancestor)}
        filename={ancestor}
        zombie={zombieOf(ancestor)}
        style={styleOf(ancestor)}
        onactivate={() => onnavigate(ancestor)}
        {onhover}
      />
      <span class="breadcrumb-sep">&gt;</span>
    {/snippet}
    {#each crumbClamp.head as ancestor (ancestor)}
      {@render crumb(ancestor)}
    {/each}
    {#if crumbClamp.clamped}
      <button class="bar-toggle" title="Show {crumbClamp.hidden} hidden ancestors" onclick={() => expanded = true}>…</button>
      <span class="breadcrumb-sep">&gt;</span>
      {#each crumbClamp.tail as ancestor (ancestor)}
        {@render crumb(ancestor)}
      {/each}
    {/if}
    <span class="breadcrumb-current">{current}</span>
  </div>
  <!-- hidden full-width measurer (all crumbs, no wrap): per-crumb advances feed the
       width-driven clamp (crumbFit). The VISIBLE bar renders crumbClamp. -->
  <div class="breadcrumbs breadcrumbs-measure" bind:this={crumbMeasureEl} aria-hidden="true">
    {#each ancestors as ancestor (ancestor)}
      <span class="breadcrumb">{labelOf(ancestor)}</span>
      <span class="breadcrumb-sep">&gt;</span>
    {/each}
    <span class="breadcrumb-current">{current}</span>
    <!-- sample of the clamp `…` (+ its sep) so its real advance feeds the fit -->
    <button class="bar-toggle crumb-ellipsis-measure" tabindex="-1">…</button>
    <span class="breadcrumb-sep">&gt;</span>
  </div>
</div>

<style>
  .editor-ancestor-bar {
    display: flex;
    align-items: flex-start;
    padding: 2px 8px;
    /* faint so the multiplexer bar reads as the heavier pane boundary */
    border-bottom: 1px solid color-mix(in srgb, var(--wb-accent-color-light) 35%, transparent);
    background-color: var(--wb-editor-banner-bg);
    flex-shrink: 0;
  }

  .breadcrumbs {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    font-size: 0.8em;
    line-height: 1.5;
    min-width: 0;
    flex: 1;
  }

  /* hidden full-width measurer: off-flow + single line so each crumb reports its natural
     width (feeds the width-driven clamp). Never shown; never affects the bar's layout. */
  .breadcrumbs-measure {
    position: absolute;
    visibility: hidden;
    pointer-events: none;
    flex: none;
    flex-wrap: nowrap;
    white-space: nowrap;
    width: max-content;   /* size to the full trail, not shrink-wrapped by the container */
  }

  /* fold caret = the shared Caret element; the bar's align-items: flex-start pins
     it to the FIRST row when the trail expands to multiple rows */

  /* in the bars the glyph centers in its slot (a bit further left), with room before the trail */
  .editor-ancestor-bar :global(.caret) {
    justify-content: center;
    margin-right: 4px;
  }

  /* measurer crumb: nowrap so its natural width matches the visible BarLink token */
  .breadcrumb {
    white-space: nowrap;
  }

  .breadcrumb-sep {
    color: var(--wb-accent-text-color);
    margin: 0 3px;
    opacity: 0.5;
  }

  .breadcrumb-current {
    color: var(--wb-text-color);
    font-weight: 600;
    white-space: nowrap;
  }

  /* clamp toggle (the crumb …) — quiet until hover */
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
</style>
