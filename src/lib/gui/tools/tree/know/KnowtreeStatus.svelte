<script lang="ts">
  /**
   * The knowtree's status: the badge on the root index row and the popover with the
   * knowtree log (the shared StatusBadge). Presentational (props in) so it can be storied in
   * isolation. A fatal `error` shows the sigil alone over the last good tree, the popover
   * holding the command's message; `warn` counts its diagnostics on the badge and the
   * popover holds the grouped list. Neither shows nothing. A reveal request (the knowtree
   * build failed toast) opens the popover. With no tree there is no root row, so the view
   * body shows the error instead (Knowtree.svelte).
   */
  import type { LogReveal } from '$lib/gui/state/log-reveal';
  import { knowtreeStatusView } from './status';
  import type { KnowtreeStatusView } from './status';
  import StatusBadge from '../StatusBadge.svelte';

  interface Props {
    error: string | null;
    warn: string | null;
    /** the diagnostics `warn` groups */
    warnings: number;
    /** the request to open the knowtree log popover; this status takes it */
    logReveal: LogReveal;
  }
  let { error, warn, warnings, logReveal }: Props = $props();

  let view: KnowtreeStatusView | null = $derived(knowtreeStatusView(error, warn, warnings));
  let open: boolean = $state(false);

  // a reveal request opens the popover, and is taken either way: a clean tree has nothing to open
  $effect(() => {
    if ($logReveal && logReveal.take()) open = view !== null;
  });

  // a clean build closes the popover with the badge, so the next finding opens closed
  $effect(() => {
    if (view === null) open = false;
  });
</script>

{#if view}
  <StatusBadge name="knowtree" kind={view.kind} count={view.count} label={view.label} bind:open>
    <pre class="detail">{view.detail}</pre>
  </StatusBadge>
{/if}

<style>
  .detail {
    margin: 0;
    white-space: pre-wrap;
    word-break: break-word;
    font: inherit;
  }
</style>
