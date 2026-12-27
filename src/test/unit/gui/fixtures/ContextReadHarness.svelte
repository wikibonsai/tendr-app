<script lang="ts">
  /** calls one context getter during component init, the way components read their context */

  interface Props {
    read: () => unknown;
    onread: (entry: unknown) => void;
  }

  let { read, onread }: Props = $props();

  // svelte-ignore state_referenced_locally
  onread(read());
</script>
