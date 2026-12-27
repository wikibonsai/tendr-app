<script lang="ts">
  import type { Snippet } from 'svelte';
  import InputClearBtn from './InputClearBtn.svelte';

  interface Props {
    value?: string;
    placeholder?: string;
    ariaLabel?: string;
    // fires on typing AND on clear (a clear IS an input change)
    oninput?: () => void;
    // extra inline controls rendered left of the × (e.g. the search Aa toggle)
    controls?: Snippet;
  }

  let { value = $bindable(''), placeholder = '', ariaLabel, oninput, controls }: Props = $props();

  let inputEl: HTMLInputElement | undefined = $state();
  // measured: the input's right padding always clears the [controls][×] cluster
  let controlsWidth: number = $state(0);

  export function focus(): void {
    inputEl?.focus();
  }

  function clear(): void {
    value = '';
    oninput?.();
    inputEl?.focus();
  }
</script>

<!-- text input with a clear × (shown only while it has text) pinned inside its
     right edge — one flex cluster with any host controls, so nothing overlaps.
     Hosts tune the box via style props: --input-padding, --input-radius,
     --input-font-size, --input-height. -->
<div class="clearable-input">
  <input
    bind:this={inputEl}
    bind:value
    type="text"
    autocomplete="off"
    spellcheck="false"
    {placeholder}
    aria-label={ariaLabel}
    style="padding-right: {controlsWidth + 10}px"
    oninput={() => oninput?.()}
  />
  <div class="input-controls" bind:clientWidth={controlsWidth}>
    <!-- no reserved slot: sibling controls (e.g. the Aa toggle) hug the
         input's right edge and SLIDE left when the × appears (2026-08-31) -->
    {#if controls}{@render controls()}{/if}
    <InputClearBtn inline visible={value.length > 0} onclear={clear} />
  </div>
</div>

<style>
  .clearable-input {
    position: relative;
    display: flex;
    align-items: center;
    flex: 1;
    min-width: 0;
  }

  input {
    width: 100%;
    padding: var(--input-padding, 5px 10px);
    background: var(--wb-textbox-color);
    color: var(--wb-text-color);
    border: 1px solid var(--wb-accent-color-light);
    border-radius: var(--input-radius, 8px);
    font-size: var(--input-font-size, 0.85em);
    height: var(--input-height, auto);
    outline: none;
    box-sizing: border-box;
  }

  input:focus {
    border-color: var(--wb-hover-color);
  }

  .input-controls {
    position: absolute;
    right: 4px;
    top: 50%;
    transform: translateY(-50%);
    display: flex;
    align-items: center;
    gap: 2px;
  }

</style>
