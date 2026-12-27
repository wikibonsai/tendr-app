<script lang="ts">
  /**
   * The preview's find bar: the preview counterpart to CodeMirror's search panel. Matches
   * come from ./find over `root`'s rendered text and paint through the CSS Custom Highlight
   * API. A MutationObserver re-runs the search when the preview DOM changes underneath
   * (a re-render, mermaid, code highlighting), so the ranges never go stale.
   */
  import { onDestroy, tick } from 'svelte';
  import { log } from '$lib/system/logger';
  import { findTextRanges, stepMatch } from './find';

  interface Props {
    /** the rendered preview element to search */
    root: HTMLElement;
    /** next/prev hotkeys, shown in the button titles */
    nextLabel: string;
    prevLabel: string;
    onclose: () => void;
  }
  let { root, nextLabel, prevLabel, onclose }: Props = $props();

  const flog = log.scope('preview-find');
  const HL_ALL: string = 'preview-find';
  const HL_CURRENT: string = 'preview-find-current';

  let inputEl: HTMLInputElement | undefined = $state();
  let query: string = $state('');
  let ranges: Range[] = $state.raw([]);
  let current: number = $state(-1);
  let highlightsWarned: boolean = false;

  function highlightsSupported(): boolean {
    if (typeof CSS !== 'undefined' && 'highlights' in CSS) return true;
    if (!highlightsWarned) {
      highlightsWarned = true;
      flog.error('the CSS Custom Highlight API is unavailable: preview find matches will not be highlighted');
    }
    return false;
  }

  function paint(): void {
    if (!highlightsSupported()) return;
    CSS.highlights.set(HL_ALL, new Highlight(...ranges));
    CSS.highlights.set(HL_CURRENT, new Highlight(...(current >= 0 ? [ranges[current]] : [])));
  }

  function clearPaint(): void {
    if (typeof CSS === 'undefined' || !('highlights' in CSS)) return;
    CSS.highlights.delete(HL_ALL);
    CSS.highlights.delete(HL_CURRENT);
  }

  // scroll ONLY the preview container (not scrollIntoView, which also scrolls the ancestors)
  function reveal(range: Range): void {
    const box: DOMRect = root.getBoundingClientRect();
    const rect: DOMRect = range.getBoundingClientRect();
    if (rect.top >= box.top && rect.bottom <= box.bottom) return;
    root.scrollTo({ top: Math.max(0, root.scrollTop + (rect.top - box.top) - box.height / 3) });
  }

  // keep the current match when the DOM changes underneath; a new query starts at the first
  function search(keepIndex: boolean): void {
    ranges = findTextRanges(root, query);
    current = keepIndex && current < ranges.length ? current : (ranges.length ? 0 : -1);
    paint();
    if (!keepIndex && current >= 0) reveal(ranges[current]);
  }

  export function step(dir: 1 | -1): void {
    current = stepMatch(current, ranges.length, dir);
    paint();
    if (current >= 0) reveal(ranges[current]);
  }

  export function focus(): void {
    inputEl?.focus();
    inputEl?.select();
  }

  let observerFrame: number = 0;
  const observer: MutationObserver = new MutationObserver((): void => {
    cancelAnimationFrame(observerFrame);
    observerFrame = requestAnimationFrame((): void => search(true));
  });
  $effect(() => {
    observer.observe(root, { childList: true, subtree: true, characterData: true });
    return (): void => observer.disconnect();
  });

  async function onInput(): Promise<void> {
    await tick();
    search(false);
  }

  function onKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    step(event.shiftKey ? -1 : 1);
  }

  onDestroy(() => {
    cancelAnimationFrame(observerFrame);
    clearPaint();
  });
</script>

<div class="preview-find" role="search">
  <input
    bind:this={inputEl}
    bind:value={query}
    oninput={() => { onInput().catch((e: unknown) => flog.error('preview find failed:', e)); }}
    onkeydown={onKeydown}
    class="preview-find-input"
    type="text"
    placeholder="Find"
    aria-label="Find in preview"
    spellcheck="false" />
  <span class="preview-find-count">
    {#if query}{ranges.length ? `${current + 1} of ${ranges.length}` : 'no results'}{/if}
  </span>
  <button onclick={() => step(-1)} title={`Previous (${prevLabel})`} aria-label="Previous match">↑</button>
  <button onclick={() => step(1)} title={`Next (${nextLabel})`} aria-label="Next match">↓</button>
  <button class="close-x preview-find-close" onclick={onclose} title="Close" aria-label="Close find">×</button>
</div>

<style>
  .preview-find {
    display: grid;
    grid-template-columns: 1fr auto auto auto auto;
    align-items: center;
    gap: 4px;
    padding: 4px 8px;
    font-size: 13px;
    background-color: var(--wb-background-accent-color);
    border-bottom: 1px solid var(--wb-accent-color-light);
  }
  .preview-find-input {
    background-color: var(--wb-textbox-color);
    color: var(--wb-text-color);
    border: 1px solid var(--wb-accent-color-light);
    border-radius: 4px;
    padding: 4px 8px;
    font-size: 13px;
    outline: none;
    height: 30px;
    width: 100%;
    box-sizing: border-box;
  }
  .preview-find-input:focus {
    border-color: var(--wb-hover-color);
  }
  .preview-find-count {
    color: var(--wb-accent-text-color);
    white-space: nowrap;
    padding: 0 4px;
  }
  .preview-find button {
    background-color: transparent;
    color: var(--wb-accent-text-color);
    border: none;
    cursor: pointer;
    padding: 3px 8px;
    border-radius: 4px;
    font-size: 13px;
    height: 30px;
  }
  .preview-find button:hover {
    background-color: var(--wb-accent-color-light);
    color: var(--wb-text-color);
  }
  /* rides the app-level .close-x: a square box as tall as the row keeps its hover circle round */
  .preview-find .preview-find-close {
    width: 30px;
    padding: 0;
    border-radius: 50%;
    font-size: 16px;
  }
  /* same tints as the editor's .cm-searchMatch */
  :global(::highlight(preview-find)) {
    background-color: color-mix(in srgb, var(--wb-accent) 30%, transparent);
  }
  :global(::highlight(preview-find-current)) {
    background-color: color-mix(in srgb, var(--wb-accent) 50%, transparent);
  }
</style>
