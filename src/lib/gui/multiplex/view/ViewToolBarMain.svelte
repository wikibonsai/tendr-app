<script lang='ts'>
  import { tick } from 'svelte';
  import type { Writable } from 'svelte/store';
  import { getMultiplex, getDocuments, getPlatform, getToolAdapter, getConfirm, getSettings, getFileOps, getToasts, getDragDropIndicator, getOpenViewMenu } from '$lib/gui/context';
  import type { DragDropIndicator } from '$lib/gui/state';

  const platform = getPlatform();
  const multiplex = getMultiplex();
  const documents = getDocuments();
  const toolAdapter = getToolAdapter();
  const confirm = getConfirm();
  const settings = getSettings();
  const fileOps = getFileOps();
  const toasts = getToasts();
  const dragDropIndicator: Writable<DragDropIndicator> = getDragDropIndicator();
  const openViewMenu: Writable<string | null> = getOpenViewMenu();
  import { closeGuardDocs, confirmCloseTabs } from '$lib/gui/close-tab';
  import AddIcon from '$lib/gui/components/icons/AddIcon.svelte';
  import ViewMenu from './ViewMenu.svelte';
  import ViewTabMain from './ViewTabMain.svelte';

  interface Props {
    node: MultiplexNode;
    tabsContainer: HTMLDivElement | undefined;
    // when a sidebar is collapsed, the persistent corner toggle overlays this
    // corner-most main view's toolbar edge — reserve space so the tabs slide
    // over to make room (no standalone rail).
    leftToggle?: boolean;
    rightToggle?: boolean;
  }

  let { node, tabsContainer = $bindable(), leftToggle = false, rightToggle = false }: Props = $props();

  let activeItemId = $derived.by(() => {
    const _root = $multiplex;
    const freshNode = multiplex.findNode(node.id);
    return freshNode?.activeItemId ?? null;
  });

  let itemIds = $derived.by(() => {
    const _root = $multiplex;
    const freshNode = multiplex.findNode(node.id);
    return freshNode?.itemIds ?? [];
  });

  // the active tab stays in view: a smooth scroll when it changes, an instant one when the
  // strip or the bar changes size under it (the + docking narrows the bar by about a close
  // button's width; a pane resize), so its close button is never cut off at the bar's edge
  function showActiveTab(behavior: ScrollBehavior): void {
    const activeTab = tabsContainer?.querySelector('.tab.active') as HTMLElement | null;
    activeTab?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior });
  }

  $effect(() => {
    const _id = activeItemId;
    if (_id && tabsContainer) {
      // smooth is safe again: pointer-drag (see pointer-drag.ts) has no
      // native initiation for a scroll animation to cancel
      tick().then(() => showActiveTab('smooth'));
    }
  });

  let tabsEl: HTMLDivElement | undefined = $state();
  let stickAddTabBtn: boolean = $state(false);
  let isMenuOpen = $derived($openViewMenu === node.id);

  // the + button must stay reachable no matter where the strip is scrolled.
  // when the tabs overflow we hide the inline + (which lives at the end of the
  // scrolling strip and would scroll out of view) and dock a fixed + in
  // .view-controls instead. recompute reactively: on tab add/remove (itemIds)
  // AND on any resize of the strip — not just on tab click.
  $effect(() => {
    const _ids = itemIds; // re-run when the tab set changes
    const container = tabsContainer;
    const strip = tabsEl;
    if (!container || !strip) { return; }
    // measure the tabs STRIP alone (not the container's children, which include
    // the inline + itself) so hiding/showing the inline + can't flip the
    // decision and flicker at the boundary.
    const measure = (): void => { stickAddTabBtn = strip.offsetWidth > container.clientWidth; };
    tick().then(measure);
    // a resize re-measures and keeps the active tab in view (showActiveTab)
    const ro = new ResizeObserver((): void => { measure(); showActiveTab('auto'); });
    ro.observe(container);
    ro.observe(strip);
    return () => ro.disconnect();
  });

  // Sublime-style tab strip (2026-09-08): tabs keep a readable min-width; when
  // they overflow the bar the STRIP SCROLLS horizontally (no squeeze). The
  // active tab is kept in view by the effect above. The wheel scrolls the strip
  // — most mice only report deltaY, so fold it onto scrollLeft.
  function onTabWheel(e: WheelEvent): void {
    if (!tabsContainer) { return; }
    if (tabsContainer.scrollWidth <= tabsContainer.clientWidth) { return; } // nothing to scroll
    const delta: number = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    if (delta === 0) { return; }
    tabsContainer.scrollLeft += delta;
    e.preventDefault(); // don't scroll the pane below
  }

  // wheel must be NON-passive (we preventDefault) — svelte's onwheel attribute
  // is passive, so attach by hand
  $effect(() => {
    const el = tabsContainer;
    if (!el) { return; }
    el.addEventListener('wheel', onTabWheel, { passive: false });
    return () => {
      el.removeEventListener('wheel', onTabWheel);
    };
  });

  // tabs

  // the store's items Map is not tracked: read the layout store first so a tab
  // re-reads its type when a reload keeps its id and changes its type
  function getItemType(itemId: string): string {
    void $multiplex;
    return multiplex.getItemType(itemId);
  }

  function getTabTitle(itemId: string): string {
    const itemType: string = getItemType(itemId);
    // file-backed tabs are titled by their document, not their tool
    if (itemType === 'Editor') {
      return $documents[itemId]?.filename || 'Untitled';
    }
    if (itemType === 'Media') {
      return $documents[itemId]?.filename || 'Media';
    }
    return toolAdapter.get(itemType)?.title ?? itemType;
  }

  // icon shown before a tool tab's title (file/media tabs stay text-only —
  // their title is a filename). same Tool.icon svg the sidebar strips render.
  function getTabIconSvg(itemId: string): string | undefined {
    const itemType: string = getItemType(itemId);
    if (itemType === 'Editor' || itemType === 'Media') {
      return undefined;
    }
    return toolAdapter.get(itemType)?.icon || undefined;
  }

  function addTab(): void {
    const itemId: string = documents.newDocument();
    multiplex.addItem(node.id, itemId);
    updateActiveTab(itemId);
  }

  async function rmTab(event: Event, itemId: string): Promise<void> {
    event.stopPropagation();
    // the close guards (gone file, unsaved edits) — shared with the ⌘W close path (close-tab.ts)
    // a copy that cannot land is told to the user, and the tab stays
    const close: boolean = await confirmCloseTabs([itemId], closeGuardDocs(documents), confirm, platform, { root: $settings.path, create: fileOps.create })
      .catch((error: unknown): boolean => { toasts.fail('Could not save the copy', error); return false; });
    if (!close) return;
    multiplex.rmItem(node.id, itemId);
  }

  // todo: add focus tab and clicked tab
  function handleTabClick(event: MouseEvent, itemId: string, nodeId: string) {
    if (!event.metaKey && !event.ctrlKey && !event.shiftKey) {
      // seed the drag payload with the CLICKED tab (its itemId/nodeId params) — NOT the
      // globally-active $focusItemId/$activeNodeId, which point at whatever pane was last
      // active elsewhere. Using the globals meant dragging a tab in a non-active pane
      // actually moved the OTHER pane's active tab (the i.knowledge→i.bonsai/"right view" bug).
      // todo: move to store function addToDraggedData()
      $dragDropIndicator.draggedData = [{
        itemId: itemId,
        nodeId: nodeId,
      }]
    }
    if (event.metaKey || event.ctrlKey) {
      // cmd/ctrl + click: toggle tab selection
      const isSelected = $dragDropIndicator.draggedData.some(tab => tab.itemId === itemId && tab.nodeId === nodeId);
      if (isSelected) {
        dragDropIndicator.update(state => ({
          ...state,
          draggedData: state.draggedData.filter(tab => tab.itemId !== itemId || tab.nodeId !== nodeId),
        }));
      } else {
        // todo: move to store function addToDraggedData()
        dragDropIndicator.update(state => ({
          ...state,
          draggedData: [...state.draggedData, { itemId, nodeId }],
        }));
      }
    // shift + click...
    } else if (event.shiftKey) {
      // ...
      const clickedTabData = { itemId, nodeId: nodeId };
      const firstSelectedTab = $dragDropIndicator.draggedData[0];
      if (firstSelectedTab && firstSelectedTab.nodeId !== nodeId) {
        // Clicked tab is in a different editor than the first selected tab
        // Add just the clicked tab to the draggedData
        dragDropIndicator.update(state => ({
          ...state,
          draggedData: [...state.draggedData, clickedTabData],
        }));
      } else {
        // ...select all tabs between the focus tab and the clicked tab across the same editor
        const lastSelectedTab = $dragDropIndicator.draggedData.length > 0 ? $dragDropIndicator.draggedData[$dragDropIndicator.draggedData.length - 1] : null;
        if (lastSelectedTab) {
          const allTabs = itemIds ? itemIds.flatMap(itemId => ({ itemId, nodeId: node.id })) : [];
          const lastSelectedTabIndex = allTabs.findIndex(tab => tab.itemId === lastSelectedTab.itemId && tab.nodeId === lastSelectedTab.nodeId);
          const clickedTabIndex = allTabs.findIndex(tab => tab.itemId === clickedTabData.itemId && tab.nodeId === clickedTabData.nodeId);
          const startIndex = Math.min(lastSelectedTabIndex, clickedTabIndex);
          const endIndex = Math.max(lastSelectedTabIndex, clickedTabIndex);
          // todo: move to store function addToDraggedData()
          dragDropIndicator.update(state => ({
            ...state,
            draggedData: allTabs.slice(startIndex, endIndex + 1),
          }));
        } else {
          // If no tab was previously selected, just select the clicked tab
          // todo: move to store function addToDraggedData()
          dragDropIndicator.update(state => ({
            ...state,
            draggedData: [clickedTabData],
          }));
        }
      }
    } else {
      // Single click: deselect all other tabs and select the clicked tab
      // todo: move to store function addToDraggedData()
      dragDropIndicator.update(state => ({
        ...state,
        draggedData: [{ nodeId, itemId }],
      }));
      updateActiveTab(itemId);
    }
  }

  function updateActiveTab(itemId: string): void {
    multiplex.setActiveItem(node.id, itemId);
  }

  // drag



  // menu

  function handleOpenMenu(): void {
    $openViewMenu = node.id;
  }

  function handleCloseMenu(): void {
    $openViewMenu = null;
  }
