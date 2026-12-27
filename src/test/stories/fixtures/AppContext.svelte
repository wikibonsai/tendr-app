<script lang="ts">
  /** registers the app's context through initApp, as the layout does, around the story it wraps */
  import type { Snippet } from 'svelte';
  import { get } from 'svelte/store';

  import { initApp } from '$lib/gui/init';
  import type { AppServices } from '$lib/gui/init';
  import type { IpcCountsReader, PlatformAdapter } from '$lib/system/types';
  import { createMockPlatform } from '../../unit/host/mock';

  interface Props {
    /** the host the app runs over; an empty mock vault by default */
    platform?: PlatformAdapter;
    /** the root of the vault open in the app; unset, no vault is open */
    vaultPath?: string;
    children: Snippet;
  }

  let { platform = createMockPlatform([]), vaultPath, children }: Props = $props();

  // a story has no Tauri bindings to count: its IPC reader prints an empty note
  const readIpc: IpcCountsReader = (): (() => string) => (): string => 'ipc {}';
  // initApp registers context, so it runs once during component init
  // svelte-ignore state_referenced_locally
  const app: AppServices = initApp(platform, readIpc);
  // the settings store owns the open vault's path: synth confines reads and writes to it
  // svelte-ignore state_referenced_locally
  if (vaultPath) app.settings.set({ ...(get(app.settings) as Settings), path: vaultPath });
</script>

{@render children()}
