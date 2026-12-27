<script lang='ts'>
  // ForeRefs context: outgoing references in the current file.
  import ContextRefs from './ContextRefs.svelte';
  interface Props { activeItemId: string; }
  let { activeItemId }: Props = $props();
</script>

<ContextRefs {activeItemId} lens="fore" />
