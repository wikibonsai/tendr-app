<script lang="ts">
  // Shared per-row ancestor guide-lines for the file tree and knowtree. One vertical segment
  // per depth level; stacked across rows they read as continuous lines (this replaced the
  // old per-subtree nesting wrapper that used to draw them). The segments are absolutely
  // positioned against the row wrapper's `position: relative`, so this renders inline where
  // placed inside that wrapper. The two trees differ ONLY in the horizontal geometry, so
  // that's props: both align to the right-aligned caret glyph center — file uses
  // offset 29 / step 16 (its caret sits one .label pad deeper), sem uses offset 25 / step 14.
  interface Props {
    /** number of ancestor levels → number of guide segments */
    depth: number;
    /** x of the first guide (px) */
    offset?: number;
    /** horizontal step between levels (px) */
    step?: number;
  }
  let { depth, offset = 8, step = 16 }: Props = $props();
</script>

{#each Array.from({ length: depth }) as _, k (k)}
  <span class="tree-guide" style="left: {offset + k * step}px"></span>
{/each}

<style>
  /* per-row vertical guide segment; stacks with the rows above/below into a line */
  .tree-guide {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 1px;
    background-color: var(--wb-accent-color-light);
    pointer-events: none;
    z-index: 0;
  }
</style>
