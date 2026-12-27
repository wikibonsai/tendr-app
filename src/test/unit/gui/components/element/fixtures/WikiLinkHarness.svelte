<script lang="ts">
  /**
   * Mounts one WikiLink the way a view renders it: inside a tool mounted by
   * ToolHost (the host names the view), or outside any host (viewType null).
   */
  import { setContext } from 'svelte';
  import { CTX } from '$lib/gui/context';
  import WikiLink from '$lib/gui/components/element/WikiLink.svelte';
  import ToolHost from '$lib/gui/tools/ToolHost.svelte';
  import { IN_HOVER_PREVIEW } from '$lib/gui/interact/hover';
  import { createToolAdapter, type ToolAdapter } from '$lib/gui/tools/tool-adapter';
  import type { Tool } from '$lib/gui/tools/tool-contract';
  import WikiLinkTool from './WikiLinkTool.svelte';

  interface Props {
    viewType: string | null;
    filename: string;
    inHoverPreview?: boolean;
  }

  let { viewType, filename, inHoverPreview = false }: Props = $props();

  // svelte-ignore state_referenced_locally
  const tool: Tool | null = viewType === null
    ? null
    : { id: viewType, title: viewType, tag: 'wikilink-view', icon: '', component: WikiLinkTool };
  const adapter: ToolAdapter = createToolAdapter();
  if (tool) adapter.register(tool);
  setContext(CTX.TOOL_ADAPTER, adapter);
  // svelte-ignore state_referenced_locally
  if (inHoverPreview) setContext(IN_HOVER_PREVIEW, true);
</script>

{#if tool}
  <ToolHost {tool} itemId={filename} />
{:else}
  <WikiLink {filename}>{filename}</WikiLink>
{/if}
