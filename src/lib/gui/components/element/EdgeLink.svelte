<script lang='ts'>
  import type { Snippet } from 'svelte';
  import { getNavigate } from '$lib/gui/context';
  import { openGraphAtEdges } from '$lib/gui/interact/nav/nav-graph';

  /**
   * NodeLink's twin for EDGES: where a NodeLink click centers the Graph view on
   * a node, an EdgeLink click opens (or focuses) the Graph view and FRAMES a
   * reftype's edges at a note — pan/zoom so the note and every file in the
   * group are in view. No node becomes the glowing "current" node and treehouze
   * keeps no link focus/hover state; the camera just moves (see graphfocus.ts /
   * Graph.svelte centerOnEdges). Wraps whatever `children` a view renders for
   * the relation (its Edge glyph, next to the reftype name) and makes that the
   * "show links in graph" affordance.
   */

  interface Props {
    source: string;
    targets: string[];
    children: Snippet;
    // fired after the graph is opened — lets a host close itself (see NodeLink)
    onnavigate?: () => void;
  }

  let { source, targets, children, onnavigate }: Props = $props();

  const navigate = getNavigate();

  function handleClick(event: MouseEvent): void {
    // the chip lives on clickable group headers — don't toggle the group
    event.stopPropagation();
    openGraphAtEdges(navigate, source, targets);
    onnavigate?.();
  }
</script>

<!-- svelte-ignore a11y_click_events_have_key_events -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<span class="edge-link" onclick={handleClick}>
  {@render children()}
</span>

<style>
  /* inline-flex + hover-enlarge, matching NodeLink's affordance grammar */
  .edge-link {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transform-origin: center;
    transition: transform 0.12s ease;
  }

  .edge-link:hover {
    transform: scale(1.65);
  }
</style>
