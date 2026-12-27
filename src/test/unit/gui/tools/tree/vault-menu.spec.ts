/**
 * buildVaultMenu — the file-tree root vault-switcher dropdown model. Given the known
 * vaults + the current vault path, it yields: the OTHER vaults (current excluded, order
 * preserved) → a separator → "Create new vault" last. The separator is dropped when there
 * are no other vaults (nothing to separate). Pure + injected handlers, so the ordering,
 * exclusion, separator rule, and click wiring are all unit-pinned here
 */
import { describe, it, expect, vi } from 'vitest';
import { buildVaultMenu } from '$lib/gui/tools/tree/file/vault-menu';
import type { MenuEntry, MenuItem } from '$lib/gui/components/widget/ContextMenu.svelte';
import type { VaultInfo } from '$lib/system/types';

const isSep = (e: MenuEntry): boolean => 'separator' in e;
const items = (es: MenuEntry[]): MenuItem[] => es.filter((e: MenuEntry): e is MenuItem => !isSep(e));
const labels = (es: MenuEntry[]): string[] => items(es).map((e: MenuItem): string => e.label);

const VAULTS: VaultInfo[] = [
  { path: '/a', name: 'alpha', error: null },
  { path: '/b', name: 'beta', error: null },
  { path: '/c', name: 'gamma', error: null },
];

describe('buildVaultMenu', () => {

  it('lists the OTHER vaults (current excluded), order preserved, then a separator, then Create new vault', () => {
    const entries: MenuEntry[] = buildVaultMenu(VAULTS, '/b', { onswitch: () => {}, oncreate: () => {} });
    expect(labels(entries)).toEqual(['alpha', 'gamma', 'Create new vault']);
    // separator sits immediately before the final Create entry
    expect(isSep(entries[entries.length - 2])).toBe(true);
    expect((entries[entries.length - 1] as MenuItem).label).toBe('Create new vault');
    // exactly one separator
    expect(entries.filter(isSep)).toHaveLength(1);
  });

  it('no other vaults → NO separator, just Create new vault', () => {
    expect(buildVaultMenu([{ path: '/a', name: 'alpha', error: null }], '/a', { onswitch: () => {}, oncreate: () => {} })
      .filter(isSep)).toHaveLength(0);
    expect(labels(buildVaultMenu([], '/a', { onswitch: () => {}, oncreate: () => {} }))).toEqual(['Create new vault']);
  });

  it('current path absent from the list → every vault shows', () => {
    expect(labels(buildVaultMenu(VAULTS, '/nope', { onswitch: () => {}, oncreate: () => {} })))
      .toEqual(['alpha', 'beta', 'gamma', 'Create new vault']);
  });

  it('a vault entry switches to ITS path; Create entry fires oncreate', () => {
    const onswitch = vi.fn();
    const oncreate = vi.fn();
    const entries: MenuEntry[] = buildVaultMenu(VAULTS, '/b', { onswitch, oncreate });
    items(entries).find((e: MenuItem): boolean => e.label === 'gamma')!.onclick();
    expect(onswitch).toHaveBeenCalledWith('/c');
    items(entries).find((e: MenuItem): boolean => e.label === 'Create new vault')!.onclick();
    expect(oncreate).toHaveBeenCalledTimes(1);
    expect(onswitch).toHaveBeenCalledTimes(1); // Create never switches
  });

  it('falls back to the path when a vault has no name', () => {
    expect(labels(buildVaultMenu([{ path: '/x', name: '', error: null }], '/cur', { onswitch: () => {}, oncreate: () => {} })))
      .toEqual(['/x', 'Create new vault']);
  });

  it('a vault that cannot open this session shows, disabled', () => {
    const vaults: VaultInfo[] = [...VAULTS, { path: '/d', name: 'delta', error: 'could not grant: scope refused' }];
    const delta: MenuItem | undefined = items(buildVaultMenu(vaults, '/b', { onswitch: () => {}, oncreate: () => {} })).find((e: MenuItem): boolean => e.label === 'delta');
    expect(delta?.disabled).toBe(true);
    expect(items(buildVaultMenu(VAULTS, '/b', { onswitch: () => {}, oncreate: () => {} })).some((e: MenuItem): boolean => !!e.disabled)).toBe(false);
  });

  it('a vault that cannot open says why on hover; one that opens has no hover text', () => {
    const vaults: VaultInfo[] = [...VAULTS, { path: '/d', name: 'delta', error: 'missing: /d has no .tendr folder, so it is not a vault' }];
    const entries: MenuItem[] = items(buildVaultMenu(vaults, '/b', { onswitch: () => {}, oncreate: () => {} }));
    expect(entries.find((e: MenuItem): boolean => e.label === 'delta')?.title).toBe('missing: /d has no .tendr folder, so it is not a vault');
    expect(entries.find((e: MenuItem): boolean => e.label === 'alpha')?.title).toBeUndefined();
  });

});
