import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { mount, unmount, flushSync, tick } from 'svelte';

import { CTX } from '$lib/gui/context';
import { createVaultsStore, createVaultSwitch } from '$lib/gui/state/vaults';
import type { VaultInfo, VaultTarget } from '$lib/system/types';

const goto = vi.fn();
vi.mock('$app/navigation', () => ({ goto: (...args: unknown[]): unknown => goto(...args) }));
vi.mock('$lib/host/boot-show', () => ({ showAppWindow: vi.fn() }));
vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({
    setFullscreen: vi.fn().mockResolvedValue(undefined),
    unmaximize: vi.fn().mockResolvedValue(undefined),
    setSize: vi.fn().mockResolvedValue(undefined),
    center: vi.fn().mockResolvedValue(undefined),
  }),
}));

import VaultsPage from '../../../routes/vaults/+page.svelte';

/**
 * the vault manager page lists what the host's vault registry lists. Open asks the
 * host to pick a folder; the page never names a path to add. A vault that cannot open
 * this session shows why, and every failed registry call tells the user
 */

function vault(path: string, name: string, error: string | null = null): VaultInfo {
  return { path, name, error };
}

function mocks(listed: VaultInfo[] = [vault('/g/a', 'a')]) {
  // the registry lists what it holds, and a pick joins the list
  let held: VaultInfo[] = [...listed];
  const registry = {
    list: vi.fn(async (): Promise<VaultInfo[]> => [...held]),
    pick: vi.fn(async (): Promise<VaultInfo | null> => {
      const picked: VaultInfo = vault('/g/picked', 'picked');
      held = [...held, picked];
      return picked;
    }),
    pickLocation: vi.fn(async (): Promise<string | null> => null),
    probeInLocation: vi.fn(async (_name: string): Promise<VaultTarget> => ({ exists: false, nonEmpty: false, isVault: false })),
    addInLocation: vi.fn(),
    remove: vi.fn(async (): Promise<void> => {}),
    rename: vi.fn(async (): Promise<void> => {}),
  };
  const platform = {
    vaults: registry,
    shell: { reveal: vi.fn().mockResolvedValue(undefined) },
  };
  const synth = {
    starters: vi.fn().mockResolvedValue({ live: true, starters: [] }),
    isVaultMarker: vi.fn().mockResolvedValue(true),
    cmd: { init: vi.fn().mockResolvedValue(undefined) },
  };
  const toasts = { fail: vi.fn() };
  // the unsaved-edits question: true when the user saves or discards, false on Cancel
  const closeTabs = vi.fn(async (): Promise<boolean> => true);
  const reload = vi.fn();
  return { registry, platform, synth, toasts, closeTabs, reload };
}

type Mocks = ReturnType<typeof mocks>;

let target: HTMLElement;
let instance: Record<string, unknown> | null = null;

async function render(m: Mocks): Promise<void> {
  target = document.body.appendChild(document.createElement('div'));
  const context: Map<string, unknown> = new Map();
  context.set(CTX.PLATFORM, m.platform);

  context.set(CTX.SYNTH, m.synth);

  const vaults = createVaultsStore(m.registry);
  context.set(CTX.VAULTS, vaults);

  context.set(CTX.VAULT_SWITCH, createVaultSwitch({
    vaults,
    closeTabs: m.closeTabs,
    flush: async (): Promise<void> => {},
    persistDocuments: async (): Promise<void> => {},
    reload: m.reload,
    fail: m.toasts.fail,
  }));

  context.set(CTX.TOASTS, m.toasts);
  instance = mount(VaultsPage, { target, context });
  await settle();
}

async function settle(): Promise<void> {
  for (let i: number = 0; i < 5; i++) { await tick(); await Promise.resolve(); }
  flushSync();
}

function names(): string[] {
  return [...target.querySelectorAll('.vault-name')].map((el: Element): string => el.textContent ?? '');
}

/** open a vault's '...' menu and press one of its buttons */
async function menu(index: number, label: string): Promise<void> {
  (target.querySelectorAll('.vault-menu-btn')[index] as HTMLButtonElement).click();
  flushSync();
  const button: HTMLButtonElement | undefined = [...target.querySelectorAll('.vault-menu button')]
    .find((b: Element): boolean => b.textContent?.trim() === label) as HTMLButtonElement | undefined;
  expect(button).toBeDefined();
  button?.click();
  await settle();
}