</script>

<div class="view-toolbar" class:pad-left={leftToggle} class:pad-right={rightToggle}>
  <div class="tabs-container hide-scrollbar"
      bind:this={tabsContainer}
      role="listbox"
      tabindex="0"
      aria-label="File tabs">
    <div class="tabs" bind:this={tabsEl}>
      {#if itemIds}
        {#each itemIds as itemId (itemId)}
          <ViewTabMain itemId={itemId}
                       nodeId={node.id}
                       title={getTabTitle(itemId)}
                       iconSvg={getTabIconSvg(itemId)}
                       isActive={activeItemId === itemId}
                       onTabClick={(event) => handleTabClick(event, itemId, node.id)}
                       onRemoveClick={(event) => rmTab(event, itemId)} />
        {/each}
      {/if}
      {#if !$dragDropIndicator.dropDirection && ($dragDropIndicator.visible && ($dragDropIndicator.closestNodeId === node.id))}
        <div class="drop-indicator-insert-tab" style="left: {$dragDropIndicator.position}px;"></div>
      {/if}
    </div>
    {#if !stickAddTabBtn}
      <button class="add-tab-btn img-btn" onclick={addTab}>
        <AddIcon />
      </button>
    {/if}
  </div>
  <div class="view-controls">
    {#if stickAddTabBtn}
      <button class="add-tab-btn-fixed img-btn" onclick={addTab}>
        <AddIcon />
      </button>
    {/if}
    <ViewMenu node={node}
            isViewMenuOpen={isMenuOpen}
            openMenu={handleOpenMenu}
            closeMenu={handleCloseMenu} />
  </div>
</div>

<style>
  /* view toolbar */

  .view-controls {
    position: relative;
    background-color: transparent;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    padding: 0.5rem;
  }

  .view-toolbar {
    background-color: var(--wb-background-color);
    width: 100%;
    display: flex;
    align-items: center;
  }

  /* reserve space for the persistent corner toggle overlaying this edge when the
     adjacent sidebar is collapsed — the tabs slide over to make room */
  .view-toolbar.pad-left {
    padding-left: var(--chrome-toggle-reserve);
  }

  .view-toolbar.pad-right {
    padding-right: var(--chrome-toggle-reserve);
  }

  /* tabs */

  .tabs {
    background-color: transparent;
    display: flex;
    /* the strip is its own content width (sum of readable tabs) and does NOT
       shrink — overflow spills to the scrolling .tabs-container */
    flex: 0 0 auto;
  }

  .tabs-container {
    position: relative;
    background-color: transparent;
    display: flex;
    flex-grow: 1;
    white-space: nowrap;
    margin-top: 0.25rem;
    margin-bottom: 0;
    /* sublime-style: tabs keep a readable width; the STRIP scrolls horizontally
       when they overflow (wheel → scrollLeft; active tab kept in view) */
    overflow-x: auto;
    overflow-y: hidden;
    /* tabs are UI, not prose — never text-select them (esp. when shift/cmd-clicking
       to group-select, which otherwise smears a text highlight across the labels). */
    user-select: none;
    -webkit-user-select: none;
  }


  /* islands: tabs are pills centered in the bar, not seated on the pane below */
  :global(html[data-look='islands']) .tabs-container {
    margin-top: 0;
  }

  /* buttons */

  .add-tab-btn {
    cursor: pointer;
    padding-left: 0.5rem;
  }

  .add-tab-btn-fixed {
    cursor: pointer;
    padding-right: 0.5rem;
  }

  /* drop indicator: tab insertion */

  .drop-indicator-insert-tab {
    background-color: var(--wb-hover-color);
    position: absolute;
    bottom: 0;
    width: 2px;
    height: 100%;
    transform: translateX(-50%);
    pointer-events: none;
  }
</style>
