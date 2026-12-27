<!-- Collapsible chevron: right (collapsed) or down (expanded) -->
<script lang='ts'>
  interface Props {
    open?: boolean;
    size?: number;
  }
  let { open = false, size = 8 }: Props = $props();
</script>

{#if open}
  <svg width={size} height={size} viewBox="0 0 10 10"><path d="M1 3l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
{:else}
  <svg width={size} height={size} viewBox="0 0 10 10"><path d="M3 1l4 4-4 4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
{/if}
