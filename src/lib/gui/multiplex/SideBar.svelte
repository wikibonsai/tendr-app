<script lang="ts">
  import { Splitpanes, Pane } from 'svelte-splitpanes';
  import Splitter from './Splitter.svelte';
  import View from './view/View.svelte';

  interface Props {
    node: MultiplexNode;
  }

  let { node }: Props = $props();
</script>

<Splitpanes theme="sidebar-theme"
            horizontal={node.splitDirection === 'horizontal'}>
  {#each node.children as childNode (childNode.id)}
    <Pane>
      {#if childNode.type === 'split'}
        <Splitter theme="sidebar-theme" node={childNode} />
      {:else}
        <div class="sidebar-content island hide-scrollbar">
          <View node={childNode} />
        </div>
      {/if}
    </Pane>
  {:else}
    <!-- ensure theming gets applied when sidebar is empty -->
    <Pane></Pane>
  {/each}
</Splitpanes>

<style>
  .sidebar-content {
    height: 100%;
    background-color: var(--wb-background-color);
    /* allow vertical scroll if sidebar content needs to */
    overflow-y: auto;
  }
</style>
