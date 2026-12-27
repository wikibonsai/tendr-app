<script lang="ts">
  /** A fixture tool whose whole view is one wikilink to the item it shows. */
  import WikiLink from '$lib/gui/components/element/WikiLink.svelte';

  interface Props {
    activeItemId: string;
  }

  let { activeItemId }: Props = $props();
</script>

<WikiLink filename={activeItemId}>{activeItemId}</WikiLink>
