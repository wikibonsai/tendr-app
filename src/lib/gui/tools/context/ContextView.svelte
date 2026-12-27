<script lang='ts' module>
  import type { Snippet } from 'svelte';

  /**
   * The shared shell every context view wears: a filter + bulk-toggle toolbar
   * over a scrolling content column. Both the per-doc REF views (ContextRefs,
   * fore/back by lens) and the vault-wide PHASE view (ContextPhase) render their
   * panes into the `children` snippet; this owns the wrapper/toolbar/content
   * scaffold + its scoped layout so the two stay in visual lockstep.
   */
  export interface ContextViewProps {
    /** the filter box text (two-way; hosts persist it) */
    filterQuery: string;
    /** expand-all handler (host owns the per-view collect/reset) */
    onexpand: () => void;
    /** collapse-all handler */
    oncollapse: () => void;
    /** BulkToggles tooltip noun ("Expand <noun>"); omit for the default "all" */
    noun?: string;
    /** the scroll container element, handed back for scroll-persistence */
    contentEl?: HTMLDivElement;
    /** value for the content column's `data-drag-zone` (phase pane reorder) */
    dragZone?: string;
    /** the view's panes */
    children: Snippet;
  }
</script>

<script lang='ts'>
  import BulkToggles from '$lib/gui/components/element/BulkToggles.svelte';
  import ClearableInput from '$lib/gui/components/element/ClearableInput.svelte';

  let {
    filterQuery = $bindable(''),
    onexpand,
    oncollapse,
    noun,
    contentEl = $bindable(),
    dragZone,
    children,
  }: ContextViewProps = $props();
</script>

<div class="context-view">
  <div class="context-toolbar">
    <ClearableInput bind:value={filterQuery} placeholder="Filter..." />
    <BulkToggles {onexpand} {oncollapse} {noun} />
  </div>
  <div class="context-content" data-drag-zone={dragZone} bind:this={contentEl}>
    {@render children()}
  </div>
</div>

<style>
  .context-view {
    display: flex;
    flex-direction: column;
    height: 100%;
    width: 100%;
    -webkit-user-select: none;
    user-select: none;
  }

  .context-toolbar {
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 8px 10px;
    border-bottom: 1px solid var(--wb-accent-color-light);
    flex-shrink: 0;
  }

  .context-content {
    flex: 1;
    overflow-y: auto;
    padding: 4px 0;
  }
</style>
