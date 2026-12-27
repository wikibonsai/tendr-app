<script lang='ts'>
  // BackRefs context: incoming references + unlinked mentions.
  import ContextRefs from './ContextRefs.svelte';
  interface Props { activeItemId: string; }
  let { activeItemId }: Props = $props();
</script>

<ContextRefs {activeItemId} lens="back" />
