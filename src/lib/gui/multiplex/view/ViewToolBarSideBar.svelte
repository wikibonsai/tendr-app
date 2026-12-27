<script lang='ts'>
  import type { Readable, Writable } from 'svelte/store';
  import { getMultiplex, getDocuments, getSidebars, getToolAdapter, getDragDropIndicator } from '$lib/gui/context';
  import type { DragDropIndicator, SidebarCollapsed } from '$lib/gui/state';
  import { registerDragZone, armPress, consumeClickSuppression, edgeAutoScroll, translateRenderedSlot, slotFromPointer, slotIndicatorPos } from '$lib/gui/interact/dnd/pointer-drag';

  const multiplex = getMultiplex();
  const documents = getDocuments();
  const toolAdapter = getToolAdapter();
  const dragDropIndicator: Writable<DragDropIndicator> = getDragDropIndicator();
  const sidebarCollapsed: Readable<SidebarCollapsed> = getSidebars().collapsed;

  interface Props {
    node: MultiplexNode;
    tabsContainer: HTMLDivElement | undefined;
    // set for the top sidebar view: the persistent corner toggle overlays this
    // toolbar's edge, so it reserves space on that side. null for nested views.
    toggleSide?: 'left' | 'right' | null;
  }

  let { node, tabsContainer = $bindable(), toggleSide = null }: Props = $props();

  let iconContainer: HTMLDivElement | undefined = $state();
  let dropIndicatorPos: number = $state(-1);
  let showDropIndicator: boolean = $state(false);

  let activeItemId = $derived.by(() => {
    const _root = $multiplex;
    const freshNode: MultiplexNode | null = multiplex.findNode(node.id);
    return freshNode?.activeItemId ?? null;
  });

  let allItemIds = $derived.by(() => {
    const _root = $multiplex;
    const freshNode: MultiplexNode | null = multiplex.findNode(node.id);
    return freshNode?.itemIds ?? [];
  });
  // filter out disabled tools — re-filter when a tool is enabled/disabled (tool.enabled
  // is a plain mutation, so depend on the adapter's revision signal to re-run)
  const toolsRevision = toolAdapter.revision;
  let itemIds = $derived.by(() => {
    void $toolsRevision;
    return allItemIds.filter((id: string) => {
      const itemType = multiplex.getItemType(id);
      const tool = toolAdapter.get(itemType);
      return !tool || tool.enabled !== false;
    });
  });

  // the store's items Map is not tracked: read the layout store first so a tab
  // re-reads its type when a reload keeps its id and changes its type
  function getItemType(itemId: string): string {
    void $multiplex;
    return multiplex.getItemType(itemId);
  }

  function getIconSvg(itemType: string): string {
    const tool = toolAdapter.get(itemType);
    return tool?.icon ?? '';
  }

  function getTooltip(itemType: string, itemId: string): string {
    if (itemType === 'Editor') {
      return $documents[itemId]?.filename || 'Untitled';
    }
    const tool = toolAdapter.get(itemType);
    return tool?.title ?? itemType;
  }

  function switchTab(itemId: string): void {
    multiplex.setActiveItem(node.id, itemId);
  }

  // this strip is a NESTED drag zone inside its pane: the machine routes to
  // the innermost [data-drag-zone] under the pointer, so the strip's handlers
  // win over the pane's without the old stopPropagation arms-race for the
  // shared store (the 0f86ce1 "random jump" bug class, structurally gone).
  $effect(() => registerDragZone('icons:' + node.id, {
    over: iconOverAt,
    drop: iconDropAt,
    leave: (): void => { showDropIndicator = false; },
  }));

  function iconPress(e: PointerEvent, itemId: string): void {
    armPress(e, {
      getPayload: () => [{ itemId, nodeId: node.id }],
      label: getTooltip(getItemType(itemId), itemId),
      indicator: dragDropIndicator,
    });
  }

  function iconClick(itemId: string): void {
    if (consumeClickSuppression()) return;
    switchTab(itemId);
  }

  // over — calculate drop position
  function iconOverAt(dropX: number, _dropY: number): void {
    if (!iconContainer) return;
    edgeAutoScroll(iconContainer, dropX);

    // horizontal strip: slot by icon midpoint on the x axis (shared geometry)
    const rects: DOMRect[] = Array.from(iconContainer.querySelectorAll<HTMLElement>('.icon-tab'))
      .map((el) => el.getBoundingClientRect());
    const closestIdx: number = slotFromPointer(rects, dropX, 'x');

    // NB: the indicator is absolutely positioned in the strip's CONTENT
    // coordinates, but rects are VIEWPORT-relative — the strip scrolls
    // horizontally (invisible scrollbar), so scrollLeft must be added back or
    // the indicator lands offset from the cursor.
    if (rects.length > 0) {
      const containerRect: DOMRect = iconContainer.getBoundingClientRect();
      dropIndicatorPos = slotIndicatorPos(rects, closestIdx, 'x', containerRect.left, iconContainer.scrollLeft);
      showDropIndicator = true;
    }

    // only push state when the target slot actually changed — per-pixel updates
    // churned the store (and any subscriber work) on every mousemove
    if ($dragDropIndicator.position !== closestIdx
        || $dragDropIndicator.closestNodeId !== node.id
        || !$dragDropIndicator.visible) {
      dragDropIndicator.update(state => ({
        ...state,
        visible: true,
        closestNodeId: node.id,
        position: closestIdx,
        dropDirection: null,
      }));
    }
  }

  // drop
  function iconDropAt(_dropX: number, _dropY: number): void {
    showDropIndicator = false;

    const draggedItemIds: string[] = $dragDropIndicator.draggedData.map(d => d.itemId);
    const sourceNodeIds: string[] = Array.from(new Set($dragDropIndicator.draggedData.map(d => d.nodeId)));

    // the over-index is a slot in the RENDERED (filtered) icon list, but the
    // move splices into the view's UNFILTERED itemIds — translate first (the
    // shared helper regression-guards this; see pointer-drag tests).
    const insertIdx: number = translateRenderedSlot($dragDropIndicator.position, itemIds, allItemIds);

    if (draggedItemIds.length > 0) {
      // adjust index for items being moved within same node (unfiltered terms)
      let adjustedIdx: number = insertIdx;
      if (sourceNodeIds.length === 1 && sourceNodeIds[0] === node.id) {
        adjustedIdx -= draggedItemIds.reduce((count: number, draggedItemId: string) => {
          const currentIdx: number = allItemIds.indexOf(draggedItemId);
          return currentIdx !== -1 && currentIdx < insertIdx ? count + 1 : count;
        }, 0);
      }
      multiplex.moveItemsInsertIntoNode(sourceNodeIds, node.id, draggedItemIds, adjustedIdx);
    }

    dragDropIndicator.update(state => ({
      ...state,
      visible: false,
      draggedData: [],
      closestNodeId: '',
      position: 0,
      dropDirection: null,
    }));
  }
