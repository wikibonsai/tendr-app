<script lang="ts">
  /**
   * Mounts one ToolHost under a real tool registry, as the app's layout provides it.
   */
  import { setContext } from 'svelte';
  import { CTX } from '$lib/gui/context';
  import ToolHost from '$lib/gui/tools/ToolHost.svelte';
  import type { Tool } from '$lib/gui/tools/tool-contract';
  import type { ToolAdapter } from '$lib/gui/tools/tool-adapter';

  interface Props {
    adapter: ToolAdapter;
    tool: Tool;
    itemId: string | null;
    zen?: boolean;
    /** further context entries the tool reads, keyed by CTX */
    context?: Map<string, unknown>;
  }

  let { adapter, tool, itemId, zen = false, context = new Map() }: Props = $props();

  // svelte-ignore state_referenced_locally
  setContext(CTX.TOOL_ADAPTER, adapter);
  // svelte-ignore state_referenced_locally
  for (const [key, value] of context) setContext(key, value);
</script>

<ToolHost {tool} {itemId} {zen} />
