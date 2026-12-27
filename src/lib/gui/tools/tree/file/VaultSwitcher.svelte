<script lang="ts">
  // The caret before the file-tree vault root: opens a dropdown of the OTHER vaults
  // (switch to one) plus "Create new vault" (design: quick vault switch without the
  // round-trip through the vault manager). The menu MODEL is buildVaultMenu (unit-tested);
  // this shell owns open/position state and the create-vault modal; a pick opens through the
  // app's vault switch (state/vaults.ts).
  import type * as synthesis from '@wikibonsai/synth-core';
  import { getSettings, getVaults, getVaultSwitch, getPlatform, getSynth, getToasts } from '$lib/gui/context';
  import type { SettingsStore, VaultsStore } from '$lib/gui/context';
  import type { VaultSwitch } from '$lib/gui/state/vaults';
  import type { PlatformAdapter } from '$lib/system/types';
  import type { ToastController } from '$lib/gui/interact/toast';
  import type { VaultInfo } from '$lib/system/types';
  import VaultPickerView from '$lib/gui/components/widget/vault-picker/VaultPickerView.svelte';
  import { vaultPickerActions } from '$lib/gui/components/widget/vault-picker/actions';
  import type { VaultPickerActions } from '$lib/gui/components/widget/vault-picker/actions';
  import ContextMenu from '$lib/gui/components/widget/ContextMenu.svelte';
  import type { MenuEntry } from '$lib/gui/components/widget/ContextMenu.svelte';
  import Caret from '$lib/gui/components/element/Caret.svelte';
  import { buildVaultMenu } from './vault-menu';
  import { log } from '$lib/system/logger';

  // context is wired at the app layout root
  const settings: SettingsStore = getSettings();
  const vaults: VaultsStore = getVaults();
  const vaultSwitch: VaultSwitch = getVaultSwitch();
  const platform: PlatformAdapter = getPlatform();
  const synth: synthesis.Synth = getSynth();
  const toasts: ToastController = getToasts();

  let vaultList: VaultInfo[] = $state([]);
  let currentPath: string = $state('');
  $effect(() => {
    const offVaults: () => void = vaults.subscribe((v: VaultInfo[]): void => { vaultList = v; });
    const offSettings: () => void = settings.subscribe((s: Settings): void => { currentPath = s.path; });
    return (): void => { offVaults(); offSettings(); };
  });

  let open: boolean = $state(false);
  let menuX: number = $state(0);
  let menuY: number = $state(0);
  // the trigger wrapper — handed to ContextMenu as its anchor so a re-click on the caret
  // closes the menu (the click isn't treated as "outside") instead of close-then-reopen.
  let anchorEl: HTMLElement | undefined = $state();

  // the app's vault switch asks, flushes, remembers the vault and reloads into it
  function switchVault(path: string): void {
    void vaultSwitch(path);
  }

  // create-vault modal in place (shared host plumbing with the vault manager page);
  // a created vault opens through switchVault
  const picker: VaultPickerActions = vaultPickerActions(platform, synth, vaults, switchVault, toasts.fail);
  let pickerOpen: boolean = $state(false);
  let starters: synthesis.StarterEntry[] = $state([]);
  let startersReason: string | null = $state(null);

  function createVault(): void {
    pickerOpen = true;
    void picker.loadStarters()
      .then((list: synthesis.StarterList): void => { starters = list.starters; startersReason = list.reason; })
      .catch((err: unknown): void => { log.scope('vault').error('could not list starters:', err); });
  }

  const items: MenuEntry[] = $derived(
    buildVaultMenu(vaultList, currentPath, { onswitch: switchVault, oncreate: createVault }),
  );

  function toggle(event: MouseEvent): void {
    // the caret lives INSIDE the root cell — stop the click selecting the vault root
    event.stopPropagation();
    const rect: DOMRect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    menuX = rect.left;
    menuY = rect.bottom + 4;
    open = !open;
    // the host's fresh list: a vault whose folder or marker is gone shows disabled
    if (open) {
      void vaults.load().catch((err: unknown): void => toasts.fail('Could not read the vault list', err));
    }
  }
</script>

<span class="vault-caret-anchor" bind:this={anchorEl}>
  <Caret open={open} label="Switch vault" onclick={toggle} />
</span>
<ContextMenu {open} x={menuX} y={menuY} {items} anchor={anchorEl} onclose={() => (open = false)} />
<VaultPickerView
  bind:isOpen={pickerOpen}
  {starters}
  {startersReason}
  pickDirectory={picker.pickDirectory}
  probeTarget={picker.probeTarget}
  oninitfresh={picker.oninitfresh}
  oninitstarter={picker.oninitstarter}
  onopenexisting={picker.onopenexisting}
/>

<style>
  .vault-caret-anchor { display: inline-flex; }
</style>
