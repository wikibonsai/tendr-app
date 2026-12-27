<script lang='ts'>
  /**
   * The follow-active-file crosshair toggle shared by the tree toolbars
   * (FileTree + Knowtree carried byte-identical copies) — one icon, one title,
   * one active state. Skin comes from the app-level .tree-toolbar-btn.
   */
  interface Props {
    follow: boolean;
    ontoggle: () => void;
  }

  let { follow, ontoggle }: Props = $props();
</script>

<button
  class="tree-toolbar-btn follow-toggle"
  class:active={follow}
  onclick={ontoggle}
  title={follow ? 'Following active file (click to unfollow)' : 'Not following (click to follow active file)'}
>
  <!-- stroke crosshair (matches the toolbar's stroke-drawn icon family) -->
  <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"><circle cx="8" cy="8" r="4"/><line x1="8" y1="1.2" x2="8" y2="3.2"/><line x1="8" y1="12.8" x2="8" y2="14.8"/><line x1="1.2" y1="8" x2="3.2" y2="8"/><line x1="12.8" y1="8" x2="14.8" y2="8"/><circle cx="8" cy="8" r="1" fill="currentColor" stroke="none"/></svg>
</button>

<style>
  .follow-toggle.active {
    color: var(--wb-syntax-wiki);
  }
</style>
