<script lang="ts">
  /**
   * The drag-reorderable activity-icon group in one toolbar-side rail (left or right).
   * A consumer of the shared pointer-drag machine (interact/dnd): its own drag kind
   * keeps activity drags out of the multiplex-item zones, and both rails accept it, so
   * an icon moves between them. The layout persists in settings.activityBar; the parent
   * supplies the action closures (which need app context), the derived rails, and a
   * persist hook. Pure layout logic lives in ./activity-bar.ts.
   */
  import type { Component } from 'svelte';
  import { registerDragZone, armPress, consumeClickSuppression, slotFromPointer, slotIndicatorPos } from '$lib/gui/interact/dnd/pointer-drag';
  import type { Writable } from 'svelte/store';
  import type { DragDropIndicator } from '$lib/gui/state';
  import { getSettings, getDragDropIndicator } from '$lib/gui/context';
  import { moveToRail } from './activity-bar';
  import type { ActivityRails, RailSide } from './activity-bar';

  interface ActivityAction {
    title: string;
    icon: Component;
    run: () => void;
  }

  let { side, rails, actions, onReorderPersist }: {
    side: RailSide;
    rails: ActivityRails;
    actions: Record<string, ActivityAction>;
    onReorderPersist: () => void;
  } = $props();

  const DRAG_KIND: string = 'activity-icons';
  const NODE_ID: string = $derived(`activitybar-${side}`);

  const settings = getSettings();
  const dragDropIndicator: Writable<DragDropIndicator> = getDragDropIndicator();

  let groupEl: HTMLDivElement | undefined = $state();
  let dropSlot: number = $state(-1);
  let dropPos: number = $state(0);

  let order: string[] = $derived(rails[side]);

  $effect(() => registerDragZone(NODE_ID, {
    kinds: [DRAG_KIND],
    over: overAt,
    drop: dropAt,
    leave: (): void => { dropSlot = -1; },
  }));

  function press(e: PointerEvent, id: string): void {
    armPress(e, {
      getPayload: () => [{ itemId: id, nodeId: NODE_ID }],
      label: actions[id].title,
      kind: DRAG_KIND,
      indicator: dragDropIndicator,
      onEnd: (): void => { dropSlot = -1; },
    });
  }

  function click(id: string): void {
    if (consumeClickSuppression()) return;
    actions[id].run();
  }

  // vertical strip: slot by icon midpoint on the y axis (shared geometry, no scroll)
  function overAt(_x: number, y: number): void {
    if (!groupEl) return;
    const rects: DOMRect[] = Array.from(groupEl.querySelectorAll<HTMLElement>('.activity-icon'))
      .map((el) => el.getBoundingClientRect());
    const slot: number = slotFromPointer(rects, y, 'y');
    if (rects.length > 0) {
      dropPos = slotIndicatorPos(rects, slot, 'y', groupEl.getBoundingClientRect().top);
    }
    dropSlot = slot;
  }

  function dropAt(_x: number, _y: number): void {
    const slot: number = dropSlot < 0 ? order.length : dropSlot;
    dropSlot = -1;
    const draggedIds: string[] = $dragDropIndicator.draggedData.map((d) => d.itemId);
    if (draggedIds.length > 0) {
      $settings.activityBar = moveToRail(rails, draggedIds, side, slot);
      onReorderPersist();
    }
    dragDropIndicator.update((state) => ({
      ...state, visible: false, draggedData: [], closestNodeId: '', position: 0, dropDirection: null,
    }));
  }
</script>

<div class="tools-group" data-drag-zone={NODE_ID} bind:this={groupEl}>
  {#each order as id (id)}
    {@const action = actions[id]}
    {@const Icon = action.icon}
    <button
      class="icon-btn activity-icon"
      class:dragging={$dragDropIndicator.draggedData.some((d) => d.nodeId.startsWith('activitybar-') && d.itemId === id)}
      title={action.title}
      onclick={() => click(id)}
      onpointerdown={(e) => press(e, id)}
    >
      <Icon />
    </button>
  {/each}
  {#if dropSlot >= 0}
    <div class="activity-drop-indicator" style="top: {dropPos}px;"></div>
  {/if}
</div>

<style>
  .tools-group {
    display: flex;
    flex-direction: column;
    align-items: center;
    /* anchors the reorder drop-indicator */
    position: relative;
  }

  /* size only — the .icon-btn skin is app-level (app.css; this rail was the
     recipe .icon-btn codified) */
  .activity-icon {
    width: var(--chrome-rail-icon);
    height: var(--chrome-rail-icon);
    margin: var(--chrome-rail-icon-margin) 0;
    /* glyph shared with the sidebar icon rows (ViewToolBarSideBar) so all rails match */
    font-size: var(--chrome-icon-glyph);
    line-height: 0;
  }

  .activity-icon :global(svg) {
    width: var(--chrome-icon-glyph);
    height: var(--chrome-icon-glyph);
  }

  .activity-icon.dragging {
    opacity: 0.4;
  }

  .activity-drop-indicator {
    position: absolute;
    left: 4px;
    right: 4px;
    height: 2px;
    background-color: var(--wb-hover-color);
    border-radius: 1px;
    transform: translateY(-50%);
    pointer-events: none;
    z-index: var(--z-sticky);
  }
</style>
