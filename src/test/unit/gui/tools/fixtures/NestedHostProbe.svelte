<script lang="ts">
  /**
   * A tool component that embeds another tool, the one supported way: through
   * its own ToolHost. The embedded tool is the registry's 'Inner'.
   */
  import { getToolAdapter } from '$lib/gui/context';
  import ToolHost from '$lib/gui/tools/ToolHost.svelte';
  import type { Tool } from '$lib/gui/tools/tool-contract';

  interface Props {
    activeItemId: string | null;
  }

  let { activeItemId }: Props = $props();

  const inner: Tool | undefined = getToolAdapter().get('Inner');
  if (!inner) throw new Error('NestedHostProbe: no Inner tool registered');
  const innerTool: Tool = inner;
</script>

<ToolHost tool={innerTool} itemId={activeItemId ? `${activeItemId}:inner` : null} />
