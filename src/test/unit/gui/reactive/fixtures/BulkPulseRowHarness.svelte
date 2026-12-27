<script lang="ts" module>
  /** the surface the harness hands back to the spec via `onapi`. */
  export interface BulkPulseRowHarnessApi {
    /** the row's current expand state. */
    expanded: () => boolean;
    /** invoke the manual toggle. */
    toggle: () => void;
  }
</script>

<script lang="ts">
  import { useBulkPulseRow } from '$lib/gui/reactive/bulk-pulse.svelte';

  interface Props {
    bulkSeq: number;
    bulkMode: 'expand' | 'collapse';
    expandable: boolean;
    initialExpanded?: boolean;
    /** rowToggle.set spy — omit to model a non-persisting pane (null rowToggle). */
    onpersist?: (expanded: boolean) => void;
    onapi: (api: BulkPulseRowHarnessApi) => void;
  }
  let { bulkSeq, bulkMode, expandable, initialExpanded = false, onpersist, onapi }: Props = $props();

  // a mount harness seeds from the initial prop
  // svelte-ignore state_referenced_locally
  let expanded: boolean = $state(initialExpanded);

  // onpersist is wired once at mount
  // svelte-ignore state_referenced_locally
  const row = useBulkPulseRow({
    bulkSeq: (): number => bulkSeq,
    bulkMode: (): 'expand' | 'collapse' => bulkMode,
    expandable: (): boolean => expandable,
    expanded: (): boolean => expanded,
    setExpanded: (v: boolean): void => { expanded = v; },
    rowToggle: onpersist ? { set: onpersist } : null,
  });

  // onapi is a mount callback, invoked once by design
  // svelte-ignore state_referenced_locally
  onapi({
    expanded: (): boolean => expanded,
    toggle: (): void => row.toggle(),
  });
</script>
