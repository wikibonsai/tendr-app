<script lang='ts'>
  /**
   * The one way a tool gets mounted (a pane, zen, or a tool embedding another).
   * Resolves the tool's component (eager, or lazy via its componentLoader),
   * gives the subtree its host identity, and keeps a tool's load failure or
   * crash inside an error card here instead of aborting the app's mount.
   *
   * Each (tool, item) pair is its own mount: switching either one remounts the
   * tool, so state the tool snapshots at init (its item id, its saved view
   * state) always belongs to the item it shows.
   */
  import { untrack, type Component } from 'svelte';
  import { getToolAdapter } from '$lib/gui/context';
  import type { Tool } from './tool-contract';
  import ToolMount from './ToolMount.svelte';
  import { log } from '$lib/system/logger';

  interface Props {
    tool: Tool;
    /** the item the tool shows; also the pane id it persists under, outside zen */
    itemId: string | null;
    zen?: boolean;
  }

  let { tool, itemId, zen = false }: Props = $props();

  /** a component and the tool it was resolved for */
  interface Resolved {
    toolId: string;
    component: Component<any> | null;
  }

  const toolAdapter = getToolAdapter();

  let resolved: Resolved | null = $state<Resolved | null>(null);
  // a switch renders nothing until the incoming tool's own component resolves,
  // so the outgoing component never mounts under the incoming tool
  const component: Component<any> | null = $derived(resolved?.toolId === tool.id ? resolved.component : null);
  // a failed tool load (message shown in the error card)
  let loadError: string | null = $state(null);

  function resolve(target: Tool): void {
    loadError = null;
    resolved = { toolId: target.id, component: toolAdapter.resolveComponent(target.id) };
    if (resolved.component) return;
    if (!target.componentLoader) {
      throw new Error(`tool "${target.id}" has neither a component nor a componentLoader`);
    }
    // a slow load that lands after a switch away must not mount the old tool
    toolAdapter.loadComponent(target.id).then((c: Component<any> | null): void => {
      if (tool.id === target.id) resolved = { toolId: target.id, component: c };
    }).catch((e: unknown): void => {
      if (tool.id === target.id) loadError = e instanceof Error ? e.message : String(e);
      log.scope('view').error(`tool "${target.id}" failed to load:`, e);
    });
  }

  // re-resolve when the host is handed a different tool (or a re-registered one)
  $effect(() => {
    const target: Tool = tool;
    untrack((): void => resolve(target));
  });
</script>

{#if loadError}
  <div class="view-error">
    <div class="view-error-title">⚠ this view failed to load</div>
    <pre class="view-error-detail">{loadError}</pre>
    <button class="view-error-retry" onclick={() => resolve(tool)}>Retry</button>
  </div>
{:else if component}
  {#key `${tool.id}\u0000${itemId}`}
    <svelte:boundary onerror={(e) => log.scope('view').error(`tool "${tool.id}" crashed:`, e)}>
      <ToolMount {tool} {itemId} {zen} {component} />
      {#snippet failed(error, reset)}
        <div class="view-error">
          <div class="view-error-title">⚠ this view crashed</div>
          <pre class="view-error-detail">{error instanceof Error ? error.message : String(error)}</pre>
          <button class="view-error-retry" onclick={reset}>Retry</button>
        </div>
      {/snippet}
    </svelte:boundary>
  {/key}
{/if}

<style>
  /* error card: a broken tool stays contained in its own host */
  .view-error {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 8px;
    padding: 16px;
    font-size: 0.85em;
  }
  .view-error-title {
    color: var(--wb-accent-warn);
    font-weight: 600;
  }
  .view-error-detail {
    color: var(--wb-accent-text-color);
    white-space: pre-wrap;
    word-break: break-word;
    margin: 0;
    padding: 6px 8px;
    background-color: var(--wb-accent-color-light);
    border-radius: 4px;
    max-height: 160px;
    overflow-y: auto;
    max-width: 100%;
  }
  .view-error-retry {
    background: var(--wb-background-accent-color);
    color: var(--wb-text-color);
    border: 1px solid var(--wb-accent-color-light);
    border-radius: 4px;
    padding: 3px 12px;
    cursor: pointer;
  }
  .view-error-retry:hover {
    background: var(--wb-accent-color-light);
  }
</style>
