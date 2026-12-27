<script lang='ts'>
  /**
   * The expand-all / collapse-all button pair, shared by every accordion / tree
   * view (FileTree, Knowtree, Search, and the context views). Presentational:
   * each host owns its own expand/collapse logic (some also reset section state)
   * and passes it in; this renders the two chevron buttons + the shared style.
   * The style matches the toolbar/bulk-toggle outline the hosts used inline
   * (identical across all of them), so it sits seamlessly beside sibling toolbar
   * buttons.
   */
  interface Props {
    onexpand: () => void;
    oncollapse: () => void;
    // completes the tooltips: "Expand <noun>" / "Collapse <noun>"
    noun?: string;
  }

  let { onexpand, oncollapse, noun = 'all' }: Props = $props();
</script>

<!-- collapse on the LEFT, expand on the RIGHT. `.bulk-toggle` stays as the
     identifying hook (specs select it); the skin is the app-level
     .tree-toolbar-btn (app.css). -->
<button class="tree-toolbar-btn bulk-toggle" onclick={oncollapse} title={`Collapse ${noun}`}>
  <!-- fold: chevrons pointing inward -->
  <svg width="11" height="11" viewBox="0 0 10 10"><path d="M2.5 1 L5 3.5 l2.5 -2.5 M2.5 9 L5 6.5 l2.5 2.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
</button>
<button class="tree-toolbar-btn bulk-toggle" onclick={onexpand} title={`Expand ${noun}`}>
  <!-- unfold: chevrons pointing outward -->
  <svg width="11" height="11" viewBox="0 0 10 10"><path d="M2.5 3.5 L5 1 l2.5 2.5 M2.5 6.5 L5 9 l2.5 -2.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
</button>
