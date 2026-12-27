<script lang="ts">
  /** mounts one StatusBadge around a line of text, so a spec can drive the badge and its popover */
  import StatusBadge from '$lib/gui/tools/tree/StatusBadge.svelte';

  interface Props {
    name: string;
    kind: 'error' | 'warn';
    count: number | null;
    label: string;
    body: string;
    open?: boolean;
  }
  let { name, kind, count, label, body, open = $bindable(false) }: Props = $props();
</script>

<StatusBadge {name} {kind} {count} {label} bind:open>
  <p class="body">{body}</p>
  <button type="button" class="inside">inside</button>
</StatusBadge>
<button type="button" class="outside">outside</button>
