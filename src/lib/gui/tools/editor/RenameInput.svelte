<script lang='ts'>
  import { tick, onMount, onDestroy } from 'svelte';
  import { clampToViewport } from '$lib/gui/interact/popover-position';

  interface Props {
    visible: boolean;
    x: number;
    y: number;
    value: string;
    label?: string;
    onconfirm?: (newValue: string) => void;
    oncancel?: () => void;
  }

  let { visible = $bindable(), x, y, value, label = 'Rename', onconfirm, oncancel }: Props = $props();

  let inputEl: HTMLInputElement | undefined = $state();
  let wrapperEl: HTMLDivElement | undefined = $state();
  // seeds the draft from the initial value; edits stay local until confirm
  // svelte-ignore state_referenced_locally
  let inputValue: string = $state(value);
  let adjustedX: number = $state(0);
  let adjustedY: number = $state(0);

  $effect(() => {
    if (visible) {
      inputValue = value;
      adjustedX = x;
      adjustedY = y;
      tick().then(() => {
        if (wrapperEl) {
          const rect: DOMRect = wrapperEl.getBoundingClientRect();
          const pos = clampToViewport(adjustedX, adjustedY, rect.width, rect.height);
          adjustedX = pos.left;
          adjustedY = pos.top;
        }
        if (inputEl) {
          inputEl.focus();
          inputEl.select();
        }
      });
    }
  });

  function close(): void {
    visible = false;
    oncancel?.();
  }

  function confirm(): void {
    const trimmed: string = inputValue.trim();
    if (trimmed && trimmed !== value) {
      visible = false;
      onconfirm?.(trimmed);
    } else {
      close();
    }
  }

  function handleKeydown(event: KeyboardEvent): void {
    if (event.key === 'Enter') {
      event.preventDefault();
      confirm();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      close();
    }
  }

  function handleClickOutside(event: MouseEvent): void {
    if (wrapperEl && !wrapperEl.contains(event.target as Node)) {
      close();
    }
  }

  onMount(() => document.addEventListener('mousedown', handleClickOutside, true));
  onDestroy(() => document.removeEventListener('mousedown', handleClickOutside, true));
</script>

{#if visible}
  <div class="rename-input-wrapper"
       style={`top: ${adjustedY}px; left: ${adjustedX}px;`}
       bind:this={wrapperEl}
       >
    <span class="rename-label">{label}</span>
    <input
      type="text"
      autocomplete="off"
      class="rename-input"
      bind:this={inputEl}
      bind:value={inputValue}
      onkeydown={handleKeydown}
      spellcheck="false"
    />
    <div class="rename-hint">Enter to confirm, Escape to cancel</div>
  </div>
{/if}

<style>
  .rename-input-wrapper {
    position: fixed;
    z-index: var(--z-topmost);
    background-color: var(--wb-background-color);
    border: 1px solid var(--wb-hover-color);
    border-radius: 6px;
    padding: 6px 8px;
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.2);
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 200px;
  }

  .rename-label {
    font-size: 0.75em;
    color: var(--wb-accent-text-color);
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }

  .rename-input {
    width: 100%;
    padding: 4px 8px;
    background: var(--wb-textbox-color);
    color: var(--wb-text-color);
    border: 1px solid var(--wb-accent-color-light);
    border-radius: 4px;
    font-size: 0.9em;
    outline: none;
    box-sizing: border-box;
  }

  .rename-input:focus {
    border-color: var(--wb-hover-color);
  }

  .rename-hint {
    font-size: 0.7em;
    color: var(--wb-accent-text-color);
    opacity: 0.7;
  }
</style>
