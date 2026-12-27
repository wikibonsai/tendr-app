import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { mount, unmount, flushSync, tick } from 'svelte';
import { writable } from 'svelte/store';

import { CTX } from '$lib/gui/context';
import { createVaultSwitch } from '$lib/gui/state/vaults';
import type { VaultInfo, VaultTarget } from '$lib/system/types';

const goto = vi.fn();
vi.mock('$app/navigation', () => ({ goto: (...args: unknown[]): unknown => goto(...args) }));

import VaultSwitcher from '$lib/gui/tools/tree/file/VaultSwitcher.svelte';
import { logged } from '../../../../fixtures/logged';

/**
 * "Create new vault" in the workspace file tree's vault switcher opens the
 * "Create a new vault" modal right there in the workspace. It must NOT route to
 * the vault manager view. A created vault is added to the vault list and opened
 * through the app's vault switch (flush, lastVault, reload)
 */

function mocks(others: VaultInfo[] = []) {
  const current: VaultInfo = { path: '/vaults/current', name: 'current', error: null };
  const list = writable<VaultInfo[]>([current, ...others]);
  const vaults = {
    subscribe: list.subscribe,
    load: vi.fn().mockResolvedValue(undefined),
    addInLocation: vi.fn(async (name: string): Promise<VaultInfo> => {
      const added: VaultInfo = { path: `/vaults/${name}`, name, error: null };
      list.set([current, added]);
      return added;
    }),
    remove: vi.fn(async (): Promise<void> => { list.set([current]); }),
    pick: vi.fn(async (): Promise<VaultInfo | null> => null),
    rename: vi.fn(async (): Promise<void> => {}),
  };
  const settings = writable({ path: '/vaults/current' });
  const documents = { flushAll: vi.fn().mockResolvedValue(undefined) };
  const platform = {
    vaults: {
      pickLocation: vi.fn().mockResolvedValue('/vaults'),
      probeInLocation: vi.fn(async (_name: string): Promise<VaultTarget> => ({ exists: false, nonEmpty: false, isVault: false })),
    },
  };
  const synth = {
    starters: vi.fn().mockResolvedValue({ live: true, starters: [] }),
    cmd: { init: vi.fn().mockResolvedValue(undefined) },
  };
  const toasts = { fail: vi.fn() };
  const reload = vi.fn();
  return { current, list, vaults, settings, documents, platform, synth, toasts, reload };
}

function other(error: string | null = null): VaultInfo {
  return { path: '/vaults/other', name: 'other', error };
}

type Mocks = ReturnType<typeof mocks>;

let target: HTMLElement;
let instance: Record<string, unknown> | null = null;

function render(m: Mocks): void {
  target = document.body.appendChild(document.createElement('div'));
  const context: Map<string, unknown> = new Map();
  context.set(CTX.VAULTS, m.vaults);

  context.set(CTX.SETTINGS, m.settings);

  context.set(CTX.VAULT_SWITCH, createVaultSwitch({
    vaults: m.vaults,
    closeTabs: async (): Promise<boolean> => true,
    flush: m.documents.flushAll,
    persistDocuments: async (): Promise<void> => {},
    reload: m.reload,
    fail: m.toasts.fail,
  }));

  context.set(CTX.PLATFORM, m.platform);

  context.set(CTX.SYNTH, m.synth);

  context.set(CTX.TOASTS, m.toasts);
  instance = mount(VaultSwitcher, { target, context });
  flushSync();
}

function chooseCreate(): void {
  (target.querySelector('button') as HTMLButtonElement).click();
  flushSync();
  const create: HTMLElement | undefined = [...target.querySelectorAll('.context-menu li')]
    .find((li: Element): boolean => li.textContent?.trim() === 'Create new vault') as HTMLElement | undefined;
  expect(create).toBeDefined();
  create?.click();
  flushSync();
}

function openMenu(): void {
  (target.querySelector('button') as HTMLButtonElement).click();
  flushSync();
}

function menuItem(label: string): HTMLElement | undefined {
  return [...target.querySelectorAll('.context-menu li')]
    .find((li: Element): boolean => li.textContent?.trim() === label) as HTMLElement | undefined;
}

async function settle(): Promise<void> {
  for (let i: number = 0; i < 5; i++) { await tick(); await Promise.resolve(); }
  flushSync();
}

/** fill name + location, then press Create */
async function initVault(name: string): Promise<void> {
  (target.querySelector('#gi-location') as HTMLButtonElement).click();
  await settle();
  const input: HTMLInputElement = target.querySelector('#gi-name') as HTMLInputElement;
  input.value = name;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  await settle();
  (target.querySelector('.init-cta') as HTMLButtonElement).click();
  await settle();
}

beforeEach(() => {
  goto.mockClear();
  localStorage.removeItem('lastVault');
});

afterEach(() => {
  if (instance) { void unmount(instance); }
  instance = null;
  target?.remove();
  vi.restoreAllMocks();
});

