<script lang="ts">
  /**
   * The status badge at a tree root row's right end, and the popover it opens with the
   * tree's log. The badge is a button: the warning sigil in the kind's tint, and the count
   * beside it when there is one (a single error shows the sigil alone); its accessible name
   * is `label`, and aria-expanded reports the popover. The popover sits under the row,
   * fixed in the viewport and aligned to the badge's right edge, so no pane clips it; it
   * closes on Escape (focus returns to the badge), on a click outside, on the badge again
   * and on its close button, and stays open for a click inside (a path reveal). `open` is
   * bindable, so the owner opens it from a reveal request (a toast's action).
   */
  import type { Snippet } from 'svelte';
  import WarningIcon from '$lib/gui/components/icons/WarningIcon.svelte';

  interface Props {
    /** the log's name: the popover's title (`<name> log`) and the test ids (`<name>-badge`, `<name>-popover`) */
    name: string;
    kind: 'error' | 'warn';
    /** the number beside the sigil; null shows the sigil alone */
    count: number | null;
    /** the badge's accessible name: the count in words, and what a click opens */
    label: string;
    open?: boolean;
    children: Snippet;
  }
  let { name, kind, count, label, open = $bindable(false), children }: Props = $props();

  /** the popover's widest; a badge nearer the viewport's left edge gets less */
  const WIDTH: number = 320;
  const GAP: number = 8;

  interface Place {
    top: number;
    right: number;
    width: number;
    maxHeight: number;
  }

  let host: HTMLSpanElement | undefined = $state();
  let badgeEl: HTMLButtonElement | undefined = $state();
  let place: Place = $state({ top: 0, right: 0, width: WIDTH, maxHeight: 320 });

  /** under the badge, its right edge on the badge's, never past the viewport's left edge or bottom */
  function measure(): void {
    if (!badgeEl) return;
    const rect: DOMRect = badgeEl.getBoundingClientRect();
    place = {
      top: rect.bottom + GAP,
      right: Math.max(GAP, window.innerWidth - rect.right),
      width: Math.max(160, Math.min(WIDTH, rect.right - GAP)),
      maxHeight: Math.max(120, window.innerHeight - rect.bottom - 2 * GAP),
    };
  }

  function close(): void {
    open = false;
  }

  function toggle(): void {
    open = !open;
  }

  // while open: Escape closes and hands focus back, a click outside closes, a resize re-places
  $effect(() => {
    if (!open) return;
    measure();
    const onKeydown = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return;
      close();
      badgeEl?.focus();
    };
    const onClick = (e: MouseEvent): void => {
      if (host && !host.contains(e.target as Node)) close();
    };
    document.addEventListener('keydown', onKeydown, true);
    document.addEventListener('click', onClick, true);
    window.addEventListener('resize', measure);
    return (): void => {
      document.removeEventListener('keydown', onKeydown, true);
      document.removeEventListener('click', onClick, true);
      window.removeEventListener('resize', measure);
    };
  });
</script>

<span class="status-host" bind:this={host}>
  <button
    type="button"
    class="status-badge {kind}"
    class:open
    data-testid="{name}-badge"
    aria-label={label}
    title={label}
    aria-haspopup="dialog"
    aria-expanded={open}
    onclick={toggle}
    bind:this={badgeEl}
  >
    <WarningIcon />
    {#if count !== null}<span class="count">{count}</span>{/if}
  </button>
  {#if open}
    <div
      class="status-popover {kind}"
      role="dialog"
      aria-label="{name} log"
      data-testid="{name}-popover"
      style:top="{place.top}px"
      style:right="{place.right}px"
      style:width="{place.width}px"
      style:max-height="{place.maxHeight}px"
    >
      <div class="popover-head">
        <WarningIcon size={12} />
        <span class="popover-title">{name} log</span>
        <span class="popover-kind">{kind}</span>
        <button type="button" class="close-x popover-close" aria-label="Close" onclick={close}>×</button>
      </div>
      <div class="popover-body">{@render children()}</div>
    </div>
  {/if}
</span>

<style>
  .status-host {
    display: inline-flex;
    align-items: center;
  }

  /* the sigil carries the tint; the count stays in the text color, so it reads in every theme */
  .status-badge {
    --badge-tint: var(--wb-syntax-error);
    display: inline-flex;
    align-items: center;
    gap: 3px;
    padding: 0 6px;
    border: none;
    border-radius: 7px;
    background-color: color-mix(in srgb, var(--badge-tint) 14%, transparent);
    color: var(--wb-text-color);
    font: inherit;
    font-size: 0.9em;
    font-weight: 600;
    letter-spacing: 0;
    line-height: 1.7;
    cursor: pointer;
    transition: background-color 0.12s ease, box-shadow 0.12s ease;
  }

  .status-badge.warn {
    --badge-tint: var(--wb-accent-warn);
  }

  .status-badge :global(svg) {
    color: var(--badge-tint);
    flex-shrink: 0;
  }

  .status-badge:hover,
  .status-badge.open {
    background-color: color-mix(in srgb, var(--badge-tint) 28%, transparent);
    box-shadow: 0 0 0 1px var(--badge-tint);
  }

  .status-badge:focus-visible {
    outline: 2px solid var(--badge-tint);
    outline-offset: 1px;
  }

  /* fixed in the viewport (measured from the badge), so no pane's overflow clips it; the root
     row's uppercase, spacing and weight stop here */
  .status-popover {
    --popover-tint: var(--wb-syntax-error);
    position: fixed;
    z-index: var(--z-popover);
    display: flex;
    flex-direction: column;
    box-sizing: border-box;
    background-color: var(--wb-background-color);
    border: 1px solid var(--wb-accent-color-light);
    border-radius: 8px;
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.22);
    color: var(--wb-text-color);
    font-weight: 400;
    letter-spacing: normal;
    text-transform: none;
    text-align: left;
    cursor: default;
  }

  .status-popover.warn {
    --popover-tint: var(--wb-accent-warn);
  }

  .popover-head {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-shrink: 0;
    padding: 8px 8px 6px 10px;
    border-bottom: 1px solid var(--wb-accent-color-light);
    color: var(--popover-tint);
  }

  .popover-title {
    font-weight: 600;
  }

  .popover-kind {
    color: var(--wb-accent-text-color);
  }

  /* rides the app-level .close-x; a square box keeps its hover circle round */
  .popover-close {
    width: 20px;
    height: 20px;
    margin-left: auto;
    font-size: 1.2em;
    line-height: 0;
  }

  .popover-body {
    flex: 1;
    min-height: 0;
    padding: 8px 10px 10px;
    overflow-y: auto;
    font-size: 0.9em;
    line-height: 1.45;
    word-break: break-word;
  }
</style>
