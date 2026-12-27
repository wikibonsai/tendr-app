<script lang="ts">
  import { onMount } from 'svelte';
  import { goto } from '$app/navigation';
  import { resolve } from '$app/paths';
  import { getCurrentWindow } from '@tauri-apps/api/window';
  import { LogicalSize } from '@tauri-apps/api/dpi';
  const appWindow = getCurrentWindow();

  import type { StarterEntry, StarterList } from '@wikibonsai/synth-core';

  import { getPlatform, getSynth, getToasts, getVaults, getVaultSwitch } from '$lib/gui/context';
  import { APP_NAME, APP_VERSION, ROUTE_ROOT } from '$lib/const';
  import type { VaultInfo } from '$lib/system/types';

  const platform = getPlatform();
  const synth = getSynth();
  const vaults = getVaults();
  const toasts = getToasts();
  const vaultSwitch: VaultSwitch = getVaultSwitch();
  import Logo from '$lib/gui/components/element/Logo.svelte';
  import VaultPickerView from '$lib/gui/components/widget/vault-picker/VaultPickerView.svelte';
  import { vaultPickerActions } from '$lib/gui/components/widget/vault-picker/actions';
  import type { VaultPickerActions } from '$lib/gui/components/widget/vault-picker/actions';
  import type { VaultSwitch, VaultSwitchEnd } from '$lib/gui/state/vaults';
    import { showAppWindow } from '$lib/host/boot-show';
  import { readLocalStorage, removeLocalStorage } from '$lib/system/local-storage';
  import { log } from '$lib/system/logger';
  import { REVEAL_LABEL } from '$lib/gui/interact/reveal-label';

  // compact, Obsidian-style window for the vault picker; restored to the workspace
  // size when a vault is opened
  const PICKER_SIZE = { w: 680, h: 480 };
  async function sizeWindow(w: number, h: number, center = false): Promise<void> {
    try {
      // Leave any fullscreen / maximized state FIRST — the OS ignores setSize while the
      // window is fullscreen or maximized (e.g. arriving from a fullscreen workspace via
      // Settings › Select Vault). Requires window.setFullscreen + window.unmaximize in
      // the Tauri capabilities (src-tauri/capabilities/default.json).
      await appWindow.setFullscreen(false);
      // macOS animates the fullscreen exit (~0.25s); a setSize fired mid-transition is
      // dropped, so wait it out before resizing.
      await new Promise((resolve) => setTimeout(resolve, 350));
      await appWindow.unmaximize();
      await appWindow.setSize(new LogicalSize(w, h));
      if (center) await appWindow.center();
    } catch (e: unknown) {
      log.scope('vault').warn('picker window sizing failed (window API unavailable or unsupported):', e);
    }
  }

  // an unreadable vault list shows its error in place of the list, never as no vaults
  let loadError: string | null = $state(null);

  onMount(() => {
    // window is created hidden (boot-flicker gate) — reveal now that a route mounted
    showAppWindow();
    void vaults.load().catch((err: unknown): void => {
      loadError = String(err);
      toasts.fail('Could not read the vault list', err);
    });
    sizeWindow(PICKER_SIZE.w, PICKER_SIZE.h, true);
  });

  // per-vault '...' menu (single shared, fixed-positioned so the list can scroll)
  let menuVault: VaultInfo | null = $state(null);
  let menuX: number = $state(0);
  let menuY: number = $state(0);

  // inline rename
  let renamingPath: string | null = $state(null);
  let renameValue: string = $state('');
  let renameInputEl: HTMLInputElement | undefined = $state();

  $effect(() => {
    if (renamingPath && renameInputEl) {
      renameInputEl.focus();
      renameInputEl.select();
    }
  });

  // Cancel at the unsaved-edits question keeps the open vault: its tabs were left for this
  // page (Settings > Select Vault), so go back to them
  async function openVault(path: string): Promise<void> {
    const end: VaultSwitchEnd = await vaultSwitch(path);
    if (end === 'cancel') await goto(resolve(ROUTE_ROOT));
  }

  // vault init (create a new vault): welcome-surface modal, design--init.md.
  // Host plumbing is shared with the workspace vault switcher (vault-picker/actions).
  const picker: VaultPickerActions = vaultPickerActions(platform, synth, vaults, openVault, toasts.fail);
  let isInitOpen: boolean = $state(false);
  let initStarters: StarterEntry[] = $state([]);
  let initStartersReason: string | null = $state(null);
  onMount(() => {
    void picker.loadStarters()
      .then((list: StarterList): void => { initStarters = list.starters; initStartersReason = list.reason; })
      .catch((err: unknown): void => { log.scope('vault').error('could not list starters:', err); });
  });

  function openMenu(event: MouseEvent, vault: VaultInfo) {
    event.stopPropagation();
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    menuX = rect.right;
    menuY = rect.bottom + 4;
    menuVault = vault;
  }
  function closeMenu() { menuVault = null; }

  function startRename(vault: VaultInfo) {
    renamingPath = vault.path;
    renameValue = vault.name;
    closeMenu();
  }
  function confirmRename() {
    if (renamingPath) {
      const path: string = renamingPath;
      const name = renameValue.trim();
      const vault: VaultInfo | undefined = $vaults.find((v: VaultInfo): boolean => v.path === path);
      if (name) {
        void vaults.rename(path, name)
          .catch((err: unknown): void => toasts.fail(`Could not rename "${vault?.name ?? path}"`, err));
      }
    }
    renamingPath = null;
  }
  function cancelRename() { renamingPath = null; }

  async function revealVault(vault: VaultInfo) {
    closeMenu();
    try { await platform.shell.reveal(vault.path); }
    catch (err) { toasts.fail(`Could not reveal "${vault.name}"`, err); }
  }
  async function removeVault(vault: VaultInfo): Promise<void> {
    closeMenu();
    try {
      await vaults.remove(vault.path);
    } catch (err: unknown) {
      toasts.fail(`Could not remove "${vault.name}" from the vault list`, err);
      return;
    }
    // if this was the auto-reopen vault, forget it so the app doesn't relaunch into
    // a vault the user just removed.
    if (readLocalStorage('lastVault') === vault.path) removeLocalStorage('lastVault');
  }
