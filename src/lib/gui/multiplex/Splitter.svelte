<script lang='ts'>
  import Splitter from './Splitter.svelte';
  import { Splitpanes, Pane } from 'svelte-splitpanes';
  import type { IPaneSizingEvent } from 'svelte-splitpanes';
  import { getMultiplex } from '$lib/gui/context';

  const multiplex = getMultiplex();
  import View from './view/View.svelte';
  import { log } from '$lib/system/logger';

  interface Props {
    node: MultiplexNode;
    /* multiplex.css theme — threaded through nested splitters so every level
       carries its real theme class (the old 'editor-theme' default was a
       phantom no stylesheet defined; nesting only worked via descendant rules) */
    theme?: 'main-theme' | 'sidebar-theme';
  }

  let { node, theme = 'main-theme' }: Props = $props();

  function handleResize({ detail }: CustomEvent<IPaneSizingEvent[]>): void {
    const newSizes: number[] = detail.map((data: IPaneSizingEvent): number => data.size);
    if (newSizes.length !== node.children.length) {
      log.scope('multiplex').warn('inconsistent number of children and number of new sizes');
    } else {
      node.children.forEach((child, index) => {
        multiplex.updateNodeFlexRatio(child.id, newSizes[index]);
      });
    }
  }
</script>

<Splitpanes theme={theme}
            horizontal={node.splitDirection === 'horizontal'}
            on:resized={(event) => handleResize(event)}>
  {#each node.children as childNode (childNode.id)}
    {#if childNode.type === 'split'}
      <Pane>
        <Splitter node={childNode} theme={theme}/>
      </Pane>
    {:else}
      <Pane bind:size={() => childNode.flexRatio, (v) => (childNode.flexRatio = v)}>
        <View node={childNode} />
      </Pane>
    {/if}
  {/each}
</Splitpanes>
