import { get, writable } from 'svelte/store';

import { CONFIG_DIR } from '$lib/const';
import type { PlatformAdapter, VaultInfo, VaultRegistryAdapter } from '$lib/system/types';
import { writeLocalStorage } from '$lib/system/local-storage';
import { log } from '$lib/system/logger';

const vlog = log.scope('vault');


/**
 * the vault list, mirrored from the host's vault registry. Every change goes through
 * the registry, then the store lists again, so it holds what the registry saved.
 * Path is a vault's identity (it keys the vault list's {#each}); the registry keeps
 * one entry per path
 */
export function createVaultsStore(registry: VaultRegistryAdapter) {
  const { subscribe, set } = writable<VaultInfo[]>([]);

  async function load(): Promise<void> {
    set(await registry.list());
  }

  /** the host opens its folder dialog and lists the pick; null when the user cancels */
  async function pick(): Promise<VaultInfo | null> {
    const picked: VaultInfo | null = await registry.pick();
    if (picked) { await load(); }
    return picked;
  }

  /** list the folder `name` inside the location the host last picked */
  async function addInLocation(name: string): Promise<VaultInfo> {
    const added: VaultInfo = await registry.addInLocation(name);
    await load();
    return added;
  }

  async function remove(path: string): Promise<void> {
    await registry.remove(path);
    await load();
  }

  async function rename(path: string, name: string): Promise<void> {
    await registry.rename(path, name);
    await load();
  }

  return {
    // store
    subscribe,
    // functions
    load,
    pick,
    addInLocation,
    remove,
    rename,
  };

}

/**
 * why the listed vault at `path` cannot open now, from a fresh read of the host's list, so a
 * folder or `.tendr` marker deleted since the last read shows; null when it can open. Every
 * open of a listed vault asks this first: boot, the vault page and the workspace vault
 * switcher. Rejects when the list cannot be read
 */
export async function vaultRefusal(path: string, vaults: ReturnType<typeof createVaultsStore>): Promise<string | null> {
  await vaults.load();
  const listed: VaultInfo | undefined = get(vaults).find((v: VaultInfo): boolean => v.path === path);
  if (!listed) return 'the vault list does not hold it';
  return listed.error;
}

/**
 * whether the workspace opens `path` (at boot, the last vault): only when the host lists it
 * and can open it this session. Otherwise the vault page opens, which lists the vaults with
 * each reason and shows a vault list that cannot be read, so here the reason is only logged
 */
export async function canOpenVault(path: string, vaults: ReturnType<typeof createVaultsStore>): Promise<boolean> {
  let refusal: string | null;
  try {
    refusal = await vaultRefusal(path, vaults);
  } catch (err: unknown) {
    vlog.warn(`not opening ${path}: could not read the vault list:`, err);
    return false;
  }
  if (refusal !== null) {
    vlog.info(`not opening ${path}: ${refusal}`);
    return false;
  }
  return true;
}

/** what the vault switch reads and runs; initApp wires the app's services */
export interface VaultSwitchDeps {
  /** the vault list, read fresh before each switch */
  vaults: ReturnType<typeof createVaultsStore>;
  /** asks about each open tab's unsaved edits (close-tab.ts): false when the user cancels; rejects when a copy cannot land */
  closeTabs: () => Promise<boolean>;
  /** writes every dirty buffer to disk */
  flush: () => Promise<void>;
  /** writes the open vault's documents.json, so what the question left reaches disk before the reload */
  persistDocuments: () => Promise<void>;
  /** loads the workspace route as a new page */
  reload: () => void;
  /** tells the user why the switch stopped */
  fail: (title: string, error: unknown) => void;
}

/** how a switch ended: the page reloads into the vault, the user cancelled at the unsaved-edits question, or a failure told the user */
export type VaultSwitchEnd = 'reload' | 'cancel' | 'fail';

/** switch the app to the listed vault at `path`; never rejects, as each failure tells the user */
export type VaultSwitch = (path: string) => Promise<VaultSwitchEnd>;

/**
 * the one way the app opens another vault: the workspace vault switcher and the vault page both
 * call it. The host's fresh list refuses a vault whose folder or marker is gone, then each open
 * tab's unsaved edits ask, dirty buffers flush, documents.json takes what the answers left (a
 * discard reaches disk here: the session's debounced save cannot run past the reload), lastVault
 * remembers the target, and the page reloads into the workspace, whose settings store seeds the
 * vault from lastVault. A reload gives the vault fresh state, and app.html paints the remembered
 * theme before the app runs (theme-paint.ts). A failure before the reload tells the user and
 * switches nothing; a reload that throws tells the user, and lastVault opens on the next launch
 */
export function createVaultSwitch(deps: VaultSwitchDeps): VaultSwitch {
  return async (path: string): Promise<VaultSwitchEnd> => {
    let refusal: string | null;
    try {
      refusal = await vaultRefusal(path, deps.vaults);
    } catch (err: unknown) {
      deps.fail('Could not read the vault list', err);
      return 'fail';
    }
    if (refusal !== null) {
      const name: string = get(deps.vaults).find((v: VaultInfo): boolean => v.path === path)?.name || path;
      deps.fail(`Cannot open "${name}"`, refusal);
      return 'fail';
    }
    let close: boolean;
    try {
      close = await deps.closeTabs();
    } catch (err: unknown) {
      deps.fail('Could not save the copy', err);
      return 'fail';
    }
    if (!close) return 'cancel';
    try {
      await deps.flush();
    } catch (err: unknown) {
      deps.fail('Could not save before switching vaults', err);
      return 'fail';
    }
    try {
      await deps.persistDocuments();
    } catch (err: unknown) {
      deps.fail('Could not save the open tabs before switching vaults', err);
      return 'fail';
    }
    writeLocalStorage('lastVault', path);
    try {
      deps.reload();
    } catch (err: unknown) {
      deps.fail('Could not reload into the vault', err);
      return 'fail';
    }
    return 'reload';
  };
}

/**
 * the open vault's config folder, `<vault>/.tendr`, checked on disk. Opening never creates a
 * vault or its marker, so a missing folder or marker rejects, naming the path
 */
export async function vaultConfigDir(platform: PlatformAdapter, vaultPath: string): Promise<string> {
  if (!(await platform.fs.exists(vaultPath))) {
    throw new Error(`missing: ${vaultPath} does not exist`);
  }
  const configPath: string = await platform.path.join(vaultPath, CONFIG_DIR);
  if (!(await platform.fs.exists(configPath))) {
    throw new Error(`missing: ${vaultPath} has no ${CONFIG_DIR} folder, so it is not a vault`);
  }
  return configPath;
}

// Instance created by store/index.ts — do not instantiate here