describe('VaultSwitcher: Create new vault', () => {

  it('opens the create-vault modal in place, without routing to the vault manager', () => {
    render(mocks());
    chooseCreate();
    expect(target.querySelector('.init-container h2')?.textContent).toBe('Create a new vault');
    expect(goto).not.toHaveBeenCalled();
  });

  it('loads the starters for the modal', async () => {
    const m: Mocks = mocks();
    render(m);
    chooseCreate();
    await settle();
    expect(m.synth.starters).toHaveBeenCalledOnce();
  });

  it('an initialized vault is added, then opened through the switch path', async () => {
    const m: Mocks = mocks();
    render(m);
    chooseCreate();
    await initVault('fresh');
    expect(m.vaults.addInLocation).toHaveBeenCalledWith('fresh');
    expect(m.synth.cmd.init).toHaveBeenCalledWith('/vaults/fresh');
    expect(m.documents.flushAll).toHaveBeenCalledOnce();
    expect(localStorage.getItem('lastVault')).toBe('/vaults/fresh');
    expect(goto).not.toHaveBeenCalled();
  });

  it('a rejected init shows in the modal error row and switches nothing', async () => {
    const m: Mocks = mocks();
    m.synth.cmd.init.mockRejectedValueOnce(new Error('target not empty'));
    render(m);
    chooseCreate();
    await initVault('full');
    expect(target.querySelector('.init-error')?.textContent).toContain('target not empty');
    expect(target.querySelector('.init-container')).not.toBeNull();
    expect(m.vaults.remove).toHaveBeenCalledWith('/vaults/full');
    expect(m.documents.flushAll).not.toHaveBeenCalled();
    expect(localStorage.getItem('lastVault')).toBeNull();
  });

  it('reports a starters failure without blocking the modal', async () => {
    const m: Mocks = mocks();
    m.synth.starters.mockRejectedValueOnce(new Error('registry down'));
    render(m);
    chooseCreate();
    await settle();
    expect(logged('error')).toContainEqual(expect.objectContaining({ tag: '[vault]', args: ['could not list starters:', expect.objectContaining({ message: 'registry down' })] }));
    expect(target.querySelector('.init-container')).not.toBeNull();
  });

});

describe('VaultSwitcher: switch vault', () => {

  // success

  it('switching to a listed vault flushes the open buffers, remembers it, and reloads into it', async () => {
    const m: Mocks = mocks([other()]);
    render(m);
    openMenu();
    await settle();
    menuItem('other')?.click();
    await settle();
    expect(m.toasts.fail).not.toHaveBeenCalled();
    expect(m.documents.flushAll).toHaveBeenCalledOnce();
    expect(localStorage.getItem('lastVault')).toBe('/vaults/other');
  });

  // warn

  it('WARN: opening the menu reads the vault list fresh, and a vault the host now lists as missing shows disabled', async () => {
    const m: Mocks = mocks([other()]);
    m.vaults.load.mockImplementationOnce(async (): Promise<void> => {
      m.list.set([m.current, other('missing: /vaults/other does not exist')]);
    });
    render(m);
    openMenu();
    await settle();
    expect(m.vaults.load).toHaveBeenCalledOnce();
    expect(menuItem('other')?.classList.contains('disabled')).toBe(true);
  });

  // error

  it('switching to a vault whose folder was deleted since the menu opened refuses, naming the path, and switches nothing', async () => {
    const m: Mocks = mocks([other()]);
    render(m);
    openMenu();
    await settle();
    m.vaults.load.mockImplementationOnce(async (): Promise<void> => {
      m.list.set([m.current, other('missing: /vaults/other does not exist')]);
    });
    menuItem('other')?.click();
    await settle();
    expect(m.toasts.fail).toHaveBeenCalledWith('Cannot open "other"', 'missing: /vaults/other does not exist');
    expect(m.documents.flushAll).not.toHaveBeenCalled();
    expect(localStorage.getItem('lastVault')).toBeNull();
  });

  // failure

  it('FAILURE: opening the menu when the vault list cannot be read tells the user', async () => {
    const m: Mocks = mocks([other()]);
    m.vaults.load.mockRejectedValueOnce('cannot read the vault list /c/.vaults.json: expected value');
    render(m);
    openMenu();
    await settle();
    expect(m.toasts.fail).toHaveBeenCalledWith('Could not read the vault list', 'cannot read the vault list /c/.vaults.json: expected value');
  });

  it('FAILURE: switching when the vault list cannot be read tells the user and switches nothing', async () => {
    const m: Mocks = mocks([other()]);
    render(m);
    openMenu();
    await settle();
    m.vaults.load.mockRejectedValueOnce('cannot read the vault list /c/.vaults.json: expected value');
    menuItem('other')?.click();
    await settle();
    expect(m.toasts.fail).toHaveBeenCalledWith('Could not read the vault list', 'cannot read the vault list /c/.vaults.json: expected value');
    expect(m.documents.flushAll).not.toHaveBeenCalled();
    expect(localStorage.getItem('lastVault')).toBeNull();
  });

});
