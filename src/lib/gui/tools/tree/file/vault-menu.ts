/**
 * the file-tree root vault-switcher dropdown model. The caret before the vault root
 * opens this: the OTHER known vaults (the current one excluded — you're already in it),
 * then a separator, then "Create new vault". Pure + injected handlers so VaultSwitcher
 * stays a thin shell over the (tested) ContextMenu. The separator only appears when there
 * is a vault list to separate Create from
 */
import type { MenuEntry } from '$lib/gui/components/widget/ContextMenu.svelte';
import type { VaultInfo } from '$lib/system/types';

export interface VaultMenuHandlers {
  /** switch the workspace to the vault at `path` */
  onswitch: (path: string) => void;
  /** start the new-vault flow (opens the create-vault modal in place) */
  oncreate: () => void;
}

export function buildVaultMenu(
  vaults: VaultInfo[],
  currentPath: string,
  handlers: VaultMenuHandlers,
): MenuEntry[] {
  const others: VaultInfo[] = vaults.filter((v: VaultInfo): boolean => v.path !== currentPath);
  // a vault that cannot open this session stays listed, disabled; its hover says why, as the vault page does
  const entries: MenuEntry[] = others.map((v: VaultInfo): MenuEntry => ({
    label: v.name || v.path,
    onclick: (): void => handlers.onswitch(v.path),
    disabled: v.error !== null,
    title: v.error ?? undefined,
  }));
  if (others.length > 0) { entries.push({ separator: true }); }
  entries.push({ label: 'Create new vault', onclick: (): void => handlers.oncreate() });
  return entries;
}
