<script lang="ts" module>
  export interface FocusRunnerHarnessApi {
    /** bump the token so FocusRunner tries to play a sweep. */
    bumpToken: () => void;
    /** flip the focusRunner setting on the provided context store. */
    setEnabled: (on: boolean) => void;
  }
</script>

<script lang="ts">
  import { setContext } from 'svelte';
  import { writable, type Writable } from 'svelte/store';
  import { CTX } from '$lib/gui/context';
  import FocusRunner from '$lib/gui/components/element/FocusRunner.svelte';

  interface Props {
    onapi: (api: FocusRunnerHarnessApi) => void;
    initialEnabled?: boolean;
  }
  let { onapi, initialEnabled = true }: Props = $props();

  // a mount harness seeds from the initial props
  // svelte-ignore state_referenced_locally
  const settings: Writable<{ focusRunner: boolean }> = writable({ focusRunner: initialEnabled });
  setContext(CTX.SETTINGS, settings);

  let token: number = $state(0);

  // onapi is a mount callback, invoked once
  // svelte-ignore state_referenced_locally
  onapi({
    bumpToken: (): void => { token += 1; },
    setEnabled: (on: boolean): void => { settings.set({ focusRunner: on }); },
  });
</script>

<FocusRunner {token} />
