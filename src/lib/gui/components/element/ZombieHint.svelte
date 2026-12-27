<script lang='ts'>
  import { CREATE_HINT } from '$lib/gui/wikilink';

  // Lightweight "click to create" affordance shown when hovering a zombie/missing
  // wikilink target. Same visual idiom as HoverPreview (fixed card, themed shell)
  // but minimal — a single line, no content/ancestors/children fetch.

  interface Props {
    visible?: boolean;
    x?: number;
    y?: number;
    filename?: string;
    onclick?: (e: MouseEvent) => void;
    onmouseenter?: () => void;
    onmouseleave?: () => void;
  }

  let {
    visible = false,
    x = 0,
    y = 0,
    filename = '',
    onclick,
    onmouseenter,
    onmouseleave,
  }: Props = $props();

  const W = 240; // upper-bound width for the flip decision (pill is content-sized)
  const H = 30;
  const GAP = 6; // small offset so it sits right next to the cursor
  let style = $derived.by(() => {
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1200;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
    // prefer the right of the cursor; flip left only when it would overflow
    const left = (x + GAP + W <= vw) ? x + GAP : Math.max(4, x - W - GAP);
    // vertically centered on the cursor, kept in-viewport
    const top = Math.max(4, Math.min(y - H / 2, vh - H - 4));
    return `left: ${left}px; top: ${top}px;`;
  });
</script>

{#if visible}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <div
    class="zombie-hint"
    {style}
    onclick={onclick}
    onmouseenter={onmouseenter}
    onmouseleave={onmouseleave}
    role="button"
    tabindex="-1"
  >
    <span class="zh-icon">＋</span>
    <span class="zh-text">{CREATE_HINT}</span>
    <span class="zh-name" title={filename}>{filename}</span>
  </div>
{/if}

<style>
  .zombie-hint {
    position: fixed;
    z-index: var(--z-popover);
    display: flex;
    align-items: center;
    gap: 6px;
    max-width: 90vw;
    padding: 5px 10px;
    background-color: var(--wb-background-color);
    border: 1px solid var(--wb-accent-color-light);
    border-radius: 6px;
    box-shadow: 0 4px 14px rgba(0, 0, 0, 0.22);
    font-size: 0.8em;
    cursor: pointer;
    white-space: nowrap;
    user-select: none;
  }

  .zombie-hint:hover {
    border-color: var(--wb-hover-color);
  }

  .zh-icon {
    color: var(--wb-hover-color);
    font-weight: 700;
  }

  .zh-text {
    color: var(--wb-text-color);
  }

  .zh-name {
    color: var(--wb-view-zombie);
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 160px;
  }
</style>
