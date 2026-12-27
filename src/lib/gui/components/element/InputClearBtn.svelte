<script lang="ts">
  import CloseIcon from '$lib/gui/components/icons/CloseIcon.svelte';

  interface Props {
    visible: boolean;
    onclear: () => void;
    title?: string;
    // inline: flow as a flex child instead of self-anchoring to the input's
    // right edge (hosts that cluster it with other inline controls)
    inline?: boolean;
  }

  let { visible, onclear, title = 'Clear', inline = false }: Props = $props();
</script>

{#if visible}
  <button class="close-x input-clear-btn" class:inline {title} aria-label={title} onclick={onclear}>
    <CloseIcon />
  </button>
{/if}

<style>
  /* pinned inside the host input's right edge (host wrapper must be
     position:relative); hosts set --clear-right to sit left of any other
     inline controls (e.g. the search bar's case toggles) */
  /* placement/size only (a square box, so the .close-x hover circle stays round);
     the .close-x skin is app-level */
  .input-clear-btn {
    position: absolute;
    right: var(--clear-right, 6px);
    top: 50%;
    transform: translateY(-50%);
    width: 18px;
    height: 18px;
    font-size: 14px;
    line-height: 0;
  }

  .input-clear-btn.inline {
    position: static;
    transform: none;
  }
</style>
