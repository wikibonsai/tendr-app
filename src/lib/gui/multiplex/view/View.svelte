<script lang='ts'>
  import type { Readable, Writable } from 'svelte/store';
  import { getMultiplex, getSidebars, getToolAdapter, getActiveNodeId, getActiveNodeIdWithEditor, getDragDropIndicator } from '$lib/gui/context';
  import type { DragDropIndicator, SidebarCollapsed } from '$lib/gui/state';

  const multiplex = getMultiplex();
  const sidebarCollapsed: Readable<SidebarCollapsed> = getSidebars().collapsed;
  const activeNodeId: Writable<string> = getActiveNodeId();
  const activeNodeIdWithEditor: Writable<string> = getActiveNodeIdWithEditor();
  const toolAdapter = getToolAdapter();
  const dragDropIndicator: Writable<DragDropIndicator> = getDragDropIndicator();
  const toolsRevision = toolAdapter.revision;   // bumps on tool enable/disable
  import ViewBlankMenu from './ViewBlankMenu.svelte';
  import ViewToolBarMain from './ViewToolBarMain.svelte';
  import { registerDragZone, edgeAutoScroll, stopAllEdgeScroll } from '$lib/gui/interact/dnd/pointer-drag';
  import ViewToolBarSidebar from './ViewToolBarSideBar.svelte';
  import FocusRunner from '$lib/gui/components/element/FocusRunner.svelte';
  import ToolHost from '$lib/gui/tools/ToolHost.svelte';
  import type { Tool } from '$lib/gui/tools/tool-contract';
  import { log } from '$lib/system/logger';
  import { timeSwitch } from '$lib/gui/multiplex/switch-probe';


  interface Props {
    node: MultiplexNode;
  }

  let { node }: Props = $props();
  let viewContainer: HTMLDivElement | undefined = $state();
  let tabsContainer: HTMLDivElement | undefined = $state();

  // Re-derive on every store change
  let activeItemId = $derived.by(() => {
    const _root: MultiplexNode | null = $multiplex;
    const freshNode = multiplex.findNode(node.id);
    return freshNode?.activeItemId ?? null;
  });

  // the tool this pane hosts: the active item's type, unless it is disabled.
  // Re-derives when the item is retyped in place (Media ⇄ Editor via
  // navstack/replace bumps $multiplex without changing the id) or a tool is
  // enabled/disabled.
  let tool: Tool | null = $derived.by((): Tool | null => {
    const _tree = $multiplex;
    void $toolsRevision;
    if (!activeItemId) return null;
    const itemType: string = multiplex.getItemType(activeItemId);
    const found: Tool | undefined = toolAdapter.get(itemType);
    if (!found) {
      log.scope('view').warn(`unknown view component '${itemType}'`);
      return null;
    }
    return found.enabled === false ? null : found;
  });

  // focus-runner on pane focus: play once when this pane becomes the active pane —
  // EVERY pane (editor or not, sidebar or main, click or keyboard), so activation
  // feedback is uniform. The editor still plays its own runner on open/refocus
  // (within-pane events); FocusRunner dedupes per-pane so the two never double.
  let runnerToken: number = $state(0);
  let wasActive: boolean = false;
  $effect(() => {
    const isActive: boolean = $activeNodeId === node.id;
    if (isActive && !wasActive) runnerToken += 1;
    wasActive = isActive;
  });

  // view

  function isInMain(): boolean {
    return multiplex.isDescendentOfFixed(node.id) === 'main';
  }

  // The top sidebar view anchors the collapse toggle in its top bar. This is the
  // first view found by depth-first traversal of the sidebar's tree, plus which
  // side that sidebar is (left/right) so the toggle knows what to collapse.
  function topSidebarSide(): 'left' | 'right' | null {
    if (isInMain()) return null;
    const root: MultiplexNode = multiplex.getRootNode();
    const findFirstView = (n: MultiplexNode | undefined): MultiplexNode | null => {
      if (!n) return null;
      if (n.type === 'view') return n;
      for (const child of n.children ?? []) {
        const found = findFirstView(child);
        if (found) return found;
      }
      return null;
    };
    if (findFirstView(root.children?.[0])?.id === node.id) return 'left';
    if (findFirstView(root.children?.[2])?.id === node.id) return 'right';
    return null;
  }

  // Corner-most main views host a collapsed sidebar's expand toggle: the first
  // (top-left) main view for the left sidebar, the last (bottom-right) for the
  // right. When that side is collapsed the toggle slots into the toolbar and
  // the tabs slide over to make room — no standalone rail.
  function mainViewCorner(edge: 'first' | 'last'): boolean {
    if (!isInMain()) return false;
    const mainNode: MultiplexNode | undefined = multiplex.getRootNode().children?.[1];
    if (!mainNode) return false;
    const walk = (n: MultiplexNode | undefined): MultiplexNode | null => {
      if (!n) return null;
      if (n.type === 'view') return n;
      const kids = n.children ?? [];
      const ordered = edge === 'first' ? kids : [...kids].reverse();
      for (const child of ordered) {
        const found = walk(child);
        if (found) return found;
      }
      return null;
    };
    return walk(mainNode)?.id === node.id;
  }

  function syncActive() {
    if ($activeNodeId !== node.id) timeSwitch('view switch');
    $activeNodeId = node.id;
    // Only update stores — don't call setActiveItem which triggers deep clone + re-render
    let isEditor: boolean = false;
    if (activeItemId) {
      isEditor = multiplex.getItemType(activeItemId) === 'Editor';
    }
    if (!activeItemId || (activeItemId && isEditor)) {
      activeNodeIdWithEditor.set(node.id);
    }
  }

  // drag — the pane is a drop ZONE for the pointer machine (see
  // pointer-drag.ts for why html5 dnd is out): coordinate-based over/drop
  // cores, indicator math and move/split execution unchanged. The sidebar
  // icon strip registers its own NESTED zone, which wins routing inside its
  // bounds. No html5 wrappers remain: internal dnd is fully pointer-driven.
  $effect(() => registerDragZone('pane:' + node.id, { over: tabOverAt, drop: dropTabAt }));

  function tabOverAt(dropX: number, dropY: number): void {
    // the effect registers this zone after mount, so the container is bound
    const viewRect: DOMRect = viewContainer!.getBoundingClientRect();

    // empty view — always a fill (dropTab moves the tab in regardless of position),
    // so show the fill indicator, not an edge-split overlay.
    const freshNode: MultiplexNode | null = multiplex.findNode(node.id);
    if (!freshNode?.itemIds?.length) {
      dragDropIndicator.update(state => ({
        ...state,
        visible: true,
        closestNodeId: node.id,
        position: 0,
        dropDirection: 'fill',
      }));
      return;
    }

    // sidebar views (no tab bar) — only show split overlay
    if (!tabsContainer) {
      const dropDirection: 'top' | 'bottom' | 'left' | 'right' | null = calculateDropDirectionSimple(viewRect, dropX, dropY);
      dragDropIndicator.update(state => ({
        ...state,
        visible: dropDirection !== null,
        closestNodeId: node.id,
        position: 0,
        dropDirection,
      }));
      return;
    }

    // main views — tab insertion + split overlay (+ drag-to-edge auto-scroll
    // of an overflowing strip, both event sources)
    edgeAutoScroll(tabsContainer, dropX);
    const tabsRect: DOMRect = tabsContainer.getBoundingClientRect();
    const tabElements: NodeListOf<HTMLElement> = tabsContainer.querySelectorAll<HTMLElement>('.tab');
    const closestTabIdx: number = findClosestTabIndex(tabsContainer, dropX);
    const dropDirection: 'top' | 'bottom' | 'left' | 'right' | null = calculateDropDirection(viewRect, tabsRect, dropX, dropY);
    dragDropIndicator.update(state => {
      return {
        ...state,
        visible: dropY >= tabsRect.top && dropY <= tabsRect.bottom ? closestTabIdx !== -1 : dropDirection !== null,
        closestNodeId: node.id,
        position: closestTabIdx !== -1 ? (
          closestTabIdx === tabElements.length ?
            tabElements[tabElements.length - 1].offsetLeft + tabElements[tabElements.length - 1].offsetWidth :
            tabElements[closestTabIdx].offsetLeft
        ) : 0,
        dropDirection: dropY < tabsRect.top || dropY > tabsRect.bottom ? dropDirection : null,
      };
    });
  }

  function dropTabAt(dropX: number, dropY: number): void {
    stopAllEdgeScroll();
    const draggedItemids: string[] = $dragDropIndicator.draggedData.map(({ itemId }) => itemId);
    const sourceNodeIds: string[] = Array.from(new Set($dragDropIndicator.draggedData.map(({ nodeId }) => nodeId)));

    const emptyNode: MultiplexNode | null = multiplex.findNode(node.id);
    if (!emptyNode?.itemIds?.length) {
      // empty view — ALWAYS fill (move the tab in). An empty pane has nothing to
      // split alongside; splitting it just leaves it empty beside a new pane, which
      // reads as "the tab wouldn't drop in" for any drop outside the tiny center zone.
      multiplex.moveItemsInsertIntoNode(sourceNodeIds, node.id, draggedItemids, 0);
    } else if (tabsContainer) {
      // main view — tab insertion or split
      const tabsRect = tabsContainer.getBoundingClientRect();
      let closestTabIdx: number = findClosestTabIndex(tabsContainer, dropX);
      if (sourceNodeIds.length === 1 && sourceNodeIds[0] === node.id) {
        const freshNode = multiplex.findNode(node.id);
        const nodeItemIds = freshNode?.itemIds ?? [];
        closestTabIdx -= draggedItemids.reduce((count, draggeditemId) => {
          const draggedTabIdx = nodeItemIds.findIndex(itemId => itemId === draggeditemId);
          return draggedTabIdx !== -1 && draggedTabIdx < closestTabIdx ? count + 1 : count;
        }, 0);
      }
      const dir = $dragDropIndicator.dropDirection;
      if ((closestTabIdx !== -1) && (dropY >= tabsRect.top) && (dropY <= tabsRect.bottom)) {
        multiplex.moveItemsInsertIntoNode(sourceNodeIds, node.id, draggedItemids, closestTabIdx);
      } else if (dir && dir !== 'fill') {
        multiplex.moveItemsSplitNode(node.id, sourceNodeIds, draggedItemids, dir);
      }
    } else {
      // sidebar view — split only
      const dir = $dragDropIndicator.dropDirection;
      if (dir && dir !== 'fill') {
        multiplex.moveItemsSplitNode(node.id, sourceNodeIds, draggedItemids, dir);
      }
    }

    syncActive();
    dragDropIndicator.update(state => ({
      ...state,
      visible: false,
      draggedData: [],
      closestNodeId: '',
      position: 0,
      dropDirection: null,
    }));
  }

  // tab utils

  function calculateDropDirectionSimple(viewRect: DOMRect, dropX: number, dropY: number): 'top' | 'bottom' | 'left' | 'right' | null {
    const threshold: number = 0.4;
    const left: number = viewRect.left + viewRect.width * threshold;
    const right: number = viewRect.right - viewRect.width * threshold;
    const top: number = viewRect.top + viewRect.height * threshold;
    const bottom: number = viewRect.bottom - viewRect.height * threshold;
    if (dropX < left) return 'left';
    if (dropX > right) return 'right';
    if (dropY < top) return 'top';
    if (dropY > bottom) return 'bottom';
    return null;
  }

  function calculateDropDirection(viewRect: DOMRect, tabsRect: DOMRect, dropX: number, dropY: number): 'top' | 'bottom' | 'left' | 'right' | null {
    const viewWidth: number = viewRect.width;
    const viewHeight: number = viewRect.height;
    const verticalThreshold: number = viewHeight * 0.25;
    const horizontalThreshold: number = viewWidth * 0.3;
    const leftRange: number = viewRect.left + horizontalThreshold;
    const rightRange: number = viewRect.right - horizontalThreshold;
    const topRange: number = tabsRect.bottom + verticalThreshold;
    const bottomRange: number = viewRect.bottom - verticalThreshold;
    if (dropX < leftRange) {
      return 'left';
    } else if (dropX > rightRange) {
      return 'right';
    } else if (dropY < topRange) {
      return 'top';
    } else if (dropY > bottomRange) {
      return 'bottom';
    } else {
      return null;
    }
  }

  function findClosestTabIndex(tabsContainer: HTMLElement, dropX: number): number {
    const tabs = tabsContainer.querySelectorAll('.tab');
    let closestTabIdx = -1;
    for (let i = 0; i < tabs.length; i++) {
      const tabRect = tabs[i].getBoundingClientRect();
      if (dropX < tabRect.left) {
        closestTabIdx = i;
        break;
      } else if (dropX >= tabRect.left && dropX < tabRect.right) {
        closestTabIdx = i;
        break;
      } else if (i === tabs.length - 1 && dropX >= tabRect.right) {
        closestTabIdx = tabs.length;
      }
    }
    return closestTabIdx;
  }
