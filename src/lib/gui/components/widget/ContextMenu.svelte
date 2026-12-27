<script lang="ts" module>
  /**
   * The app-wide context menu. One widget; consumers feed a declarative item
   * list + a position and own the open/close state. Replaced the per-tool menus
   * (file tree, knowtree, editor), which were near-identical shells differing
   * only in their item lists. Items carry their own onclick closures — no
   * action-string dispatch table.
   */
  export interface MenuItem {
    label: string;
    /** run on click (unless disabled); the menu closes afterward */
    onclick: () => void;
    disabled?: boolean;
    /** styling hook for destructive actions (e.g. Delete) */
    danger?: boolean;
    /** hover text, e.g. why a disabled item cannot run */
    title?: string;
  }
  export type MenuSeparator = { separator: true };
  export type MenuEntry = MenuItem | MenuSeparator;

  export function isSeparator(entry: MenuEntry): entry is MenuSeparator {
    return 'separator' in entry;
  }
</script>

<script lang="ts">
  import { tick, onMount, onDestroy } from 'svelte';
  import { clampToViewport } from '$lib/gui/interact/popover-position';

  interface Props {
    open: boolean;
    x: number;
    y: number;
    items: MenuEntry[];
    onclose: () => void;
    /** the trigger element (if any): clicks on it are NOT "outside", so a toggle-trigger
     *  can close the menu on re-click instead of this handler closing-then-reopening it. */
    anchor?: HTMLElement;
  }

  let { open, x, y, items, onclose, anchor }: Props = $props();

  let menuEl: HTMLDivElement | undefined = $state();
  let adjustedX: number = $state(0);
  let adjustedY: number = $state(0);

  // an empty menu (no actionable items) renders nothing — matches the editor
  // menu's old `visible && items.length > 0` gate.
  let hasItems = $derived(items.some((e: MenuEntry): boolean => !isSeparator(e)));

  // clamp into the viewport once the menu has measurable size (same flow all
  // three menus used: seed at (x,y), then correct after a tick's layout).
  $effect(() => {
    if (open && hasItems) {
      adjustedX = x;
      adjustedY = y;
      tick().then(() => {
        if (menuEl) {
          const rect: DOMRect = menuEl.getBoundingClientRect();
          const pos = clampToViewport(adjustedX, adjustedY, rect.width, rect.height);
          adjustedX = pos.left;
          adjustedY = pos.top;
        }
      });
    }
  });

  function activate(item: MenuItem): void {
    if (item.disabled) return;
    item.onclick();
    onclose();
  }

  function handleClickOutside(event: MouseEvent): void {
    if (!open || !menuEl) return;
    const target: Node = event.target as Node;
    if (menuEl.contains(target)) return;
    if (anchor && anchor.contains(target)) return;   // the trigger owns its own toggle
    onclose();
  }

  function handleKeydown(event: KeyboardEvent): void {
    if (open && event.key === 'Escape') onclose();
  }

  onMount(() => {
    document.addEventListener('click', handleClickOutside, true);
    document.addEventListener('keydown', handleKeydown, true);
  });
  onDestroy(() => {
    document.removeEventListener('click', handleClickOutside, true);
    document.removeEventListener('keydown', handleKeydown, true);
  });
</script>

{#if open && hasItems}
  <!-- the empty title keeps hover text of an element around the menu off its items -->
  <div class="context-menu" title="" style={`top: ${adjustedY}px; left: ${adjustedX}px;`} bind:this={menuEl}>
    <ul>
      {#each items as item, i (i)}
        {#if isSeparator(item)}
          <hr>
        {:else}
          <!-- svelte-ignore a11y_click_events_have_key_events -->
          <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
          <li class:disabled={item.disabled} class:danger={item.danger} title={item.title} onclick={() => activate(item)}>
            {item.label}
          </li>
        {/if}
      {/each}
    </ul>
  </div>
{/if}

<style>
  .context-menu {
    position: fixed;
    z-index: var(--z-popover);
    background-color: var(--wb-background-color);
    border: 1px solid var(--wb-accent-color-light);
    border-radius: 0.75rem;
    padding: 5px;
    box-shadow: 0 4px 6px rgba(0, 0, 0, 0.1);
  }

  .context-menu ul {
    list-style: none;
    margin: 0;
    padding: 0;
  }

  .context-menu li {
    cursor: pointer;
    padding: 5px 10px;
    border-radius: 6px;
    white-space: nowrap;
    font-size: 0.85em;
  }

  .context-menu li:not(.disabled):hover {
    color: var(--wb-hover-color);
    background-color: var(--wb-hover-bg);
  }

  .context-menu li.danger {
    color: var(--wb-syntax-error);
  }

  /* a disabled item still takes the pointer, so its title shows on hover */
  .context-menu li.disabled {
    opacity: 0.45;
    cursor: default;
  }

  .context-menu hr {
    border: none;
    border-top: 1px solid var(--wb-accent-color-light);
    margin: 4px 0;
  }
</style>
