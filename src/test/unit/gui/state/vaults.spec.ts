import { describe, it, expect, vi, beforeEach } from 'vitest';
import { get } from 'svelte/store';

import { createVaultsStore, canOpenVault, createVaultSwitch, vaultRefusal } from '$lib/gui/state/vaults';
import type { VaultSwitch } from '$lib/gui/state/vaults';
import { logged } from '../../fixtures/logged';
import type { VaultInfo, VaultRegistryAdapter, VaultTarget } from '$lib/system/types';

/**
 * the vault list: the host's vault registry owns it and the store mirrors it. Every
 * change goes through the registry, then the store lists again, so the store holds
 * what the registry saved. Only a folder picked in the host's dialog joins the list
 */

function vault(path: string, name: string, error: string | null = null): VaultInfo {
  return { path, name, error };
}

/** an in-memory registry; each op is a mock a test can make reject */
function registry(listed: VaultInfo[] = []) {
  let vaults: VaultInfo[] = [...listed];
  return {
    list: vi.fn(async (): Promise<VaultInfo[]> => [...vaults]),
    pick: vi.fn(async (): Promise<VaultInfo | null> => {
      const picked: VaultInfo = vault('/g/picked', 'picked');
      vaults = [...vaults, picked];
      return picked;
    }),
    pickLocation: vi.fn(async (): Promise<string | null> => '/g'),
    probeInLocation: vi.fn(async (_name: string): Promise<VaultTarget> => ({ exists: false, nonEmpty: false, isVault: false })),
    addInLocation: vi.fn(async (name: string): Promise<VaultInfo> => {
      const added: VaultInfo = vault(`/g/${name}`, name);
      vaults = [...vaults, added];
      return added;
    }),
    remove: vi.fn(async (path: string): Promise<void> => {
      vaults = vaults.filter((v: VaultInfo): boolean => v.path !== path);
    }),
    rename: vi.fn(async (path: string, name: string): Promise<void> => {
      vaults = vaults.map((v: VaultInfo): VaultInfo => (v.path === path ? { ...v, name } : v));
    }),
  } satisfies VaultRegistryAdapter;
}

describe('vaults store', () => {

  beforeEach(() => localStorage.clear());

  // success

  it('load lists what the registry lists', async () => {
    const vaults = createVaultsStore(registry([vault('/g/a', 'a'), vault('/g/b', 'b', 'not granted')]));
    await vaults.load();
    expect(get(vaults)).toEqual([vault('/g/a', 'a'), vault('/g/b', 'b', 'not granted')]);
  });

  it('pick adds the folder picked in the host dialog and lists it', async () => {
    const vaults = createVaultsStore(registry([vault('/g/a', 'a')]));
    expect(await vaults.pick()).toEqual(vault('/g/picked', 'picked'));
    expect(get(vaults).map((v: VaultInfo): string => v.path)).toEqual(['/g/a', '/g/picked']);
  });

  it('addInLocation adds the named folder inside the picked location and lists it', async () => {
    const host = registry();
    const vaults = createVaultsStore(host);
    expect(await vaults.addInLocation('notes')).toEqual(vault('/g/notes', 'notes'));
    expect(host.addInLocation).toHaveBeenCalledWith('notes');
    expect(get(vaults)).toEqual([vault('/g/notes', 'notes')]);
  });

  it('remove drops the vault and lists the rest', async () => {
    const vaults = createVaultsStore(registry([vault('/g/a', 'a'), vault('/g/b', 'b')]));
    await vaults.remove('/g/a');
    expect(get(vaults)).toEqual([vault('/g/b', 'b')]);
  });

  it('rename renames the vault in place', async () => {
    const vaults = createVaultsStore(registry([vault('/g/a', 'a'), vault('/g/b', 'b')]));
    await vaults.rename('/g/a', 'Alpha');
    expect(get(vaults)).toEqual([vault('/g/a', 'Alpha'), vault('/g/b', 'b')]);
  });

  // edge

  it('a cancelled pick returns null and leaves the list as it was', async () => {
    const host = registry([vault('/g/a', 'a')]);
    host.pick.mockResolvedValueOnce(null);
    const vaults = createVaultsStore(host);
    await vaults.load();
    expect(await vaults.pick()).toBeNull();
    expect(get(vaults)).toEqual([vault('/g/a', 'a')]);
  });

  it('keeps no vault list in localStorage', async () => {
    const vaults = createVaultsStore(registry([vault('/g/a', 'a')]));
    await vaults.load();
    await vaults.pick();
    await vaults.rename('/g/a', 'Alpha');
    await vaults.remove('/g/picked');
    expect(localStorage.getItem('vaults')).toBeNull();
  });

  // failure

  it('a registry that cannot be read rejects load and leaves the list as it was', async () => {
    const host = registry([vault('/g/a', 'a')]);
    const vaults = createVaultsStore(host);
    await vaults.load();
    host.list.mockRejectedValueOnce('cannot read the vault list /c/.vaults.json: expected value');
    await expect(vaults.load()).rejects.toBe('cannot read the vault list /c/.vaults.json: expected value');
    expect(get(vaults)).toEqual([vault('/g/a', 'a')]);
  });

  it('a failed pick rejects and leaves the list as it was', async () => {
    const host = registry([vault('/g/a', 'a')]);
    host.pick.mockRejectedValueOnce('cannot save the vault list');
    const vaults = createVaultsStore(host);
    await vaults.load();
    await expect(vaults.pick()).rejects.toBe('cannot save the vault list');
    expect(get(vaults)).toEqual([vault('/g/a', 'a')]);
  });

  it('a refused addInLocation rejects', async () => {
    const host = registry();
    host.addInLocation.mockRejectedValueOnce('a new vault needs a plain folder name, not ".ssh"');
    const vaults = createVaultsStore(host);
    await expect(vaults.addInLocation('.ssh')).rejects.toMatch(/plain folder name/);
    expect(get(vaults)).toEqual([]);
  });

  it('a failed remove rejects and keeps the vault listed', async () => {
    const host = registry([vault('/g/a', 'a')]);
    host.remove.mockRejectedValueOnce('cannot save the vault list');
    const vaults = createVaultsStore(host);
    await vaults.load();
    await expect(vaults.remove('/g/a')).rejects.toBe('cannot save the vault list');
    expect(get(vaults)).toEqual([vault('/g/a', 'a')]);
  });

  it('a failed rename rejects and keeps the old name', async () => {
    const host = registry([vault('/g/a', 'a')]);
    host.rename.mockRejectedValueOnce('no vault is listed at /g/a');
    const vaults = createVaultsStore(host);
    await vaults.load();
    await expect(vaults.rename('/g/a', 'Alpha')).rejects.toBe('no vault is listed at /g/a');
    expect(get(vaults)).toEqual([vault('/g/a', 'a')]);
  });

});

