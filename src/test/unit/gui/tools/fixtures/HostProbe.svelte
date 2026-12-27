<script lang="ts" module>
  import type { ToolHostCtx } from '$lib/gui/tools/tool-view-state.svelte';

  /** what one mounted probe saw at init, plus a handle to change its state */
  export interface ProbeRecord {
    activeItemId: string | null;
    host: ToolHostCtx | null;
    paneId: string | null;
    saved: Record<string, any>;
    setValue: (value: number) => void;
    destroyed: boolean;
    /** the activeItemId prop as read at destroy (null until destroyed) */
    itemAtDestroy: string | null;
    /** every activeItemId an effect in this instance saw, in order */
    itemsSeen: (string | null)[];
  }

  /** every probe mounted since the last reset, in mount order */
  export const probes: ProbeRecord[] = [];
</script>

<script lang="ts">
  /**
   * A tool component for ToolHost specs: records the host it sees and persists
   * one value under its pane, as Knowtree or Search do.
   */
  import { onDestroy } from 'svelte';
  import { useHost, usePaneId, usePersistedViewState } from '$lib/gui/tools/tool-view-state.svelte';

  interface Props {
    activeItemId: string | null;
  }

  let { activeItemId }: Props = $props();

  const paneId: string | null = usePaneId();
  let value: number = $state(0);
  // a tool without a pane (zen) skips persistence, as the real tools do
  const persisted = paneId ? usePersistedViewState(paneId, () => ({ value })) : null;
  const saved: Record<string, any> = persisted?.saved ?? {};
  value = typeof saved.value === 'number' ? saved.value : 0;

  // svelte-ignore state_referenced_locally
  const record: ProbeRecord = {
    activeItemId,
    host: useHost(),
    paneId,
    saved,
    setValue: (next: number): void => { value = next; },
    destroyed: false,
    itemAtDestroy: null,
    itemsSeen: [],
  };
  $effect((): void => { record.itemsSeen.push(activeItemId); });
  probes.push(record);
  onDestroy((): void => {
    record.destroyed = true;
    record.itemAtDestroy = activeItemId;
  });
</script>

<div class="host-probe">{activeItemId}</div>
