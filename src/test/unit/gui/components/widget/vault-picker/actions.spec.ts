import { describe, it, expect, vi, afterEach } from 'vitest';
import { writable } from 'svelte/store';
import type { Writable } from 'svelte/store';

import type * as synthesis from '@wikibonsai/synth-core';

import { vaultPickerActions } from '$lib/gui/components/widget/vault-picker/actions';
import type { VaultPickerActions } from '$lib/gui/components/widget/vault-picker/actions';
import { defaultAnswers } from '$lib/gui/components/widget/vault-picker/form';
import type { PlatformAdapter, VaultInfo, VaultTarget } from '$lib/system/types';
import type { VaultsStore } from '$lib/gui/context';
import { logged } from '../../../../fixtures/logged';

/**
 * the host side of the "Create a new vault" modal (VaultPickerView): location picker,
 * target probe, starters, init (fresh or from a starter), open-existing. ONE module shared by the
 * vault manager page and the workspace vault switcher; each caller only supplies
 * how a vault gets opened. The host picks the location in its own dialog, and a new
 * vault is the named folder inside it: it joins the vault list before init, so init
 * runs inside a granted folder, and leaves the list again when init fails
 */

const STARTERS: synthesis.StarterEntry[] = [
  { name: 'minima', description: 'a small starter' } as synthesis.StarterEntry,
];

function mocks(listed: VaultInfo[] = []) {
  const platform = {
    vaults: {
      pickLocation: vi.fn().mockResolvedValue('/vaults'),
      probeInLocation: vi.fn(async (_name: string): Promise<VaultTarget> => ({ exists: false, nonEmpty: false, isVault: false })),
    },
  };
  const synth = {
    starters: vi.fn().mockResolvedValue({ live: true, starters: STARTERS }),
    cmd: { init: vi.fn().mockResolvedValue(undefined) },
  };
  // the host registry behind the store: load lists it, addInLocation joins it
  let registry: VaultInfo[] = [...listed];
  const list: Writable<VaultInfo[]> = writable<VaultInfo[]>([]);
  const vaults = {
    subscribe: list.subscribe,
    load: vi.fn(async (): Promise<void> => { list.set([...registry]); }),
    addInLocation: vi.fn(async (name: string): Promise<VaultInfo> => {
      const added: VaultInfo = { path: `/vaults/${name}`, name, error: null };
      registry = [...registry.filter((v: VaultInfo): boolean => v.path !== added.path), added];
      list.set([...registry]);
      return added;
    }),
    remove: vi.fn(async (path: string): Promise<void> => {
      registry = registry.filter((v: VaultInfo): boolean => v.path !== path);
      list.set([...registry]);
    }),
  };
  const openVault = vi.fn();
  const fail = vi.fn();
  const actions: VaultPickerActions = vaultPickerActions(
    platform as unknown as PlatformAdapter,
    synth as unknown as synthesis.Synth,
    vaults as unknown as VaultsStore,
    openVault,
    fail,
  );
  return { platform, synth, vaults, openVault, fail, actions };
}

afterEach(() => { vi.restoreAllMocks(); });