// the workspace opens a vault (at boot, the last vault) only when the host lists it and can
// open it this session; otherwise the vault page opens, which lists the vaults with each reason

describe('canOpenVault', () => {

  it('opens a vault the registry lists, and the store lists what the registry does', async () => {
    const host = registry([vault('/g/a', 'a'), vault('/g/b', 'b')]);
    const vaults = createVaultsStore(host);
    expect(await canOpenVault('/g/a', vaults)).toBe(true);
    expect(get(vaults)).toEqual([vault('/g/a', 'a'), vault('/g/b', 'b')]);
  });

  it('an unlisted vault opens the vault page and says why in the log', async () => {
    const vaults = createVaultsStore(registry([vault('/g/a', 'a')]));
    expect(await canOpenVault('/old/notes', vaults)).toBe(false);
    expect(logged('info')).toContainEqual(expect.objectContaining({
      tag: '[vault]',
      args: ['not opening /old/notes: the vault list does not hold it'],
    }));
  });

  it('EDGE: a path that is a prefix of a listed vault is not that vault', async () => {
    const vaults = createVaultsStore(registry([vault('/g/notes2', 'notes2')]));
    expect(await canOpenVault('/g/notes', vaults)).toBe(false);
  });

  it('EDGE: a listed vault the host cannot open this session opens the vault page', async () => {
    const vaults = createVaultsStore(registry([vault('/Users/u', 'home', '"/Users/u" is the home folder itself, so it cannot be a vault')]));
    expect(await canOpenVault('/Users/u', vaults)).toBe(false);
    expect(logged('info')).toContainEqual(expect.objectContaining({
      tag: '[vault]',
      args: ['not opening /Users/u: "/Users/u" is the home folder itself, so it cannot be a vault'],
    }));
  });

  it('FAILURE: an unreadable vault list opens the vault page and logs the error', async () => {
    const host = registry([vault('/g/a', 'a')]);
    host.list.mockRejectedValueOnce('cannot read the vault list /c/.vaults.json: expected value');
    const vaults = createVaultsStore(host);
    expect(await canOpenVault('/g/a', vaults)).toBe(false);
    expect(logged('warn')).toContainEqual(expect.objectContaining({
      tag: '[vault]',
      args: ['not opening /g/a: could not read the vault list:', 'cannot read the vault list /c/.vaults.json: expected value'],
    }));
  });

});

// every open of a listed vault (boot, the vault page, the workspace vault switcher) asks the
// host's list first, read fresh, so a folder or marker deleted since the last read refuses

