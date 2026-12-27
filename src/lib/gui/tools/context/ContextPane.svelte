<script lang='ts'>
  import type { Snippet } from 'svelte';

  interface Props {
    title: string;
    description?: string;
    count?: number;
    collapsed?: boolean;
    // false = a fixed section header (no chevron, no toggle) — for single-pane
    // focused views where the view tab already does the collapsing
    collapsible?: boolean;
    // show the ⠿ handle — only for hosts that wire pane drag (ContextPhase +
    // the ContextRefs linked/unlinked panes, via use-pane-reorder)
    dragHandle?: boolean;
    dropPosition?: 'before' | 'after' | null;
    icon?: Snippet;
    headerExtra?: Snippet;
    children: Snippet;
  }

  let {
    title,
    description = '',
    count = 0,
    collapsed = $bindable(false),
    collapsible = true,
    dragHandle = false,
    dropPosition = null,
    icon,
    headerExtra,
    children,
  }: Props = $props();
</script>

<div
  class="context-pane"
  class:drop-before={dropPosition === 'before'}
  class:drop-after={dropPosition === 'after'}
>
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="pane-header" class:static={!collapsible} title={description} onclick={() => { if (collapsible) collapsed = !collapsed; }}>
    {#if icon}
      <span class="pane-icon" class:closed={collapsed}>{@render icon()}</span>
    {/if}
    <span class="pane-title">{title}</span>
    <span class="pane-spacer"></span>
    {#if count > 0}
      <span class="pane-count">{count}</span>
    {/if}
    {#if headerExtra}
      <!-- svelte-ignore a11y_click_events_have_key_events -->
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <span class="pane-header-extra" onclick={(e) => e.stopPropagation()}>
        {@render headerExtra()}
      </span>
    {/if}
    {#if dragHandle}
      <span class="drag-handle">⠿</span>
    {/if}
  </div>
  {#if !collapsible || !collapsed}
    <div class="pane-body">
      {@render children()}
    </div>
  {/if}
</div>

<style>
  /* flat headers (no banner color); the icon-accent + hover delineate */
  .context-pane {
    position: relative;
    container-type: inline-size;
  }

  .context-pane.drop-before::before {
    content: '';
    position: absolute;
    top: -1px;
    left: 4px;
    right: 4px;
    height: 2px;
    background-color: var(--wb-hover-color);
    border-radius: 1px;
    pointer-events: none;
    z-index: 1;
  }

  .context-pane.drop-after::after {
    content: '';
    position: absolute;
    bottom: -1px;
    left: 4px;
    right: 4px;
    height: 2px;
    background-color: var(--wb-hover-color);
    border-radius: 1px;
    pointer-events: none;
    z-index: 1;
  }

  .pane-header {
    display: flex;
    align-items: center;
    /* flush L/R: the header hover wash fills edge-to-edge (no rounded-pill inset);
       the icon sits at the left edge, aligned with the flush child rows. */
    padding: 6px 0;
    cursor: pointer;
    user-select: none;
  }

  /* a smidge of air between the count and the drag handle (scoped to the header) */
  .drag-handle {
    margin-left: 6px;
  }

  .pane-header.static {
    cursor: default;
  }

  .pane-header:hover {
    background-color: var(--wb-hover-bg);
  }

  .pane-icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 16px;
    height: 16px;
    /* open = accent highlight, closed = greyed (the section's open/closed cue) */
    color: var(--wb-accent, var(--wb-text-color));
    flex-shrink: 0;
    /* a touch of left air off the edge; 6px to the title */
    margin: 0 6px 0 6px;
    transition: color 0.12s ease;
  }
  /* the section glyphs ship at wildly different intrinsic widths (10–16px); cap them so
     the widest (zombie, 16px) no longer fills the box and they all center consistently */
  .pane-icon :global(svg) {
    max-width: 14px;
    max-height: 14px;
  }

  .pane-icon.closed {
    color: var(--wb-accent-text-color);
  }

  .pane-title {
    font-size: 0.8em;
    font-weight: 600;
    color: var(--wb-text-color);
    text-transform: uppercase;
    letter-spacing: 0.03em;
  }

  .pane-count {
    font-size: 0.7em;
    color: var(--wb-accent-text-color);
    background-color: var(--wb-accent-color-light);
    padding: 1px 6px;
    border-radius: 10px;
    margin-left: 8px;
  }

  .pane-spacer {
    flex: 1;
  }

  .pane-header-extra {
    display: flex;
    align-items: center;
    margin-right: 6px;
    min-width: 0;
    overflow: hidden;
  }

  /* drag handle styles are in app.css */

  /* members sit flush under the header (no per-level indent): with the caret gone the
     header reads as a flat grey marker, not a collapsible tree node, so the indent step
     that distinguished it from its members is no longer needed. */
  .pane-body {
    padding: 2px 0 6px 0;
    columns: 1;
  }

  @container (min-width: 400px) {
    .pane-body {
      columns: 2;
      column-gap: 4px;
    }
  }

  @container (min-width: 600px) {
    .pane-body {
      columns: 3;
      column-gap: 4px;
    }
  }

  @container (min-width: 800px) {
    .pane-body {
      columns: 4;
      column-gap: 4px;
    }
  }
</style>
