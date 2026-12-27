<script lang="ts">
  import { Splitpanes, Pane } from 'svelte-splitpanes';
  import Splitter from './Splitter.svelte';
  import View from './view/View.svelte';

  interface Props {
    node: MultiplexNode;
  }

  let { node }: Props = $props();
</script>

<Splitpanes theme="main-theme"
            horizontal={node.splitDirection === 'horizontal'}>
  {#each node.children as childNode (childNode.id)}
    <Pane>
      {#if childNode.type === 'split'}
        <Splitter node={childNode} theme="main-theme" />
      {:else}
        <View node={childNode} />
      {/if}
    </Pane>
  {/each}
</Splitpanes>