describe('vaultRefusal', () => {

  it('a listed vault the host can open has no refusal, and the store lists what the host does', async () => {
    const vaults = createVaultsStore(registry([vault('/g/a', 'a'), vault('/g/b', 'b')]));
    expect(await vaultRefusal('/g/a', vaults)).toBeNull();
    expect(get(vaults)).toEqual([vault('/g/a', 'a'), vault('/g/b', 'b')]);
  });

  it('EDGE: a vault the host lists as missing since the last read refuses with the host\'s reason', async () => {
    const host = registry([vault('/g/a', 'a')]);
    const vaults = createVaultsStore(host);
    await vaults.load();
    host.list.mockResolvedValueOnce([vault('/g/a', 'a', 'missing: /g/a does not exist')]);
    expect(await vaultRefusal('/g/a', vaults)).toBe('missing: /g/a does not exist');
    expect(get(vaults)).toEqual([vault('/g/a', 'a', 'missing: /g/a does not exist')]);
  });

  it('EDGE: an unlisted vault refuses', async () => {
    const vaults = createVaultsStore(registry([vault('/g/a', 'a')]));
    expect(await vaultRefusal('/g/b', vaults)).toBe('the vault list does not hold it');
  });

  it('FAILURE: an unreadable vault list rejects with the host\'s error', async () => {
    const host = registry([vault('/g/a', 'a')]);
    host.list.mockRejectedValueOnce('cannot read the vault list /c/.vaults.json: expected value');
    const vaults = createVaultsStore(host);
    await expect(vaultRefusal('/g/a', vaults)).rejects.toBe('cannot read the vault list /c/.vaults.json: expected value');
  });

});

// both switch paths (the workspace vault switcher and the vault page) run the one vault switch:
// the host's fresh list, the unsaved-edits question, the flush, documents.json, lastVault, then a
// reload into the workspace, which opens lastVault with fresh state

/** a vault switch over `host`; each step is a spy that logs the order the steps run in */
function switchRig(host: VaultRegistryAdapter) {
  const order: string[] = [];
  const closeTabs = vi.fn(async (): Promise<boolean> => { order.push('ask'); return true; });
  const flush = vi.fn(async (): Promise<void> => { order.push('flush'); });
  const persistDocuments = vi.fn(async (): Promise<void> => { order.push('persist'); });
  const reload = vi.fn((): void => { order.push(`reload, lastVault ${localStorage.getItem('lastVault')}`); });
  const fail = vi.fn();
  const vaultSwitch: VaultSwitch = createVaultSwitch({
    vaults: createVaultsStore(host),
    closeTabs,
    flush,
    persistDocuments,
    reload,
    fail,
  });
  return { order, closeTabs, flush, persistDocuments, reload, fail, vaultSwitch };
}

