<script lang="ts" module>
  import type * as synthesis from '@wikibonsai/synth-core';

  import type { ConfigDraftDeps, ConfigStatus } from '$lib/gui/components/widget/settings/config/draft.svelte';

  /** the surface the harness hands back to the spec via `onapi`. */
  export interface ConfigDraftHarnessApi {
    status: () => ConfigStatus;
    dirty: () => boolean;
    config: () => synthesis.ConfigObj;
    format: () => synthesis.ConfigFmt;
    load: () => Promise<void>;
    save: () => Promise<void>;
    /** mutate the draft config in place (as a child settings panel would) → goes dirty. */
    mutate: (key: string, value: unknown) => void;
  }
</script>

<script lang="ts">
  import { createConfigDraft } from '$lib/gui/components/widget/settings/config/draft.svelte';

  interface Props {
    onapi: (api: ConfigDraftHarnessApi) => void;
    deps: ConfigDraftDeps;
    /** when set, the harness runs the draft's autosave with this debounce (as SettingsModal does). */
    autosaveMs?: number;
  }
  let { onapi, deps, autosaveMs }: Props = $props();

  // the harness reads its props once at init, as the host does
  // svelte-ignore state_referenced_locally
  const draft = createConfigDraft(deps);
  // svelte-ignore state_referenced_locally
  if (autosaveMs !== undefined) draft.autosave(autosaveMs);

  // onapi is a mount callback, invoked once by design
  // svelte-ignore state_referenced_locally
  onapi({
    status: (): ConfigStatus => draft.status,
    dirty: (): boolean => draft.dirty,
    config: (): synthesis.ConfigObj => draft.config,
    format: (): synthesis.ConfigFmt => draft.format,
    load: (): Promise<void> => draft.load(),
    save: (): Promise<void> => draft.save(),
    mutate: (key: string, value: unknown): void => { (draft.config as Record<string, unknown>)[key] = value; },
  });
</script>