async function rename(index: number, name: string): Promise<void> {
  await menu(index, 'Rename vault');
  const input: HTMLInputElement = target.querySelector('.vault-rename') as HTMLInputElement;
  input.value = name;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  await settle();
}

beforeEach(() => {
  localStorage.clear();
  goto.mockClear();
});

afterEach(() => {
  if (instance) { void unmount(instance); }
  instance = null;
  target?.remove();
  vi.restoreAllMocks();
});

describe('vaults page', () => {

  // success

  it('lists the vaults the registry lists', async () => {
    const m: Mocks = mocks([vault('/g/a', 'a'), vault('/g/b', 'b')]);
    await render(m);
    expect(names()).toEqual(['a', 'b']);
  });

  it('Open adds the folder the host dialog picked, then opens it', async () => {
    const m: Mocks = mocks();
    await render(m);
    (target.querySelector('.open-vault') as HTMLButtonElement).click();
    await settle();
    expect(m.registry.pick).toHaveBeenCalledOnce();
    expect(localStorage.getItem('lastVault')).toBe('/g/picked');
    expect(m.reload).toHaveBeenCalledOnce();
  });

  it('Remove from list drops the vault and forgets it as the last vault', async () => {
    localStorage.setItem('lastVault', '/g/a');
    const m: Mocks = mocks();
    await render(m);
    await menu(0, 'Remove from list');
    expect(m.registry.remove).toHaveBeenCalledWith('/g/a');
    expect(localStorage.getItem('lastVault')).toBeNull();
  });

  it('Rename vault renames it in the registry', async () => {
    const m: Mocks = mocks();
    await render(m);
    await rename(0, 'Alpha');
    expect(m.registry.rename).toHaveBeenCalledWith('/g/a', 'Alpha');
  });

  it('Open makes a picked folder without a .tendr folder a vault, then opens it', async () => {
    const m: Mocks = mocks();
    m.synth.isVaultMarker.mockResolvedValueOnce(false);
    await render(m);
    (target.querySelector('.open-vault') as HTMLButtonElement).click();
    await settle();
    expect(m.synth.isVaultMarker).toHaveBeenCalledWith('/g/picked');
    expect(m.synth.cmd.init).toHaveBeenCalledWith('/g/picked');
    expect(m.reload).toHaveBeenCalledOnce();
  });

  // edge

  it('a picked folder that is already a vault opens without an init', async () => {
    const m: Mocks = mocks();
    await render(m);
    (target.querySelector('.open-vault') as HTMLButtonElement).click();
    await settle();
    expect(m.synth.cmd.init).not.toHaveBeenCalled();
    expect(m.reload).toHaveBeenCalledOnce();
  });

  it('WARN: a vault the host lists as missing shows it in the list, and can still be removed', async () => {
    const m: Mocks = mocks([vault('/g/gone', 'gone', 'missing: /g/gone does not exist')]);
    await render(m);
    expect(names()).toEqual(['gone']);
    expect(target.querySelector('.vault-error')?.textContent).toContain('missing: /g/gone does not exist');
    await menu(0, 'Remove from list');
    expect(m.registry.remove).toHaveBeenCalledWith('/g/gone');
  });

  it('a cancelled pick opens nothing and says nothing', async () => {
    const m: Mocks = mocks();
    m.registry.pick.mockResolvedValueOnce(null);
    await render(m);
    (target.querySelector('.open-vault') as HTMLButtonElement).click();
    await settle();
    expect(m.reload).not.toHaveBeenCalled();
    expect(m.toasts.fail).not.toHaveBeenCalled();
  });

  it('Cancel at the unsaved-edits question after Open returns to the open vault', async () => {
    const m: Mocks = mocks();
    m.closeTabs.mockResolvedValue(false);
    localStorage.setItem('lastVault', '/g/a');
    await render(m);
    (target.querySelector('.open-vault') as HTMLButtonElement).click();
    await settle();
    expect(m.closeTabs).toHaveBeenCalledOnce();
    expect(m.reload).not.toHaveBeenCalled();
    expect(localStorage.getItem('lastVault')).toBe('/g/a');
    expect(goto).toHaveBeenCalledWith('/');
  });

  it('Cancel at the unsaved-edits question after a click on a vault returns to the open vault', async () => {
    const m: Mocks = mocks([vault('/g/a', 'a'), vault('/g/b', 'b')]);
    m.closeTabs.mockResolvedValue(false);
    await render(m);
    (target.querySelectorAll('.vault-main')[1] as HTMLElement).click();
    await settle();
    expect(m.reload).not.toHaveBeenCalled();
    expect(goto).toHaveBeenCalledWith('/');
  });

  it('a refused switch stays on the vaults page', async () => {
    const m: Mocks = mocks([vault('/g/b', 'b', 'could not grant: scope refused')]);
    await render(m);
    (target.querySelector('.vault-main') as HTMLElement).click();
    await settle();
    expect(m.toasts.fail).toHaveBeenCalledOnce();
    expect(goto).not.toHaveBeenCalled();
  });

  it('a vault that cannot open this session shows why, and a click opens nothing', async () => {
    const m: Mocks = mocks([vault('/g/b', 'b', 'could not grant: scope refused')]);
    await render(m);
    expect(target.querySelector('.vault-error')?.textContent).toContain('could not grant: scope refused');
    (target.querySelector('.vault-main') as HTMLElement).click();
    await settle();
    expect(m.reload).not.toHaveBeenCalled();
    expect(m.toasts.fail).toHaveBeenCalledWith('Cannot open "b"', 'could not grant: scope refused');
  });

  it('a click on a vault whose folder was deleted since the list was read refuses, naming the path, and opens nothing', async () => {
    const m: Mocks = mocks([vault('/g/a', 'a')]);
    await render(m);
    m.registry.list.mockResolvedValueOnce([vault('/g/a', 'a', 'missing: /g/a does not exist')]);
    (target.querySelector('.vault-main') as HTMLElement).click();
    await settle();
    expect(m.toasts.fail).toHaveBeenCalledWith('Cannot open "a"', 'missing: /g/a does not exist');
    expect(m.reload).not.toHaveBeenCalled();
    expect(localStorage.getItem('lastVault')).toBeNull();
    expect(target.querySelector('.vault-error')?.textContent).toContain('missing: /g/a does not exist');
  });

  // failure

  it('a click when the vault list cannot be read tells the user and opens nothing', async () => {
    const m: Mocks = mocks([vault('/g/a', 'a')]);
    await render(m);
    m.registry.list.mockRejectedValueOnce('cannot read the vault list /c/.vaults.json: expected value');
    (target.querySelector('.vault-main') as HTMLElement).click();
    await settle();
    expect(m.toasts.fail).toHaveBeenCalledWith('Could not read the vault list', 'cannot read the vault list /c/.vaults.json: expected value');
    expect(m.reload).not.toHaveBeenCalled();
  });

  it('an unreadable vault list shows its error in place of the list and tells the user', async () => {
    const m: Mocks = mocks();
    m.registry.list.mockRejectedValueOnce('cannot read the vault list /c/.vaults.json: expected value');
    await render(m);
    expect(m.toasts.fail).toHaveBeenCalledWith('Could not read the vault list', 'cannot read the vault list /c/.vaults.json: expected value');
    const list: string = target.querySelector('.vault-list')?.textContent ?? '';
    expect(list).toContain('cannot read the vault list /c/.vaults.json: expected value');
    expect(list).not.toContain('No vaults yet');
  });

  it('a refused pick tells the user and opens nothing', async () => {
    const m: Mocks = mocks();
    m.registry.pick.mockRejectedValueOnce('cannot save the vault list');
    await render(m);
    (target.querySelector('.open-vault') as HTMLButtonElement).click();
    await settle();
    expect(m.toasts.fail).toHaveBeenCalledWith('Could not add the vault', 'cannot save the vault list');
    expect(m.reload).not.toHaveBeenCalled();
  });

  it('a failed remove tells the user and keeps the vault as the last vault', async () => {
    localStorage.setItem('lastVault', '/g/a');
    const m: Mocks = mocks();
    m.registry.remove.mockRejectedValueOnce('cannot save the vault list');
    await render(m);
    await menu(0, 'Remove from list');
    expect(m.toasts.fail).toHaveBeenCalledWith('Could not remove "a" from the vault list', 'cannot save the vault list');
    expect(localStorage.getItem('lastVault')).toBe('/g/a');
  });

  it('a failed rename tells the user', async () => {
    const m: Mocks = mocks();
    m.registry.rename.mockRejectedValueOnce('no vault is listed at /g/a');
    await render(m);
    await rename(0, 'Alpha');
    expect(m.toasts.fail).toHaveBeenCalledWith('Could not rename "a"', 'no vault is listed at /g/a');
  });

});