describe('createVaultSwitch', () => {

  beforeEach(() => localStorage.clear());

  // success

  it('switching to a listed vault asks about unsaved edits, flushes, writes documents.json, and remembers the vault as lastVault before it reloads', async () => {
    const rig = switchRig(registry([vault('/g/a', 'a'), vault('/g/b', 'b')]));
    await rig.vaultSwitch('/g/b');
    expect(rig.order).toEqual(['ask', 'flush', 'persist', 'reload, lastVault /g/b']);
    expect(rig.fail).not.toHaveBeenCalled();
  });

  it('a switch that reloads resolves reload', async () => {
    const rig = switchRig(registry([vault('/g/a', 'a'), vault('/g/b', 'b')]));
    await expect(rig.vaultSwitch('/g/b')).resolves.toBe('reload');
  });

  // edge

  it('EDGE: a cancel at the unsaved-edits question resolves cancel, so the caller can return to the open vault', async () => {
    const rig = switchRig(registry([vault('/g/a', 'a'), vault('/g/b', 'b')]));
    rig.closeTabs.mockResolvedValueOnce(false);
    await expect(rig.vaultSwitch('/g/b')).resolves.toBe('cancel');
  });

  it('EDGE: a cancel at the unsaved-edits question switches nothing', async () => {
    localStorage.setItem('lastVault', '/g/a');
    const rig = switchRig(registry([vault('/g/a', 'a'), vault('/g/b', 'b')]));
    rig.closeTabs.mockResolvedValueOnce(false);
    await rig.vaultSwitch('/g/b');
    expect(rig.flush).not.toHaveBeenCalled();
    expect(rig.persistDocuments).not.toHaveBeenCalled();
    expect(rig.reload).not.toHaveBeenCalled();
    expect(localStorage.getItem('lastVault')).toBe('/g/a');
    expect(rig.fail).not.toHaveBeenCalled();
  });

  it('EDGE: an unlisted vault refuses, naming its path, and asks nothing', async () => {
    const rig = switchRig(registry([vault('/g/a', 'a')]));
    await rig.vaultSwitch('/g/c');
    expect(rig.fail).toHaveBeenCalledWith('Cannot open "/g/c"', 'the vault list does not hold it');
    expect(rig.closeTabs).not.toHaveBeenCalled();
    expect(rig.reload).not.toHaveBeenCalled();
  });

  // warn

  it('WARN: a vault the host now lists as missing refuses, naming the vault, and asks nothing', async () => {
    const host = registry([vault('/g/a', 'a'), vault('/g/b', 'b')]);
    host.list.mockResolvedValueOnce([vault('/g/a', 'a'), vault('/g/b', 'b', 'missing: /g/b does not exist')]);
    const rig = switchRig(host);
    await rig.vaultSwitch('/g/b');
    expect(rig.fail).toHaveBeenCalledWith('Cannot open "b"', 'missing: /g/b does not exist');
    expect(rig.closeTabs).not.toHaveBeenCalled();
    expect(rig.reload).not.toHaveBeenCalled();
    expect(localStorage.getItem('lastVault')).toBeNull();
  });

  // failure

  it('FAILURE: an unreadable vault list tells the user and switches nothing', async () => {
    const host = registry([vault('/g/a', 'a'), vault('/g/b', 'b')]);
    host.list.mockRejectedValueOnce('cannot read the vault list /c/.vaults.json: expected value');
    const rig = switchRig(host);
    await expect(rig.vaultSwitch('/g/b')).resolves.toBe('fail');
    expect(rig.fail).toHaveBeenCalledWith('Could not read the vault list', 'cannot read the vault list /c/.vaults.json: expected value');
    expect(rig.closeTabs).not.toHaveBeenCalled();
    expect(rig.reload).not.toHaveBeenCalled();
  });

  it('FAILURE: a copy that cannot land tells the user and switches nothing', async () => {
    const rig = switchRig(registry([vault('/g/a', 'a'), vault('/g/b', 'b')]));
    rig.closeTabs.mockRejectedValueOnce(new Error('EACCES: /g/a/copy.md'));
    await expect(rig.vaultSwitch('/g/b')).resolves.toBe('fail');
    expect(rig.fail).toHaveBeenCalledWith('Could not save the copy', expect.objectContaining({ message: 'EACCES: /g/a/copy.md' }));
    expect(rig.flush).not.toHaveBeenCalled();
    expect(rig.reload).not.toHaveBeenCalled();
    expect(localStorage.getItem('lastVault')).toBeNull();
  });

  it('FAILURE: a buffer that cannot be saved tells the user, and the open vault stays', async () => {
    localStorage.setItem('lastVault', '/g/a');
    const rig = switchRig(registry([vault('/g/a', 'a'), vault('/g/b', 'b')]));
    rig.flush.mockRejectedValueOnce(new Error('no write wired'));
    await expect(rig.vaultSwitch('/g/b')).resolves.toBe('fail');
    expect(rig.fail).toHaveBeenCalledWith('Could not save before switching vaults', expect.objectContaining({ message: 'no write wired' }));
    expect(rig.persistDocuments).not.toHaveBeenCalled();
    expect(rig.reload).not.toHaveBeenCalled();
    expect(localStorage.getItem('lastVault')).toBe('/g/a');
  });

  it('FAILURE: a documents.json that cannot be written tells the user, and the open vault stays', async () => {
    localStorage.setItem('lastVault', '/g/a');
    const rig = switchRig(registry([vault('/g/a', 'a'), vault('/g/b', 'b')]));
    rig.persistDocuments.mockRejectedValueOnce(new Error('EACCES: /g/a/.tendr/documents.json'));
    await expect(rig.vaultSwitch('/g/b')).resolves.toBe('fail');
    expect(rig.fail).toHaveBeenCalledWith('Could not save the open tabs before switching vaults', expect.objectContaining({ message: 'EACCES: /g/a/.tendr/documents.json' }));
    expect(rig.reload).not.toHaveBeenCalled();
    expect(localStorage.getItem('lastVault')).toBe('/g/a');
  });

  it('FAILURE: a reload that throws tells the user, and the next launch opens the chosen vault', async () => {
    const rig = switchRig(registry([vault('/g/a', 'a'), vault('/g/b', 'b')]));
    rig.reload.mockImplementationOnce((): void => { throw new Error('navigation blocked'); });
    await expect(rig.vaultSwitch('/g/b')).resolves.toBe('fail');
    expect(rig.fail).toHaveBeenCalledWith('Could not reload into the vault', expect.objectContaining({ message: 'navigation blocked' }));
    expect(localStorage.getItem('lastVault')).toBe('/g/b');
  });

});
