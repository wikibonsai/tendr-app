<script lang="ts" module>
  import type { TabMode } from '$lib/gui/tools/editor/util/tab-mode.svelte';

  /** the tab mode of every probe mounted since the last reset, in mount order */
  export const tabModes: TabMode[] = [];
</script>

<script lang="ts">
  /** A tool component for tab-mode specs: one Editor-like tab mode per mount. */
  import { useTabMode } from '$lib/gui/tools/editor/util/tab-mode.svelte';

  interface Props {
    activeItemId: string | null;
  }

  let { activeItemId }: Props = $props();

  const tabMode: TabMode = useTabMode();
  tabModes.push(tabMode);
</script>

<div class="tab-mode-probe">{activeItemId}: {tabMode.choice ?? 'default'}</div>