</script>

<div
  class="sidebar-toolbar"
  class:pad-left={toggleSide === 'left'}
  class:pad-right={toggleSide === 'right'}
  class:collapsed={toggleSide !== null && $sidebarCollapsed[toggleSide]}
  bind:this={tabsContainer}
>
  <div
    class="icon-tabs"
    data-drag-zone={'icons:' + node.id}
    bind:this={iconContainer}
  >
    {#each itemIds as itemId (itemId)}
      {@const itemType = getItemType(itemId)}
      {@const isDragged = $dragDropIndicator.draggedData.some(d => d.itemId === itemId)}
      <button
        class="icon-btn icon-tab"
        class:active={activeItemId === itemId}
        class:dragging={isDragged}
        title={getTooltip(itemType, itemId)}
        onclick={() => iconClick(itemId)}
        onpointerdown={(e) => iconPress(e, itemId)}
      >
        <!-- trusted: getIconSvg returns app-built ICONS.* constants, never note-derived -->
        <!-- eslint-disable-next-line svelte/no-at-html-tags -->
        {@html getIconSvg(itemType)}
      </button>
    {/each}
    {#if showDropIndicator}
      <div class="drop-indicator-insert-icon" style={`left: ${dropIndicatorPos}px;`}></div>
    {/if}
  </div>
</div>

<style>
  .sidebar-toolbar {
    display: flex;
    /* center the icons so their vertical middle matches the main tab bar (and
       the centered corner toggle), whether the sidebar is open or collapsed */
    align-items: center;
    padding: 2px 4px;
    border-bottom: 1px solid var(--chrome-divider);
    flex-shrink: 0;
    /* match the main view tab-bar height so the top row is consistent across
       sidebars and main (and the collapse toggle stays aligned on collapse) */
    min-height: 35px;
    overflow: hidden;
  }

  /* reserve space for the persistent corner toggle that overlays this edge */
  .sidebar-toolbar.pad-left {
    padding-left: max(4px, var(--chrome-toggle-reserve));
  }

  .sidebar-toolbar.pad-right {
    padding-right: max(4px, var(--chrome-toggle-reserve));
  }

  .icon-tabs {
    display: flex;
    align-items: center;
    gap: var(--chrome-bar-icon-gap);
    position: relative;
    flex: 1 1 auto;
    min-width: 0;
    overflow-x: auto;
    overflow-y: hidden;
    scrollbar-width: none;
  }

  /* left sidebar: icons hug the right edge, away from the corner toggle */
  .sidebar-toolbar.pad-left .icon-tabs {
    justify-content: flex-end;
  }

  /* islands: the top sidebar view's icon strip (the view that owns its sidebar's
     corner toggle) moves up into the topbar, beside that toggle, and is put away
     into it when its sidebar collapses. fixed: the strip leaves the pane's flow, so
     the view's own toolbar row folds away. */
  :global(html[data-look='islands']) .sidebar-toolbar.pad-left,
  :global(html[data-look='islands']) .sidebar-toolbar.pad-right {
    min-height: 0;
    padding: 0;
    border-bottom: none;
  }

  :global(html[data-look='islands']) .sidebar-toolbar.pad-left .icon-tabs,
  :global(html[data-look='islands']) .sidebar-toolbar.pad-right .icon-tabs {
    position: fixed;
    top: var(--chrome-toggle-top);
    height: var(--chrome-bar-icon);
    max-width: 30vw;
    z-index: var(--z-corner);
    /* an explicit open clip, so the put-away clip below can interpolate from it */
    clip-path: inset(0);
    /* the sidebar pane's own width transition (svelte-splitpanes), so both move as one */
    transition: transform 0.2s ease-out, clip-path 0.2s ease-out;
  }

  /* past the corner toggle: its offset + its button + the icon gap */
  :global(html[data-look='islands']) .sidebar-toolbar.pad-left .icon-tabs {
    left: calc(var(--toolbar-side-width) + var(--chrome-toggle-offset) + var(--chrome-bar-icon) + var(--chrome-bar-icon-gap));
    justify-content: flex-start;
  }

  :global(html[data-look='islands']) .sidebar-toolbar.pad-right .icon-tabs {
    right: calc(var(--rail-right-width) + var(--chrome-toggle-offset) + var(--chrome-bar-icon) + var(--chrome-bar-icon-gap));
    justify-content: flex-end;
  }

  /* put away: the strip slides toward its toggle while a matching clip holds the
     visible edge at the toggle, so each icon disappears into the toggle as it
     reaches it (the clip moves with the box, so the two cancel at that edge) */
  :global(html[data-look='islands']) .sidebar-toolbar.pad-left.collapsed .icon-tabs {
    transform: translateX(-100%);
    clip-path: inset(0 0 0 100%);
    pointer-events: none;
  }

  :global(html[data-look='islands']) .sidebar-toolbar.pad-right.collapsed .icon-tabs {
    transform: translateX(100%);
    clip-path: inset(0 100% 0 0);
    pointer-events: none;
  }

  .icon-tabs::-webkit-scrollbar {
    display: none;
  }


  /* size only — the .icon-btn skin is app-level (app.css) */
  .icon-tab {
    width: var(--chrome-bar-icon);
    height: var(--chrome-bar-icon);
    /* explicit px (not em) so the glyph matches the main toolbar-side icons
       regardless of the surrounding font-size */
    font-size: var(--chrome-icon-glyph);
    line-height: 0;
    flex-shrink: 0;
  }

  /* normalize @html tool icons: block-display (no baseline gap → vertically
     centered, never clipped) at a uniform glyph size. overflow visible: the
     link-view icons shift their chain glyph past the viewBox edge (to make room
     for the corner badge), so default clipping shaves their stroke. */
  .icon-tab :global(svg) {
    display: block;
    width: var(--chrome-icon-glyph);
    height: var(--chrome-icon-glyph);
    overflow: visible;
  }

  .icon-tab.active {
    color: var(--wb-text-color);
    background-color: var(--wb-accent-color-light);
  }

  .icon-tab.dragging {
    opacity: 0.4;
  }

  .drop-indicator-insert-icon {
    position: absolute;
    top: 2px;
    bottom: 2px;
    width: 2px;
    background-color: var(--wb-hover-color);
    border-radius: 1px;
    pointer-events: none;
    z-index: var(--z-sticky);
  }
</style>
