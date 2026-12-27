<script lang='ts'>
  import { tick } from 'svelte';
  import { clickOutside } from '$lib/gui/interact/click-outside';
  import { clampToViewport } from '$lib/gui/interact/popover-position';
  import MenuVerticalIcon from '$lib/gui/components/icons/MenuVerticalIcon.svelte';
  import SplitHorizontalIcon from '$lib/gui/components/icons/SplitHorizontalIcon.svelte';
  import SplitVerticalIcon from '$lib/gui/components/icons/SplitVerticalIcon.svelte';
  import type { Writable } from 'svelte/store';
  import { getConfirm, getDocuments, getFileOps, getMultiplex, getPlatform, getSettings, getToasts, getActiveNodeId, getCustomViewActions } from '$lib/gui/context';
  import type { ViewActionStore } from '$lib/gui/state';
  import { closeGuardDocs, confirmCloseView } from '$lib/gui/close-tab';
  import { splitAndFocus } from '../split-action';

  const multiplex = getMultiplex();
  const documents = getDocuments();
  const confirm = getConfirm();
  const platform = getPlatform();
  const settings = getSettings();
  const fileOps = getFileOps();
  const toasts = getToasts();
  const activeNodeId: Writable<string> = getActiveNodeId();
  const customViewActions: ViewActionStore = getCustomViewActions();

  interface Props {
    node: MultiplexNode;
    openMenu: () => void;
    closeMenu: () => void;
    isViewMenuOpen?: boolean;
  }

  let {
    node,
    openMenu,
    closeMenu,
    isViewMenuOpen = false
  }: Props = $props();

  // the pane's active item, read fresh from the store since `node` can lag a tab switch
  let activeItemId: string | null = $derived.by((): string | null => {
    const _root: MultiplexNode | null = $multiplex;
    return multiplex.findNode(node.id)?.activeItemId ?? null;
  });
  let actions: ViewMenuAction[] = $derived(activeItemId ? ($customViewActions[activeItemId] ?? []) : []);

  let buttonElement: HTMLButtonElement | undefined = $state();
  let dropdownElement: HTMLDivElement | undefined = $state();
  let dropdownStyle: string = $state('');

  function handleSplit(event: MouseEvent, direction: 'horizontal' | 'vertical'): void {
    splitAndFocus(multiplex, activeNodeId, node.id, direction);
    closeMenu();
  }

  async function handleCloseView(): Promise<void> {
    closeMenu();
    // the close guards over every tab in the pane: a gone file asks per tab, unsaved edits ask
    // once for the pane (close-tab.ts). A copy that cannot land is told to the user, and the
    // pane stays
    const itemIds: string[] = multiplex.findNode(node.id)?.itemIds ?? [];
    const close: boolean = await confirmCloseView(itemIds, closeGuardDocs(documents), confirm, platform, { root: $settings.path, create: fileOps.create })
      .catch((error: unknown): boolean => { toasts.fail('Could not save the copy', error); return false; });
    if (!close) return;
    multiplex.rmNode(node.id);
  }

  $effect(() => {
    if (isViewMenuOpen && buttonElement) {
      // position after dropdown renders
      tick().then(() => {
        if (!buttonElement || !dropdownElement) return;
        const btnRect = buttonElement.getBoundingClientRect();
        const ddRect = dropdownElement.getBoundingClientRect();
        // anchor at bottom-end of button (right-aligned)
        const anchorX = btnRect.right - ddRect.width;
        const anchorY = btnRect.bottom;
        const pos = clampToViewport(anchorX, anchorY, ddRect.width, ddRect.height, 4);
        dropdownStyle = `left: ${pos.left}px; top: ${pos.top}px;`;
      });
    }
  });
</script>

<!-- Trigger Button -->
<button bind:this={buttonElement} class="editor-menu-btn img-btn" onclick={openMenu}>
  <MenuVerticalIcon />
</button>

<!-- Dropdown Menu -->
{#if isViewMenuOpen}
  <div bind:this={dropdownElement} class="dropdown" style={dropdownStyle} use:clickOutside onclick_outside={closeMenu}>
    <button onclick={(e) => { e.stopPropagation(); handleSplit(e, 'horizontal'); }}>
      <SplitHorizontalIcon />
      Split Horizontal
    </button>
    <button onclick={(e) => { e.stopPropagation(); handleSplit(e, 'vertical'); }}>
      <SplitVerticalIcon />
      Split Vertical
    </button>
    {#if actions.length > 0}
      <hr>
      {#each actions as action (action.id)}
        <button onclick={(e) => { e.stopPropagation(); action.handler(); }}>
          {#if action.icon}
            <action.icon />
          {/if}
          {action.label}
        </button>
      {/each}
    {/if}
    <hr>
    <button onclick={(e) => { e.stopPropagation(); void handleCloseView(); }}>
      Close View
    </button>
  </div>
{/if}

<style>
  .editor-menu-btn {
    position: relative;
  }

  .dropdown {
    position: fixed;
    background-color: var(--wb-background-color);
    border: 1px solid var(--wb-accent-color-light);
    border-radius: 0.75rem;
    z-index: var(--z-popover);
    padding: 5px;
    display: flex;
    flex-direction: column;
    box-shadow: 0 4px 6px rgba(0, 0, 0, 0.1);
  }

  .dropdown button {
    display: flex;
    align-items: center;
    white-space: nowrap;
    background: none;
    border: none;
    padding: 5px;
    text-align: left;
    width: 100%;
    cursor: pointer;
  }

  .dropdown button:hover {
    color: var(--wb-hover-color);
  }

  .dropdown hr {
    margin: 5px 0;
    border: none;
    border-top: 1px solid var(--wb-accent-color-light);
  }
</style>
