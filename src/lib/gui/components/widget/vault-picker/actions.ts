/**
 * the host side of the VaultPickerView modal ("Create a new vault"): location picker, target
 * probe, starters, init (fresh or from a starter), open-existing. One module for both callers (the
 * vault manager page and the workspace vault switcher); each supplies only `openVault`,
 * how a ready vault gets opened. The host picks the location in its own dialog, and a new
 * vault is the named folder inside it. The webview holds no grant in the location, so the host
 * probes the target. Init and open-existing list that folder first, so init writes inside a
 * granted folder; a failed init takes a newly listed vault off the list again. Init rejections
 * propagate so the modal's error row shows them. The vault manager page's Open lists the folder
 * picked in the host's dialog the same way and gives it synth's fresh-init marker when it has
 * none, as picking it is the user's choice to make it a vault; opening a listed vault never
 * creates one
 */
import { get } from 'svelte/store';

import { twine } from '@wikibonsai/synth-core';
import type * as synthesis from '@wikibonsai/synth-core';

import type { PlatformAdapter, VaultInfo, VaultTarget } from '$lib/system/types';
import type { VaultsStore } from '$lib/gui/context';
import type { TargetProbe, VaultPickerAnswers } from './form';
import { log } from '$lib/system/logger';

const vlog = log.scope('vault');

function message(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** the new vault's folder name: the modal's target is <location>/<name> */
function targetName(path: string): string {
  const name: string | undefined = twine.basename(path);
  if (!name) { throw new Error(`no folder name in "${path}"`); }
  return name;
}

export interface VaultPickerActions {
  /** starters for the modal's select, with why they are the bundled copies when the registry is not live */
  loadStarters: () => Promise<synthesis.StarterList>;
  pickDirectory: () => Promise<string | null>;
  probeTarget: (path: string) => Promise<TargetProbe>;
  oninitfresh: (answers: VaultPickerAnswers, path: string) => Promise<void>;
  oninitstarter: (starter: string, path: string) => Promise<void>;
  /** a failure tells the user: the modal closes without waiting */
  onopenexisting: (path: string) => Promise<void>;
  /** list the folder picked in the host's dialog, init its marker when it has none, then open it; a failure tells the user */
  openPicked: () => Promise<void>;
}

export function vaultPickerActions(
  platform: PlatformAdapter,
  synth: synthesis.Synth,
  vaults: VaultsStore,
  openVault: (path: string) => void,
  fail: (title: string, error: unknown) => void,
): VaultPickerActions {
  // no live registry: the remote may be an OLDER layout than this build understands,
  // so the init must come from the bundled starters too, never network
  let registryLive: boolean = false;

  async function loadStarters(): Promise<synthesis.StarterList> {
    const list: synthesis.StarterList = await synth.starters();
    registryLive = list.live;
    return list;
  }

  // parent dir for the LOCATION row; the modal's name field names the new dir
  async function pickDirectory(): Promise<string | null> {
    try {
      return await platform.vaults.pickLocation();
    } catch (err: unknown) {
      fail('Could not open the folder picker', err);
      return null;
    }
  }

  // the host joins the name to the location it picked and looks there
  async function probeTarget(path: string): Promise<TargetProbe> {
    try {
      const target: VaultTarget = await platform.vaults.probeInLocation(targetName(path));
      return { exists: target.exists, nonEmpty: target.nonEmpty, isVault: target.isVault, error: null };
    } catch (err: unknown) {
      // no toast: the modal re-probes on every keystroke; the error shows in the modal. A
      // folder whose state is unknown may hold files, so the user must confirm the overwrite
      vlog.error(`could not probe ${path}:`, err);
      return { exists: true, nonEmpty: true, isVault: false, error: message(err) };
    }
  }

  // the host joins the name to the location it picked
  async function onopenexisting(path: string): Promise<void> {
    try {
      const vault: VaultInfo = await vaults.addInLocation(targetName(path));
      openVault(vault.path);
    } catch (err: unknown) {
      fail('Could not add the vault', err);
    }
  }

  // list a vault through `list`, init it, then open it; a failed init unlists a vault this call
  // listed, and a cancelled list does nothing
  async function initVault(list: () => Promise<VaultInfo | null>, init: (vaultPath: string) => Promise<void>): Promise<void> {
    await vaults.load();
    const listedBefore: Set<string> = new Set(get(vaults).map((v: VaultInfo): string => v.path));
    const vault: VaultInfo | null = await list();
    if (!vault) return;
    try {
      await init(vault.path);
    } catch (err: unknown) {
      if (!listedBefore.has(vault.path)) {
        await vaults.remove(vault.path)
          .catch((removeErr: unknown): void => fail(`Could not remove "${vault.name}" from the vault list`, removeErr));
      }
      throw err;
    }
    openVault(vault.path);
  }

  // fresh init: the bare .tendr/ marker only; answers unused
  async function oninitfresh(_answers: VaultPickerAnswers, path: string): Promise<void> {
    await initVault((): Promise<VaultInfo> => vaults.addInLocation(targetName(path)), async (vaultPath: string): Promise<void> => {
      await synth.cmd.init(vaultPath);
    });
  }

  async function oninitstarter(starter: string, path: string): Promise<void> {
    await initVault((): Promise<VaultInfo> => vaults.addInLocation(targetName(path)), async (vaultPath: string): Promise<void> => {
      await synth.cmd.init(vaultPath, { starter, offline: !registryLive });
    });
  }

  // a picked folder that is already a vault opens as it is; any other gets the fresh-init marker
  async function openPicked(): Promise<void> {
    try {
      await initVault((): Promise<VaultInfo | null> => vaults.pick(), async (vaultPath: string): Promise<void> => {
        if (!(await synth.isVaultMarker(vaultPath))) { await synth.cmd.init(vaultPath); }
      });
    } catch (err: unknown) {
      fail('Could not add the vault', err);
    }
  }

  return { loadStarters, pickDirectory, probeTarget, oninitfresh, oninitstarter, onopenexisting, openPicked };
}