describe('vaultPickerActions', () => {

  // starters

  it('loadStarters resolves the registry starters', async () => {
    const m = mocks();
    expect((await m.actions.loadStarters()).starters).toEqual(STARTERS);
  });

  it('loadStarters carries a null reason when the registry is live', async () => {
    const m = mocks();
    m.synth.starters.mockResolvedValueOnce({ live: true, reason: null, starters: STARTERS });
    expect(await m.actions.loadStarters()).toEqual({ live: true, reason: null, starters: STARTERS });
  });

  it('FAILURE: loadStarters carries why the list is the bundled copies when the registry failed', async () => {
    const m = mocks();
    m.synth.starters.mockResolvedValueOnce({ live: false, reason: 'Load failed', starters: STARTERS });
    expect(await m.actions.loadStarters()).toEqual({ live: false, reason: 'Load failed', starters: STARTERS });
  });

  it('loadStarters rejects when the registry and bundles both fail', async () => {
    const m = mocks();
    m.synth.starters.mockRejectedValueOnce(new Error('no starters'));
    await expect(m.actions.loadStarters()).rejects.toThrow('no starters');
  });

  // location picker

  it('pickDirectory asks the host to pick the location', async () => {
    const m = mocks();
    expect(await m.actions.pickDirectory()).toBe('/vaults');
    expect(m.platform.vaults.pickLocation).toHaveBeenCalledOnce();
    expect(m.fail).not.toHaveBeenCalled();
  });

  it('EDGE: pickDirectory returns null when the user cancels, with no toast', async () => {
    const m = mocks();
    m.platform.vaults.pickLocation.mockResolvedValueOnce(null);
    expect(await m.actions.pickDirectory()).toBeNull();
    expect(m.fail).not.toHaveBeenCalled();
  });

  it('FAILURE: a picker failure tells the user and returns null', async () => {
    const m = mocks();
    const error: Error = new Error('dialog broke');
    m.platform.vaults.pickLocation.mockRejectedValueOnce(error);
    expect(await m.actions.pickDirectory()).toBeNull();
    expect(m.fail).toHaveBeenCalledWith('Could not open the folder picker', error);
  });

  // target probe: the host checks the named folder inside the location it picked

  it('probeTarget: a missing folder is clean', async () => {
    const m = mocks();
    expect(await m.actions.probeTarget('/vaults/new')).toEqual({ exists: false, nonEmpty: false, isVault: false, error: null });
    expect(m.platform.vaults.probeInLocation).toHaveBeenCalledWith('new');
  });

  it('probeTarget: an existing non-empty vault', async () => {
    const m = mocks();
    m.platform.vaults.probeInLocation.mockResolvedValueOnce({ exists: true, nonEmpty: true, isVault: true });
    expect(await m.actions.probeTarget('/vaults/old')).toEqual({ exists: true, nonEmpty: true, isVault: true, error: null });
    expect(m.platform.vaults.probeInLocation).toHaveBeenCalledWith('old');
  });

  it('EDGE: probeTarget: an existing empty folder', async () => {
    const m = mocks();
    m.platform.vaults.probeInLocation.mockResolvedValueOnce({ exists: true, nonEmpty: false, isVault: false });
    expect(await m.actions.probeTarget('/vaults/empty')).toEqual({ exists: true, nonEmpty: false, isVault: false, error: null });
  });

  // a probe re-runs on every keystroke of the name: its failure shows in the modal, never as a toast

  it('FAILURE: a failed probe is cautious (exists, not empty) and carries the error', async () => {
    const m = mocks();
    m.platform.vaults.probeInLocation.mockRejectedValueOnce(new Error('cannot check /locked/notes: permission denied'));
    expect(await m.actions.probeTarget('/locked/notes')).toEqual({
      exists: true,
      nonEmpty: true,
      isVault: false,
      error: 'cannot check /locked/notes: permission denied',
    });
    expect(logged('error')).toContainEqual(expect.objectContaining({
      tag: '[vault]',
      args: ['could not probe /locked/notes:', expect.objectContaining({ message: 'cannot check /locked/notes: permission denied' })],
    }));
    expect(m.fail).not.toHaveBeenCalled();
  });

  it('FAILURE: a host rejection that is not an Error still carries its text', async () => {
    const m = mocks();
    m.platform.vaults.probeInLocation.mockRejectedValueOnce('pick a location for the new vault first');
    expect(await m.actions.probeTarget('/x/notes')).toEqual({
      exists: true,
      nonEmpty: true,
      isVault: false,
      error: 'pick a location for the new vault first',
    });
  });

  it('FAILURE: a target with no folder name is cautious and asks the host nothing', async () => {
    const m = mocks();
    expect(await m.actions.probeTarget('')).toEqual({ exists: true, nonEmpty: true, isVault: false, error: 'no folder name in ""' });
    expect(m.platform.vaults.probeInLocation).not.toHaveBeenCalled();
  });

  // open existing

  it('onopenexisting adds the folder inside the picked location, then opens the listed path', async () => {
    const m = mocks();
    await m.actions.onopenexisting('/vaults/my-vault');
    expect(m.vaults.addInLocation).toHaveBeenCalledWith('my-vault');
    expect(m.openVault).toHaveBeenCalledWith('/vaults/my-vault');
    expect(m.vaults.addInLocation.mock.invocationCallOrder[0]).toBeLessThan(m.openVault.mock.invocationCallOrder[0]);
  });

  it('FAILURE: onopenexisting: a refused add tells the user and opens nothing', async () => {
    const m = mocks();
    m.vaults.addInLocation.mockRejectedValueOnce('pick a location for the new vault first');
    await m.actions.onopenexisting('/vaults/my-vault');
    expect(m.fail).toHaveBeenCalledWith('Could not add the vault', 'pick a location for the new vault first');
    expect(m.openVault).not.toHaveBeenCalled();
  });

  // init: fresh or from a starter

  it('oninitfresh adds the folder, inits a bare vault in it, then opens it', async () => {
    const m = mocks();
    await m.actions.oninitfresh(defaultAnswers(), '/vaults/fresh');
    expect(m.vaults.addInLocation).toHaveBeenCalledWith('fresh');
    expect(m.synth.cmd.init).toHaveBeenCalledWith('/vaults/fresh');
    expect(m.openVault).toHaveBeenCalledWith('/vaults/fresh');
    expect(m.vaults.addInLocation.mock.invocationCallOrder[0]).toBeLessThan(m.synth.cmd.init.mock.invocationCallOrder[0]);
  });

  it('oninitstarter inits from the live registry once starters loaded live', async () => {
    const m = mocks();
    await m.actions.loadStarters();
    await m.actions.oninitstarter('minima', '/vaults/mini');
    expect(m.synth.cmd.init).toHaveBeenCalledWith('/vaults/mini', { starter: 'minima', offline: false });
    expect(m.openVault).toHaveBeenCalledWith('/vaults/mini');
  });

  it('oninitstarter stays offline when the registry is not live', async () => {
    const m = mocks();
    m.synth.starters.mockResolvedValueOnce({ live: false, starters: STARTERS });
    await m.actions.loadStarters();
    await m.actions.oninitstarter('minima', '/vaults/mini');
    expect(m.synth.cmd.init).toHaveBeenCalledWith('/vaults/mini', { starter: 'minima', offline: true });
  });

  it('oninitstarter stays offline before starters ever loaded', async () => {
    const m = mocks();
    await m.actions.oninitstarter('minima', '/vaults/mini');
    expect(m.synth.cmd.init).toHaveBeenCalledWith('/vaults/mini', { starter: 'minima', offline: true });
  });

  it('a rejected init rejects to the modal, leaves the list, and opens nothing', async () => {
    const m = mocks();
    m.synth.cmd.init.mockRejectedValueOnce(new Error('target not empty'));
    await expect(m.actions.oninitfresh(defaultAnswers(), '/vaults/full')).rejects.toThrow('target not empty');
    m.synth.cmd.init.mockRejectedValueOnce(new Error('starter fetch failed'));
    await expect(m.actions.oninitstarter('minima', '/vaults/full')).rejects.toThrow('starter fetch failed');
    expect(m.vaults.remove).toHaveBeenCalledWith('/vaults/full');
    expect(m.openVault).not.toHaveBeenCalled();
  });

  it('EDGE: a rejected init keeps a vault that was listed before', async () => {
    const m = mocks([{ path: '/vaults/full', name: 'full', error: null }]);
    m.synth.cmd.init.mockRejectedValueOnce(new Error('target not empty'));
    await expect(m.actions.oninitfresh(defaultAnswers(), '/vaults/full')).rejects.toThrow('target not empty');
    expect(m.vaults.load).toHaveBeenCalled();
    expect(m.vaults.remove).not.toHaveBeenCalled();
  });

  it('FAILURE: a refused add rejects to the modal and inits nothing', async () => {
    const m = mocks();
    m.vaults.addInLocation.mockRejectedValueOnce('a new vault needs a plain folder name, not ".ssh"');
    await expect(m.actions.oninitfresh(defaultAnswers(), '/vaults/.ssh')).rejects.toMatch(/plain folder name/);
    expect(m.synth.cmd.init).not.toHaveBeenCalled();
    expect(m.openVault).not.toHaveBeenCalled();
  });

  it('FAILURE: a target with no folder name rejects to the modal and adds nothing', async () => {
    const m = mocks();
    await expect(m.actions.oninitfresh(defaultAnswers(), '')).rejects.toThrow('no folder name in ""');
    expect(m.vaults.addInLocation).not.toHaveBeenCalled();
  });

  it('FAILURE: an unreadable vault list rejects to the modal and adds nothing', async () => {
    const m = mocks();
    m.vaults.load.mockRejectedValueOnce('cannot read the vault list');
    await expect(m.actions.oninitfresh(defaultAnswers(), '/vaults/fresh')).rejects.toBe('cannot read the vault list');
    expect(m.vaults.addInLocation).not.toHaveBeenCalled();
  });

  it('FAILURE: when a rejected init cannot leave the list, the user hears both', async () => {
    const m = mocks();
    m.synth.cmd.init.mockRejectedValueOnce(new Error('target not empty'));
    m.vaults.remove.mockRejectedValueOnce('cannot save the vault list');
    await expect(m.actions.oninitfresh(defaultAnswers(), '/vaults/full')).rejects.toThrow('target not empty');
    expect(m.fail).toHaveBeenCalledWith('Could not remove "full" from the vault list', 'cannot save the vault list');
    expect(m.openVault).not.toHaveBeenCalled();
  });

});