</script>

<div class="vaults-container">
  <div class="vaults-sidebar">
    <div class="sidebar-heading">Vaults</div>
    <ul class="vault-list">
      {#each $vaults as vault (vault.path)}
        <li class="vault-item">
          <!-- svelte-ignore a11y_click_events_have_key_events -->
          <!-- svelte-ignore a11y_no_static_element_interactions -->
          <div class="vault-main" onclick={() => renamingPath !== vault.path && void openVault(vault.path)}>
            {#if renamingPath === vault.path}
              <input
                class="vault-rename"
                bind:this={renameInputEl}
                bind:value={renameValue}
                onclick={(e) => e.stopPropagation()}
                onkeydown={(e) => { if (e.key === 'Enter') confirmRename(); else if (e.key === 'Escape') cancelRename(); }}
                onblur={confirmRename}
              />
            {:else}
              <strong class="vault-name">{vault.name}</strong>
            {/if}
            <span class="vault-path" title={vault.path}>{vault.path}</span>
            {#if vault.error !== null}
              <span class="vault-error">{vault.error}</span>
            {/if}
          </div>
          <button class="icon-btn vault-menu-btn" title="More…" onclick={(e) => openMenu(e, vault)} aria-label="Vault options">
            <svg width="16" height="16" viewBox="0 0 24 24"><path fill="currentColor" d="M12 16a2 2 0 1 1 0 4a2 2 0 0 1 0-4m0-6a2 2 0 1 1 0 4a2 2 0 0 1 0-4m0-6a2 2 0 1 1 0 4a2 2 0 0 1 0-4"/></svg>
          </button>
        </li>
      {/each}
      {#if loadError !== null}
        <li class="vault-empty vault-error">Could not read the vault list: {loadError}</li>
      {:else if $vaults.length === 0}
        <li class="vault-empty">No vaults yet — create or open one.</li>
      {/if}
    </ul>
  </div>

  <div class="vaults-content">
    <div class="vaults-header">
      <Logo size="medium" />
      <h1>{APP_NAME}</h1>
      <h2>v{APP_VERSION}</h2>
    </div>
    <div class="vaults-body">
      <div class="vaults-option">
        <div class="vaults-option-descr">
          <p><strong>Create new vault</strong></p>
          <p>Start a fresh vault, or from a starter.</p>
        </div>
        <button class="create-vault" onclick={() => isInitOpen = true}>Create</button>
      </div>
      <div class="vaults-option">
        <div class="vaults-option-descr">
          <p><strong>Open vault</strong></p>
          <p>Choose an existing folder of Markdown files.</p>
        </div>
        <!-- the host opens its folder dialog and lists the pick; the page never names a path to add -->
        <button class="open-vault" onclick={picker.openPicked}>Open</button>
      </div>
    </div>
  </div>
</div>

{#if menuVault}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="menu-backdrop" onclick={closeMenu}></div>
  <div class="vault-menu" style={`left: ${menuX}px; top: ${menuY}px;`}>
    <button onclick={() => menuVault && startRename(menuVault)}>Rename vault</button>
    <button onclick={() => menuVault && revealVault(menuVault)}>{REVEAL_LABEL}</button>
    <button class="danger" onclick={() => menuVault && void removeVault(menuVault)}>Remove from list</button>
  </div>
{/if}

<!-- VaultPickerView modal — three questions: vault name, location, optional
     starter (RULED 2026-08-31: no config window; fresh inits ride trug
     defaults, starters carry their own configs). -->
<VaultPickerView
  bind:isOpen={isInitOpen}
  starters={initStarters}
  startersReason={initStartersReason}
  pickDirectory={picker.pickDirectory}
  probeTarget={picker.probeTarget}
  oninitfresh={picker.oninitfresh}
  oninitstarter={picker.oninitstarter}
  onopenexisting={picker.onopenexisting}
/>

<style>
  .vaults-container {
    height: 100vh;
    width: 100vw;
    background-color: var(--wb-background-color);
    display: flex;
    font-family: sans-serif;
    color: var(--wb-text-color);
    overflow: hidden;
  }

  /* sidebar (vault list) */

  .vaults-sidebar {
    flex: 0 0 180px;
    /* honor the width: flex items default to min-width:auto, which would grow the
     * sidebar to fit the longest (nowrap) vault path. min-width:0 + overflow makes
     * it respect the 150px basis and clip/scroll long content instead. */
    min-width: 0;
    overflow: hidden;
    /* green (app background) — swapped with the content pane's yellow */
    background-color: var(--wb-background-color);
    border-right: 1px solid var(--wb-accent-color-light);
    display: flex;
    flex-direction: column;
    min-height: 0;
  }

  .sidebar-heading {
    padding: 16px 16px 8px;
    font-size: 0.75rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--wb-accent-text-color);
    flex-shrink: 0;
  }

  .vault-list {
    list-style: none;
    padding: 0 8px 8px;
    margin: 0;
    overflow-y: auto;
    min-height: 0;
    flex: 1;
  }

  .vault-item {
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 6px 6px 6px 8px;
    border-radius: 6px;
  }

  .vault-item:hover {
    background-color: var(--wb-hover-bg);
  }

  .vault-main {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
    cursor: pointer;
  }

  .vault-name {
    font-size: 0.9rem;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  /* long paths scroll horizontally instead of wrapping/clipping */
  .vault-path {
    font-size: 0.72rem;
    color: var(--wb-accent-text-color);
    white-space: nowrap;
    overflow-x: auto;
    scrollbar-width: none;
  }
  .vault-path::-webkit-scrollbar { display: none; }

  /* why a vault cannot open this session, or why the list could not be read */
  .vault-error {
    font-size: 0.72rem;
    color: var(--wb-syntax-error);
  }

  .vault-rename {
    font-size: 0.9rem;
    font-weight: 700;
    background-color: var(--wb-textbox-color);
    color: var(--wb-text-color);
    border: 1px solid var(--wb-hover-color);
    border-radius: 4px;
    padding: 1px 4px;
    width: 100%;
  }

  /* size only — the .icon-btn skin is app-level (app.css) */
  .vault-menu-btn {
    flex-shrink: 0;
    width: 24px;
    height: 24px;
  }

  .vault-empty {
    padding: 8px;
    font-size: 0.8rem;
    color: var(--wb-accent-text-color);
    font-style: italic;
  }

  /* '...' dropdown menu */

  .menu-backdrop {
    position: fixed;
    inset: 0;
    z-index: var(--z-popover);
  }

  .vault-menu {
    position: fixed;
    z-index: var(--z-popover);   /* later in DOM than the backdrop, so it stacks above */
    transform: translateX(-100%);
    min-width: 160px;
    background-color: var(--wb-background-color);
    border: 1px solid var(--wb-accent-color-light);
    border-radius: 6px;
    box-shadow: 0 6px 20px rgba(0, 0, 0, 0.25);
    padding: 4px;
    display: flex;
    flex-direction: column;
  }

  .vault-menu button {
    all: unset;
    padding: 7px 10px;
    font-size: 0.8rem;
    color: var(--wb-text-color);
    border-radius: 4px;
    cursor: pointer;
  }
  .vault-menu button:hover {
    background-color: var(--wb-hover-bg);
  }
  .vault-menu button.danger {
    color: var(--wb-syntax-error);
  }

  /* content pane */

  .vaults-content {
    flex: 1;
    padding: 1.25rem;
    display: flex;
    flex-direction: column;
    min-width: 0;
    /* yellow (editor content surface) — swapped with the sidebar's green */
    background-color: var(--wb-editor-content-bg);
  }

  .vaults-header {
    /* fill the space above the buttons and center the logo within it */
    flex: 1;
    padding: 0.25rem;
    text-align: center;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
  }

  .vaults-header h1 {
    margin: 0.3rem 0 0.1rem;
    font-size: 1.4rem;
    font-weight: bold;
  }

  .vaults-header h2 {
    margin: 0;
    font-size: 0.8rem;
    font-weight: normal;
    color: var(--wb-accent-text-color);
  }

  .vaults-body {
    padding: 0.75rem 0.25rem 0;
  }

  .vaults-option {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    padding: 0.5rem 0.25rem;
    margin-bottom: 0.5rem;
  }

  .vaults-option-descr p {
    margin: 0.1rem 0;
    font-size: 0.85rem;
  }

  /* buttons */

  button.create-vault,
  button.open-vault {
    height: 2.1rem;
    width: 5rem;
    flex-shrink: 0;
    padding: 0.4rem 0.8rem;
    border: none;
    border-radius: 4px;
    cursor: pointer;
  }

  .create-vault {
    /* brand accent — creating a vault is THE main action; matches the modal's
       Create button (.init-cta also rides --wb-accent). --wb-accent-fg keeps the
       label legible on the light gold/cream accents (day-garden/dark-forest). */
    background-color: var(--wb-accent);
    color: var(--wb-accent-fg);
  }

  .open-vault {
    background-color: var(--wb-accent-color-dark);
    /* NOT --wb-accent-fg: accent-color-dark's light/dark polarity is the inverse of
       the accent's (near-black in dark-forest), so accent-fg's dark ink would vanish.
       --wb-text-color contrasts this surface in every theme. */
    color: var(--wb-text-color);
  }
</style>