</script>

<!-- a click or focus inside the pane only marks it active; keyboard users reach it through onfocusin -->
<!-- svelte-ignore a11y_click_events_have_key_events -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="view-container"
     bind:this={viewContainer}
     data-node-id={node.id}
     data-drag-zone={'pane:' + node.id}
     tabindex="-1"
     onclick={syncActive}
     onfocusin={syncActive}>
    {#if isInMain()}
      <ViewToolBarMain
        bind:tabsContainer={tabsContainer}
        node={node}
        leftToggle={$sidebarCollapsed.left && mainViewCorner('first')}
        rightToggle={$sidebarCollapsed.right && mainViewCorner('last')}
      />
    {:else}
      <ViewToolBarSidebar
        bind:tabsContainer={tabsContainer}
        node={node}
        toggleSide={topSidebarSide()}
      />
    {/if}
  <div class="view-body">
    {#if !activeItemId}
      <ViewBlankMenu />
    {:else}
      {#if tool}
        <ToolHost {tool} itemId={activeItemId} />
      {/if}
    {/if}
  </div>
  {#if ($dragDropIndicator.closestNodeId === node.id) && $dragDropIndicator.dropDirection}
    <div class="drop-indicator-split-view {$dragDropIndicator.dropDirection}"></div>
  {/if}
  <FocusRunner token={runnerToken} />
</div>

<style>

  /* view */

  .view-container {
    flex: 1;
    height: 100%;
    width: 100%;
    position: relative;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }

  /* focus highlight is the focus-runner (see <FocusRunner/>), not a static border */

  .view-body {
    display: flex;
    height: 100%;
    overflow: hidden;
    flex: 1;
    min-height: 0;
  }

  /* drop indicator: view split */

  .drop-indicator-split-view {
    position: absolute;
    background-color: var(--wb-hover-color);
    opacity: 0.5;
    z-index: var(--z-view);
  }

  .drop-indicator-split-view.top {
    top: 0;
    left: 0;
    right: 0;
    height: 40%;
  }

  .drop-indicator-split-view.bottom {
    bottom: 0;
    left: 0;
    right: 0;
    height: 40%;
  }

  .drop-indicator-split-view.left {
    top: 0;
    left: 0;
    bottom: 0;
    width: 40%;
  }

  .drop-indicator-split-view.right {
    top: 0;
    right: 0;
    bottom: 0;
    width: 40%;
  }

  /* empty view — highlight the whole pane to signal "drop to fill" (not split) */
  .drop-indicator-split-view.fill {
    top: 0;
    left: 0;
    right: 0;
    bottom: 0;
  }
</style>
