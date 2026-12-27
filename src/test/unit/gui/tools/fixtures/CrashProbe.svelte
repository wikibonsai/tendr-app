<script lang="ts">
  /** A tool component that throws during init for items named `crash-*`, to
   *  force the host's crash card; any other item renders. */
  interface Props {
    activeItemId: string | null;
  }

  let { activeItemId }: Props = $props();

  // svelte-ignore state_referenced_locally
  if (activeItemId?.startsWith('crash-')) throw new Error(`crash probe failed for ${activeItemId}`);
</script>

<div class="crash-probe">{activeItemId} rendered</div>
