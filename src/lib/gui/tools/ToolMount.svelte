<script lang='ts'>
  /**
   * One mount of a hosted tool: fixes the host identity for this subtree, then
   * renders the tool. ToolHost re-keys this per identity, so a snapshot taken
   * at init anywhere below stays true for the mount's whole life.
   */
  import type { Component } from 'svelte';
  import type { Tool } from './tool-contract';
  import { provideHost } from './tool-view-state.svelte';

  interface Props {
    tool: Tool;
    itemId: string | null;
    zen: boolean;
    component: Component<any>;
  }

  let { tool, itemId, zen, component }: Props = $props();

  // the identity is the mount-time one: ToolHost remounts on any change
  // svelte-ignore state_referenced_locally
  provideHost({ tool, paneId: zen ? null : itemId, zen });

  const ToolComponent: Component<any> = $derived(component);
</script>

<ToolComponent activeItemId={itemId} />
