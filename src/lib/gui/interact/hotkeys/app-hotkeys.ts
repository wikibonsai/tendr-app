/**
 * global keybinding registration, extracted from routes/+page.svelte.
 *
 * The component owns the live stores, DOM, and modal state; it hands this function
 * a bag of services + callbacks and registerAppHotkeys does the id→action wiring for
 * every `global.*` binding. The self-contained multiplex logic (close-tab branching,
 * circular tab nav) lives here and is unit-tested; anything DOM- or component-state-
 * coupled (view focus, split, sidebar, zoom, the modal toggles, route nav) is an
 * opaque injected callback so this module stays free of Svelte/DOM
 */
import { isClosableTab } from '$lib/gui/multiplex/view-nav';
import type { Tool } from '$lib/gui/tools/tool-contract';
import type { Hotkey } from './types';
import { viewHotkeys } from './store';

export interface AppHotkeyRegistry {
  register(id: string, handler: () => void | Promise<void>): void;
}

export interface AppHotkeyNavigate {
  openViewInMain(view: string): void;
  createAndOpen(name: string, opts: { focusEditor: boolean }): void;
  navigateStack(dir: 'back' | 'forward'): void;
}

export interface AppHotkeyDocuments {
  /** the explicit save of a tab: a live doc through the store, a tab flagged deleted as a copy (close-tab.ts saveTab) */
  save(itemId: string): Promise<void>;
}

export interface AppHotkeyMultiplex {
  findNode(id: string): MultiplexNode | null;
  getItemType(itemId: string): string;
  rmItem(nodeId: string, itemId: string): void;
  rmNode(nodeId: string): void;
  reopenLastClosed(): void;
  setActiveItem(nodeId: string, itemId: string): void;
}

export interface AppHotkeyDeps {
  hotkeys: AppHotkeyRegistry;
  navigate: AppHotkeyNavigate;
  documents: AppHotkeyDocuments;
  multiplex: AppHotkeyMultiplex;
  /** registered tools; each one marked `viewHotkey` gets a view-activation binding */
  tools: readonly Tool[];
  /** current active pane node id */
  getActiveNodeId(): string;
  /** current focused content item id (for save) */
  getFocusItemId(): string;
  /** the deleted-file "save a copy?" guard for the active tab — true = proceed */
  confirmCloseTab(itemId: string): Promise<boolean>;
  /** nudge the Search view's focus signal (it owns its own input) */
  bumpSearchFocus(): void;
  /** route to zen / multiplex workspaces */
  toZen(): void;
  toMultiplex(): void;
  /** toggle the wizard / settings modals (component $state) */
  toggleWizard(): void;
  toggleSettings(): void;
  /** focus the geometrically-nearest pane in a direction (DOM-coupled, component-owned) */
  focusView(dir: 'up' | 'down' | 'left' | 'right'): void;
  /** split the active pane (component-owned; no-ops when no active pane) */
  splitActive(dir: 'horizontal' | 'vertical'): void;
  /** toggle a sidebar (component-owned) */
  toggleSidebar(side: 'left' | 'right'): void;
  zoomIn(): void;
  zoomOut(): void;
  zoomReset(): void;
}

export function registerAppHotkeys(deps: AppHotkeyDeps): void {
  const { hotkeys, navigate, documents, multiplex } = deps;

  // modals
  hotkeys.register('global.wizard', () => { deps.toggleWizard(); });
  hotkeys.register('global.searchAll', () => {
    navigate.openViewInMain('Search');
    // focus via signal, not DOM query — the Search view owns its input
    // (the old `.search-input` selector broke when ClearableInput landed)
    deps.bumpSearchFocus();
  });
  hotkeys.register('global.settings', () => { deps.toggleSettings(); });

  // I2: ⌘N creates a real doctype-scaffolded note (empty name → emptyNameDefault via
  // createDoc) and opens it in the focused editor. Distinct from the tab-bar "+" (an in-memory
  // scratch buffer) — this writes a file, routed through the one create path. I3: the open
  // DESTINATION (active vs new tab) follows the wikilink setting — no forced newTab.
  hotkeys.register('global.newNote', () => { navigate.createAndOpen('', { focusEditor: true }); });
  hotkeys.register('global.save', () => documents.save(deps.getFocusItemId()));
  hotkeys.register('global.navBack', () => { navigate.navigateStack('back'); });
  hotkeys.register('global.navForward', () => { navigate.navigateStack('forward'); });

  // workspace modes — zen (single fullscreen editor) vs multiplex (default panes)
  hotkeys.register('global.zenMode', () => { deps.toZen(); });
  hotkeys.register('global.multiplexMode', () => { deps.toMultiplex(); });

  // close tab (or view if no tabs)
  hotkeys.register('global.closeTab', async () => {
    const node = multiplex.findNode(deps.getActiveNodeId());
    if (!node) return;
    if (node.activeItemId && node.itemIds && node.itemIds.length > 0) {
      // I1: ⌘W closes a content tab (document/file), not a tool pane
      if (!isClosableTab(multiplex.getItemType(node.activeItemId))) return;
      // same deleted-file "save a copy?" guard as the tab ✕ (close-tab.ts) — ⌘W used to
      // skip it and drop a deleted tab silently
      if (!(await deps.confirmCloseTab(node.activeItemId))) return;
      multiplex.rmItem(node.id, node.activeItemId);
    } else {
      multiplex.rmNode(node.id);
    }
  });

  // reopen last closed tab
  hotkeys.register('global.reopenTab', () => { multiplex.reopenLastClosed(); });

  // tab navigation (wraps circularly)
  hotkeys.register('global.tabLeft', () => {
    const node = multiplex.findNode(deps.getActiveNodeId());
    if (!node?.itemIds?.length || !node.activeItemId) return;
    const idx = node.itemIds.indexOf(node.activeItemId);
    const prev = (idx - 1 + node.itemIds.length) % node.itemIds.length;
    multiplex.setActiveItem(node.id, node.itemIds[prev]);
  });
  hotkeys.register('global.tabRight', () => {
    const node = multiplex.findNode(deps.getActiveNodeId());
    if (!node?.itemIds?.length || !node.activeItemId) return;
    const idx = node.itemIds.indexOf(node.activeItemId);
    const next = (idx + 1) % node.itemIds.length;
    multiplex.setActiveItem(node.id, node.itemIds[next]);
  });

  // view (pane) navigation — focus the geometrically-nearest pane in a direction
  hotkeys.register('global.focusViewLeft', () => deps.focusView('left'));
  hotkeys.register('global.focusViewRight', () => deps.focusView('right'));
  hotkeys.register('global.focusViewUp', () => deps.focusView('up'));
  hotkeys.register('global.focusViewDown', () => deps.focusView('down'));

  // view splitting
  hotkeys.register('global.splitH', () => { deps.splitActive('horizontal'); });
  hotkeys.register('global.splitV', () => { deps.splitActive('vertical'); });

  // sidebars
  hotkeys.register('global.toggleLeftSidebar', () => { deps.toggleSidebar('left'); });
  hotkeys.register('global.toggleRightSidebar', () => { deps.toggleSidebar('right'); });

  // view zoom
  hotkeys.register('global.zoomIn', () => { deps.zoomIn(); });
  hotkeys.register('global.zoomOut', () => { deps.zoomOut(); });
  hotkeys.register('global.zoomReset', () => { deps.zoomReset(); });

  // view activation
  const viewBindings: Hotkey[] = viewHotkeys(deps.tools);
  for (const binding of viewBindings) {
    const view: string = binding.tool as string;
    hotkeys.register(binding.id, () => { navigate.openViewInMain(view); });
  }
}
