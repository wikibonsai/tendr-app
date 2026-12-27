<script lang="ts" module>
  import type { Loaded } from '$lib/gui/reactive/async-load.svelte';

  /** the surface the harness hands back to the spec via `onapi` */
  export interface AsyncLoadHarnessApi {
    /** the load's state, read live */
    loaded: () => Loaded<string>;
  }
</script>

<script lang="ts">
  /**
   * Test fixture for asyncLoad: the key is a reactive prop, and every load asks the spec's
   * `load` for the key it was started under
   */
  import { asyncLoad } from '$lib/gui/reactive/async-load.svelte';

  interface Props {
    /** the load's key: a change starts a new load */
    loadKey: string;
    load: (key: string) => string | Promise<string>;
    onapi: (api: AsyncLoadHarnessApi) => void;
  }
  let { loadKey, load, onapi }: Props = $props();

  const loaded: Loaded<string> = asyncLoad((): string => loadKey, (): string | Promise<string> => load(loadKey));

  // onapi is a mount callback, invoked once by design
  // svelte-ignore state_referenced_locally
  onapi({ loaded: (): Loaded<string> => loaded });
</script>

<p class="probe">{loaded.status}:{loaded.value ?? ''}:{loaded.error ?? ''}</p>
