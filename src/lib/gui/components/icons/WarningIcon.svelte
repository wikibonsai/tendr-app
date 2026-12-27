<!-- warning triangle: the sigil the tree status badges and their popovers carry, in currentColor -->
<script lang='ts'>
  interface Props {
    size?: number;
  }
  let { size = 11 }: Props = $props();
</script>

<svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
  <path d="M8 1.5 15 14.5H1Z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>
  <line x1="8" y1="6" x2="8" y2="9.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
  <circle cx="8" cy="12" r="1" fill="currentColor"/>
</svg>
