<script lang="ts">
  import type { Writable } from 'svelte/store';
  import { getDragDropIndicator } from '$lib/gui/context';
  import type { DragDropIndicator } from '$lib/gui/state';
  import { armTabPress, consumeClickSuppression } from '$lib/gui/interact/dnd/pointer-drag';
  import CloseIcon from '$lib/gui/components/icons/CloseIcon.svelte';

  interface Props {
    itemId: string;
    nodeId: string;
    isActive: boolean;
    title: string;
    // optional leading Tool.icon svg (tool tabs); absent for file/media tabs
    iconSvg?: string;
    onTabClick: (event: MouseEvent) => void;
    onRemoveClick: (event: MouseEvent) => void;
  }

  let { itemId, nodeId, isActive, title = $bindable(), iconSvg, onTabClick, onRemoveClick }: Props = $props();

  const dragDropIndicator: Writable<DragDropIndicator> = getDragDropIndicator();

  let isSelected = $derived(($dragDropIndicator.draggedData.length > 1) && $dragDropIndicator.draggedData.some(tab => tab.nodeId === nodeId && tab.itemId === itemId));

  // drag: the pointer machine (see gui/interact/dnd/pointer-drag.ts for why html5 dnd is out).
  // A completed drag suppresses the tab's click (a drag is not a click).
  function press(e: PointerEvent): void {
    armTabPress(e, { itemId, nodeId }, title, dragDropIndicator);
  }
  function click(e: MouseEvent): void {
    if (consumeClickSuppression()) return;
    onTabClick(e);
  }
</script>

<!-- svelte-ignore a11y_click_events_have_key_events -->
<!-- svelte-ignore a11y_interactive_supports_focus -->
<div class="tab {isActive ? 'active' : ''} {isSelected ? 'selected' : ''}"
     role="tab"
     title={title}
     onclick={click}
     onpointerdown={press}>
  {#if iconSvg}
    <!-- trusted: iconSvg = app-built ICONS.* constant, never note-derived -->
    <!-- eslint-disable-next-line svelte/no-at-html-tags -->
    <span class="tab-icon">{@html iconSvg}</span>
  {/if}
  <span class="tab-title">{title}</span>
  <button class="close-x rm-tab-btn" onclick={(event) => { event.stopPropagation(); onRemoveClick(event); }}>
    <CloseIcon />
  </button>
</div>

<style>
  .tab {
    /* sublime-style (2026-09-08): each tab keeps a READABLE width (content-sized
       between a floor + cap); the strip scrolls when they overflow the bar
       (ViewToolBarMain). No squeeze-to-slivers. */
    flex: 0 0 auto;
    min-width: 90px;
    max-width: 200px;
    border-radius: 10px 10px 0 0;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 5px 10px;
    margin-right: 2px;
    cursor: pointer;
    background-color: var(--tab-inactive-bg);
    border-bottom: none;
    transition: min-width 0.12s ease, flex-grow 0.08s linear;
  }


  .tab:hover {
    /* a neutral step off the inactive surface (NOT the accent) — nudged toward the
     * text color so it reads in both light + dark */
    background-color: color-mix(in srgb, var(--wb-accent-color-light) 88%, var(--wb-text-color));
  }

  .tab.active {
    /* follows the editor content surface so the active tab reads as continuous
     * with the pane below it — in dark theme this makes it darker than the
     * inactive tabs, which sit near the menu color. */
    background-color: var(--wb-editor-content-bg);
    /* the active tab gets a wider cap so more of the filename shows */
    flex: 0 0 auto;
    min-width: 120px;
    max-width: 260px;
  }

  .tab.selected {
    border: 1px ridge var(--wb-hover-color);
  }

  /* islands: each tab is its own pill in the bar. a look changes a tab's shape, not
   * its colors: the active tab still matches the file content below it. */
  :global(html[data-look='islands']) .tab {
    border-radius: 6px;
    margin: 4px 0 4px 4px;
    padding: 4px 10px;
  }

  .tab-icon {
    display: inline-flex;
    align-items: center;
    flex-shrink: 0;
    margin-right: 5px;
    /* match the title's type scale so the glyph sits at cap height */
    font-size: 0.85rem;
    color: var(--wb-text-color);
  }

  /* normalize @html tool icons (same treatment as the sidebar icon strips):
     block-display kills the baseline gap; overflow visible because the
     link-view icons shift their chain glyph past the viewBox edge. */
  .tab-icon :global(svg) {
    display: block;
    width: 14px;
    height: 14px;
    overflow: visible;
  }

  .tab-title {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    flex: 1;
    min-width: 0;
    /* smaller type so long filenames show more before truncating */
    font-size: 0.78rem;
  }

  /* rides the app-level .close-x; a square box keeps its hover circle round */
  .rm-tab-btn {
    width: 18px;
    height: 18px;
    margin-left: 0.5rem;
    flex-shrink: 0;
    font-size: 14px;
    line-height: 0;
  }
</style>
