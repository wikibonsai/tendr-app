<script lang="ts">
  // Shared caret / disclosure chevron. One behavior everywhere: the glyph tints to the
  // ACCENT on direct hover and paints NO background of its own, so a caret never competes
  // with the row/cell's full hover highlight — the cell wash fills behind the caret, and
  // only the glyph (not a box) reacts to a direct caret hover. Wraps the shared ChevronIcon.
  import ChevronIcon from '$lib/gui/components/icons/ChevronIcon.svelte';

  interface Props {
    /** chevron points down (expanded) when true, right (collapsed) when false */
    open?: boolean;
    size?: number;
    /** aria-label + tooltip */
    label?: string;
    onclick?: (event: MouseEvent) => void;
  }
  let { open = false, size = 10, label = '', onclick }: Props = $props();
</script>

<button
  class="caret"
  aria-label={label || undefined}
  title={label || undefined}
  aria-expanded={open}
  onclick={(event: MouseEvent) => onclick?.(event)}
>
  <ChevronIcon {open} {size} />
</button>

<style>
  .caret {
    display: inline-flex;
    align-items: center;
    /* right-align the glyph in the slot so caret → next sits at the row gap (not the
       slot's dead space + gap, which read a hair wide); the slot keeps its 20px width
       for column alignment with the leaf-dash / file icons */
    justify-content: flex-end;
    width: 20px;
    height: 20px;
    flex-shrink: 0;
    padding: 0;
    border: none;
    background: none;
    color: var(--wb-accent-text-color);
    cursor: pointer;
  }
  /* glyph → accent on DIRECT hover; NO background box, so the row/cell hover fills behind it */
  .caret:hover { color: var(--wb-accent); }
</style>
