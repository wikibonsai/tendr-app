<script lang="ts">
  // Shared ROOT cell for the file tree and knowtree toolbars. The root behaves like a child tree
  // row — flat at rest, the WHOLE cell highlights on hover (not just the name text) and
  // click selects it (so a create targets the root). Optional: a leading slot (knowtree's
  // graph dot), a trailing slot at the row's right end (knowtree's build state), double-click
  // (open the root index), and a context menu (file-tree's root folder menu).
  import type { Snippet } from 'svelte';

  interface Props {
    name: string;
    /** highlighted as the selected create-target */
    selected?: boolean;
    /** a drag is over the root, and a drop lands inside it */
    dropInside?: boolean;
    title?: string;
    /** click → select the root (create targets it) */
    onselect?: () => void;
    /** double-click → open the root (knowtree index note); omit where the root can't open */
    onopen?: () => void;
    /** right-click → the owner's root menu (file-tree) */
    oncontextmenu?: (event: MouseEvent) => void;
    /** leading content before the name (e.g. knowtree's NodeLink + Node dot) */
    leading?: Snippet;
    /** trailing content at the row's right end (the tree's loader, its status badge); a click on it neither selects nor opens the root */
    trailing?: Snippet;
    /** doctype hover-tint (doctypeHoverStyle string, sets --hover-doctype) — the
     *  root highlights to its doctype color like any child row; absent → the
     *  default green fallback (file-tree root, undeclared doctypes) */
    hoverStyle?: string;
  }

  let { name, selected = false, dropInside = false, title = '', onselect, onopen, oncontextmenu, leading, trailing, hoverStyle = '' }: Props = $props();
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->

<!-- svelte-ignore a11y_click_events_have_key_events -->
<div
  class="root-cell"
  class:selected
  class:drop-inside={dropInside}
  {title}
  style={hoverStyle}
  onclick={() => onselect?.()}
  ondblclick={() => onopen?.()}
  oncontextmenu={(e) => oncontextmenu?.(e)}
>
  {#if leading}<span class="root-leading">{@render leading()}</span>{/if}
  <!-- the NAME is a direct open affordance when the root can open (RULED
       2026-09-19, a slight divergence from child rows); openless roots
       (file tree) let the click fall through to select -->
  {#if onopen}
    <!-- svelte-ignore a11y_click_events_have_key_events -->
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <span class="root-name root-name-openable" onclick={(e) => { e.stopPropagation(); onopen?.(); }}>{name}</span>
  {:else}
    <span class="root-name">{name}</span>
  {/if}
  {#if trailing}
    <!-- svelte-ignore a11y_click_events_have_key_events -->
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <span class="root-trailing" onclick={(e) => e.stopPropagation()} ondblclick={(e) => e.stopPropagation()}>{@render trailing()}</span>
  {/if}
</div>

<style>
  .root-cell {
    display: flex;
    align-items: center;
    gap: 2px;
    padding: 6px 10px;
    flex-shrink: 0;
    cursor: pointer;
    font-size: 0.8em;
    font-weight: 600;
    color: var(--wb-text-color);
    text-transform: uppercase;
    letter-spacing: 0.03em;
    min-width: 0;
    /* flat at rest (no banner tint); hover + selected provide the only fills */
  }
  /* whole-cell hover, exactly like a child tree row (not just the name text);
     hover + selected tint the name to the root's DOCTYPE color (--hover-doctype,
     set via the hoverStyle prop), falling back to the link green. The child rows'
     stale hover tint bug doesn't apply here — the root has no keyboard cursor. */
  .root-cell:hover { background-color: var(--wb-hover-bg); }
  .root-cell:hover .root-name { color: var(--hover-doctype, var(--wb-syntax-wiki)); }
  /* selected create-target: the whole cell, like a selected tree row */
  .root-cell.selected { background-color: var(--wb-accent-color-light); }
  .root-cell.selected .root-name { color: var(--hover-doctype, var(--wb-syntax-wiki)); }
  /* the drop mark a tree row wears for a drop inside it; an inset line, so the cell keeps its size */
  .root-cell.drop-inside { box-shadow: inset 0 0 0 1px var(--wb-hover-color); }

  .root-name {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    min-width: 0;
    padding: 1px 2px;
  }
  /* fixed 20px slot, CENTERED — the caret (file) and the graph dot (sem) sit at the same
     spot, centered between the row's left edge and the name, so the name is at the same x in
     both and toggling views reads as the dot being swapped for the caret in place. overflow
     stays visible so the knowtree dot can still enlarge on hover without cropping. */
  .root-leading { display: inline-flex; align-items: center; justify-content: center; width: 20px; }
  .root-leading :global(.node-dot) { margin-right: 0; }          /* dot centers in the slot */
  .root-leading :global(.caret) { justify-content: center; }     /* caret glyph centers too (the row variant right-aligns it) */
  .root-trailing { display: inline-flex; align-items: center; margin-left: auto; padding-left: 4px; }
</style>
