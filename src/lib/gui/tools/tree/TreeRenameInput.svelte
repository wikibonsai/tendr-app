<script lang="ts">
  import TreeNameHint from './TreeNameHint.svelte';

  // Shared inline text input for the create + rename cells of the file tree and knowtree. Extracted so
  // both trees render the SAME themed input (the knowtree's was unstyled — a white box that
  // ignored the theme). Callers own the value binding and what a commit or cancel does; the
  // component owns the theming, autofocus, click-swallow (so editing never triggers the
  // row), and the keys: Enter commits, Escape or clicking away cancels. It settles ONCE:
  // confirming unmounts the input, and an unmounting input blurs, so that blur is no cancel.
  interface Props {
    /** two-way bound edit value */
    value: string;
    placeholder?: string;
    /** select the whole value on focus, so typing replaces it; with neither select prop the cursor sits at the end */
    selectAll?: boolean;
    /** select the name before its extension on focus, so typing keeps the extension */
    selectStem?: boolean;
    /** Enter */
    oncommit?: () => void;
    /** Escape, or focus leaving the input */
    oncancel?: () => void;
    /** a brief note shown beside the input; fades */
    hint?: string | null;
    /** a note that stays for the whole edit; a hint takes its place while one shows */
    note?: string | null;
    /** muted text after the input, outside the value */
    suffix?: string;
    /** reports where the input sits once it opens */
    onplaced?: (rect: DOMRect) => void;
  }
  let { value = $bindable(), placeholder = '', selectAll = false, selectStem = false, oncommit, oncancel, hint = null, note = null, suffix, onplaced }: Props = $props();

  let rect: DOMRect | null = $state(null);
  let settled: boolean = false;

  function autofocus(el: HTMLInputElement): void {
    el.focus();
    rect = el.getBoundingClientRect();
    onplaced?.(rect);
    if (selectAll) el.select();
    else if (selectStem) {
      // a name with no dot, or only a leading one (a dotfile), has no extension to keep
      const dot: number = el.value.lastIndexOf('.');
      el.setSelectionRange(0, dot > 0 ? dot : el.value.length);
    }
  }

  function settle(outcome: (() => void) | undefined): void {
    if (settled) return;
    settled = true;
    outcome?.();
  }

  function handleKeydown(e: KeyboardEvent): void {
    if (e.key !== 'Enter' && e.key !== 'Escape') return;
    // keep the key from the window handlers (open the file, clear the selection, exit fullscreen)
    e.preventDefault();
    e.stopPropagation();
    settle(e.key === 'Enter' ? oncommit : oncancel);
  }
</script>

<input
  class="tree-rename-input"
  type="text"
  autocomplete="off"
  spellcheck="false"
  {placeholder}
  bind:value
  use:autofocus
  onkeydown={handleKeydown}
  onblur={() => settle(oncancel)}
  onclick={(e) => e.stopPropagation()}
  ondblclick={(e) => e.stopPropagation()}
/>
{#if suffix}
  <span class="tree-rename-suffix">{suffix}</span>
{/if}
{#if hint}
  <TreeNameHint text={hint} {rect} />
{:else if note && rect}
  <TreeNameHint text={note} {rect} persist />
{/if}

<style>
  .tree-rename-input {
    flex-grow: 1;
    min-width: 0;
    margin-left: 0.5em;
    background: var(--wb-textbox-color);
    color: var(--wb-text-color);
    font-size: inherit;
    padding: 2px 6px;
    border: 1px solid var(--wb-hover-color);
    border-radius: 3px;
    outline: none;
    box-shadow: 0 0 0 1px var(--wb-hover-color);
    position: relative;
    z-index: 1;
  }

  .tree-rename-suffix {
    margin-left: 0.25em;
    color: var(--wb-text-color);
    opacity: 0.5;
    font-size: inherit;
    flex-shrink: 0;
  }
</style>
