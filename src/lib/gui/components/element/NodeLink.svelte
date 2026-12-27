<script lang='ts'>
  import type { Snippet } from 'svelte';
  import { getNavigate } from '$lib/gui/context';
  import { openGraphAt } from '$lib/gui/interact/nav/nav-graph';

  /**
   * A node display used across views (Knowtree, Context, Search, …). Sibling to
   * WikiLink (SmartLink): where a wikilink click opens the note in the editor, a
   * NodeLink click opens (or focuses, if already open) the Graph view and
   * centers it on this node/file — where that node then glows as the graph's
   * "current" node. Wraps whatever `children` a view renders for the node (its
   * status dot, a graph icon, …) and makes that the "show in graph" affordance —
   * deliberately WITHOUT a hover preview (that's the wikilink/name's job) and
   * enlarging on hover to read as clickable.
   */

  interface Props {
    filename: string;
    children: Snippet;
    // fired after the graph is opened — lets a host (e.g. the Wizard modal) close
    // itself so the graph isn't left behind an overlay.
    onnavigate?: () => void;
  }

  let { filename, children, onnavigate }: Props = $props();

  const navigate = getNavigate();

  function handleClick(event: MouseEvent): void {
    event.stopPropagation();
    // open-or-focus the graph, then center on this node. openViewInMain de-dups,
    // so an already-open graph just recenters.
    openGraphAt(navigate, filename);
    onnavigate?.();
  }
</script>

<!-- svelte-ignore a11y_click_events_have_key_events -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<span class="node-link" onclick={handleClick}>
  {@render children()}
</span>

<style>
  /* inline-flex (not the default inline) so a wrapped child that sizes itself as
     a flex item — e.g. Knowtree's bare `.tree-dot` — keeps its box. A plain inline
     wrapper collapses such children to zero size. */
  .node-link {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transform-origin: center;
    transition: transform 0.12s ease;
  }

  /* enlarge on hover so the dot/icon reads as an interactive target. transform
     doesn't reflow, so neighbors don't shift. */
  .node-link:hover {
    transform: scale(1.65);
  }
</style>
