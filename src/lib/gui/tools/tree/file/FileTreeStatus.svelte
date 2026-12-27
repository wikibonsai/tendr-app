<script lang="ts">
  /**
   * The file tree's index status: the badge on the vault row and the popover with the index
   * log (the shared StatusBadge). Presentational (props in) so it can be storied in
   * isolation. A refused index counts the files that share a filename on the badge; the
   * popover lists each shared filename with its paths, and a click on a path reveals that
   * file in the tree, with the popover left open for the next copy. A failed build shows the
   * sigil alone and its own message. A clean index shows nothing. A reveal request (the
   * refused index toast, the knowtree's "Show in file tree" button) opens the popover.
   */
  import type { CaudexCore } from '@wikibonsai/synth-core';
  import type { LogReveal } from '$lib/gui/state/log-reveal';
  import { indexStatusView } from './index-status';
  import type { IndexStatusView } from './index-status';
  import StatusBadge from '../StatusBadge.svelte';

  interface Props {
    /** the index's refusal or failed build (indexError) */
    error: string | null;
    duplicates: ReturnType<CaudexCore['duplicates']>;
    rootPath: string;
    onreveal?: (path: string) => void;
    /** the request to open the index log popover; this status takes it */
    logReveal: LogReveal;
  }
  let { error, duplicates, rootPath, onreveal, logReveal }: Props = $props();

  let view: IndexStatusView | null = $derived(indexStatusView(error, duplicates, rootPath));
  let open: boolean = $state(false);

  // a reveal request opens the popover, and is taken either way: a clean index has nothing to open
  $effect(() => {
    if ($logReveal && logReveal.take()) open = view !== null;
  });

  // the fix closes the popover with the badge, so the next refusal opens closed
  $effect(() => {
    if (view === null) open = false;
  });
</script>

{#if view}
  <StatusBadge name="index" kind="error" count={view.count} label={view.label} bind:open>
    {#if view.duplicates.length > 0}
      <p class="line">{view.intro}</p>
      <ul class="dups">
        {#each view.duplicates as dup (dup.filename)}
          <li>
            <span class="dup-name">"{dup.filename}"</span>
            <ul class="paths">
              {#each dup.paths as p (p.uri)}
                <li>
                  <button type="button" class="path" title="reveal in the file tree" onclick={() => onreveal?.(p.uri)}>{p.label}</button>
                </li>
              {/each}
            </ul>
          </li>
        {/each}
      </ul>
      <p class="line">{view.outro}</p>
    {:else}
      <pre class="line">{view.detail}</pre>
    {/if}
  </StatusBadge>
{/if}

<style>
  .line {
    margin: 0;
    white-space: pre-wrap;
    font: inherit;
  }

  .dups {
    list-style: none;
    margin: 8px 0;
    padding: 0;
  }

  .dups > li + li {
    margin-top: 4px;
  }

  .dup-name {
    font-weight: 600;
  }

  .paths {
    list-style: none;
    margin: 2px 0 0;
    padding: 0 0 0 12px;
  }

  .path {
    all: unset;
    cursor: pointer;
    text-decoration: underline;
    text-decoration-color: color-mix(in srgb, var(--wb-syntax-error) 60%, transparent);
    text-underline-offset: 2px;
  }

  .path:hover,
  .path:focus-visible {
    color: var(--wb-syntax-error);
  }
</style>
