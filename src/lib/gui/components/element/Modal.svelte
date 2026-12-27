<script lang="ts">
  /**
   * The base modal every dialog rides: the app-level .modal-backdrop/.modal-shell (app.css),
   * one even padding, and the × pinned in the top left corner of that padding (RULED: modal ×s live
   * top-left). Mount it only while open: an element that is not in the DOM cannot squat
   * over the workspace (see AbtModal's note on WKWebView drag hit-testing).
   */
  import type { Snippet } from 'svelte';

  interface Props {
    /** closes the modal: the ×, the backdrop, and Escape. No onclose, no ×. */
    onclose?: () => void;
    /** the shell's width (it never exceeds the viewport). */
    width?: string;
    /** false while the content owns Escape (Settings' hotkey recorder); the × and backdrop still close. */
    closeOnEscape?: boolean;
    children: Snippet;
  }

  let { onclose, width, closeOnEscape = true, children }: Props = $props();

  function handleKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape' && closeOnEscape && onclose) { onclose(); }
  }
</script>

<svelte:window onkeydown={handleKeydown} />

<div class="modal-backdrop wb-backdrop" onclick={() => onclose?.()} aria-hidden="true"></div>
<div class="modal-shell wb-modal" role="dialog" aria-modal="true" style:width={width}>
  {#if onclose}
    <div class="modal-lane">
      <button class="close-x modal-close" onclick={onclose} aria-label="Close">
        <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 18 18" aria-hidden="true">
          <path d="M16.292 2.292l-1.584-1.584-6.708 6.708-6.708-6.708-1.584 1.584 6.708 6.708-6.708 6.708 1.584 1.584 6.708-6.708 6.708 6.708 1.584-1.584-6.708-6.708z"></path>
        </svg>
      </button>
    </div>
  {/if}
  {@render children()}
</div>

<style>
  /* the knobs, set from outside as `<Modal --modal-pad="0">`: the even padding around the
     content, how far the × sits from the corner, the backdrop dim, and the shell border.
     The × lives inside the padding, so it never pushes the content off center. */
  .wb-backdrop {
    background-color: rgba(0, 0, 0, var(--modal-dim, 0.3));
  }
  .wb-modal {
    max-width: 92vw;
    max-height: 86vh;
    padding: var(--modal-pad, 2rem);
    border: var(--modal-border, 1px solid var(--wb-accent-color-light));
    overflow-y: auto;
  }
  .modal-lane {
    position: absolute;
    top: var(--modal-x-inset, 0.75rem);
    left: var(--modal-x-inset, 0.75rem);
    display: flex;
  }
  /* a square box, so the .close-x hover circle stays round */
  .modal-close {
    width: 22px;
    height: 22px;
  }
  .modal-close svg {
    fill: currentColor;
  }
</style>
