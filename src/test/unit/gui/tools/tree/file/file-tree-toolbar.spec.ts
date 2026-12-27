/**
 * the file tree toolbar's root row corner (gui/tools/tree/file/FileTreeToolbar.svelte): while
 * the index opens or rebuilds the mini sprout loader takes the corner; once it lands, the
 * status badge shows there for a refused index, and nothing for a clean one. FileTree.svelte
 * feeds `loading` from the caudex signals and the index state from the caudex core
 */
import { describe, it, expect, afterEach } from 'vitest';
import { mount, unmount, flushSync } from 'svelte';
import { writable } from 'svelte/store';

import { CTX } from '$lib/gui/context';
import type { VaultInfo } from '$lib/system/types';
import FileTreeToolbar from '$lib/gui/tools/tree/file/FileTreeToolbar.svelte';
import { createLogReveal } from '$lib/gui/state/log-reveal';
import { createToasts } from '$lib/gui/interact/toast';

interface Corner {
  loader: boolean;
  badge: string | null;
}

interface CornerProps {
  loading: boolean;
  error: string | null;
  duplicates: { filename: string; uris: string[] }[];
}

const DUP = { filename: 'dup', uris: ['/vault/a/dup.md', '/vault/b/dup.md'] };

let teardowns: Array<() => void> = [];

/** what the root row's corner holds: the loader, and the badge's accessible name */
function corner(props: CornerProps): Corner {
  const target: HTMLElement = document.body.appendChild(document.createElement('div'));
  const instance: Record<string, unknown> = mount(FileTreeToolbar, {
    target,
    context: new Map<string, unknown>([
      [CTX.VAULTS, writable<VaultInfo[]>([])],
      [CTX.SETTINGS, writable({ path: '/vault' })],
      [CTX.VAULT_SWITCH, async (): Promise<void> => {}],
      [CTX.PLATFORM, {}],
      [CTX.SYNTH, {}],
      [CTX.TOASTS, createToasts()],
    ]),
    props: {
      rootName: 'vault',
      rootPath: '/vault',
      follow: true,
      ontogglefollow: (): void => {},
      onexpandall: (): void => {},
      oncollapseall: (): void => {},
      oncreatefolder: (): void => {},
      oncreatefile: (): void => {},
      logReveal: createLogReveal(),
      ...props,
    },
  });
  flushSync();
  teardowns.push((): void => { unmount(instance); target.remove(); });
  return {
    loader: target.querySelector('.root-trailing [data-testid="index-loader"] .sprout-loader.mini') !== null,
    badge: target.querySelector('.root-trailing [data-testid="index-badge"]')?.getAttribute('aria-label') ?? null,
  };
}

afterEach(() => {
  for (const t of teardowns) t();
  teardowns = [];
});

describe('the file tree root row corner', () => {

  it('shows the mini sprout loader while the index opens or rebuilds, and no badge', () => {
    expect(corner({ loading: true, error: 'duplicate filenames: ...', duplicates: [DUP] })).toEqual({ loader: true, badge: null });
  });

  it('shows the status badge once a refused index lands', () => {
    expect(corner({ loading: false, error: 'duplicate filenames: ...', duplicates: [DUP] })).toEqual({
      loader: false,
      badge: '2 files share a filename: open the index log',
    });
  });

  // edge

  it('shows nothing once a clean index lands', () => {
    expect(corner({ loading: false, error: null, duplicates: [] })).toEqual({ loader: false, badge: null });
  });

  it('shows the loader over a clean index that rebuilds', () => {
    expect(corner({ loading: true, error: null, duplicates: [] })).toEqual({ loader: true, badge: null });
  });

});
