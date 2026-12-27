/**
 * the file tree's index log over a refused index: the badge on the vault row counts the files
 * that share a filename, and its popover lists each shared filename with its paths. Clicking
 * the refused index toast brings the file tree tab forward and opens the popover; a click on
 * a path reveals that file and the popover stays open. The index has no warning tier: it is
 * refused or clean, and a clean index shows no badge.
 *
 * The rig is FileTreeStatus.svelte fed the index state of a real synth on the harness's in-mem
 * vault, as FileTree.svelte feeds it, with the refused index toast bridged to that synth's index
 * changes and its action revealing the log through the default layout's multiplex store, as
 * the app's init wires them. A failed build is read from a stub index source, since the harness
 * vault cannot make its scan fail
 */
import { describe, it, expect, afterEach } from 'vitest';
import { mount, unmount, flushSync } from 'svelte';
import { get } from 'svelte/store';
import type { Unsubscriber } from 'svelte/store';

import { setupVault } from '../feat/harness';
import type { VaultHandle } from '../feat/harness';
import type { CaudexSignals, MultiplexStore } from '$lib/gui/context';
import { createCaudexSignals } from '$lib/gui/state/caudex';
import { createLogReveal } from '$lib/gui/state/log-reveal';
import type { LogReveal } from '$lib/gui/state/log-reveal';
import { createSidebars } from '$lib/gui/state/sidebars';
import type { Sidebars } from '$lib/gui/state/sidebars';
import { createMultiplexStore } from '$lib/gui/multiplex/store';
import { bridgeIndexToast } from '$lib/gui/interact/index-toast';
import type { IndexErrorSource } from '$lib/gui/interact/index-toast';
import { createToasts } from '$lib/gui/interact/toast';
import type { Toast, ToastController } from '$lib/gui/interact/toast';
import { revealIndexLog } from '$lib/gui/tools/tree/file/reveal-log';
import FileTreeStatus from '$lib/gui/tools/tree/file/FileTreeStatus.svelte';

const REFUSED: Record<string, string> = {
  '/vault/a/dup.md': '# one\n',
  '/vault/b/dup.md': '# two\n',
};

const CLEAN: Record<string, string> = {
  '/vault/a/dup.md': '# one\n',
};

/** the badge on the vault row: its count (null = the sigil alone) and its accessible name */
interface BadgeView {
  count: number | null;
  label: string;
}

// rig

interface Rig {
  /** click the refused index toast, then render; no toast throws */
  clickToast: () => Promise<void>;
  /** the badge; null when none shows */
  badge: () => BadgeView | null;
  /** click the badge, then render */
  clickBadge: () => void;
  /** the popover's text; null while it is closed */
  popover: () => string | null;
  /** the path buttons the popover lists, vault-relative */
  paths: () => string[];
  /** click the path with this label, then render; a missing one throws */
  clickPath: (label: string) => void;
  /** the uris the tree was asked to reveal, in order */
  revealed: string[];
  /** the file tree tab is the active item of its pane */
  fileTreeActive: () => boolean;
  /** the file tree leaves its pane: its status unmounts */
  leave: () => void;
  /** the file tree mounts in its pane again (a tab switch back, a tab opened just now) */
  enter: () => void;
  destroy: () => void;
}

let rigs: Rig[] = [];

async function rig(seed: Record<string, string>, failed: string | null = null): Promise<Rig> {
  const caudex: CaudexSignals = createCaudexSignals();
  const vault: VaultHandle = await setupVault({ seed, onIndex: caudex.onChange });
  const stub: IndexErrorSource = { indexError: (): string | null => failed, duplicates: (): [] => [] };
  const source: IndexErrorSource = (failed === null) ? vault.synth.caudex : stub;
  const toasts: ToastController = createToasts();
  const multiplex: MultiplexStore = createMultiplexStore((): void => {});
  const sidebars: Sidebars = createSidebars();
  const indexLogReveal: LogReveal = createLogReveal();
  const unbridge: Unsubscriber = bridgeIndexToast(caudex.treeRevision, source, toasts, async (): Promise<void> => {
    revealIndexLog(multiplex, indexLogReveal, sidebars);
  });
  const revealed: string[] = [];
  const target: HTMLElement = document.body.appendChild(document.createElement('div'));
  function mountStatus(): Record<string, unknown> {
    return mount(FileTreeStatus, {
      target,
      props: {
        error: source.indexError(),
        duplicates: source.duplicates(),
        rootPath: '/vault',
        onreveal: (path: string): void => { revealed.push(path); },
        logReveal: indexLogReveal,
      },
    });
  }
  let instance: Record<string, unknown> | null = mountStatus();
  flushSync();
  const r: Rig = {
    clickToast: async (): Promise<void> => {
      const toast: Toast | undefined = get(toasts.toasts).find((t: Toast): boolean => t.key === 'index');
      if (!toast) throw new Error('no refused index toast to click');
      await toasts.act(toast.id);
      flushSync();
    },
    badge: (): BadgeView | null => {
      const badge: HTMLElement | null = target.querySelector<HTMLElement>('[data-testid="index-badge"]');
      if (!badge) return null;
      const count: string | undefined = badge.querySelector('.count')?.textContent ?? undefined;
      return { count: count === undefined ? null : Number(count), label: badge.getAttribute('aria-label') ?? '' };
    },
    clickBadge: (): void => {
      const badge: HTMLElement | null = target.querySelector<HTMLElement>('[data-testid="index-badge"]');
      if (!badge) throw new Error('no index badge to click');
      badge.click();
      flushSync();
    },
    popover: (): string | null => target.querySelector('[data-testid="index-popover"] .popover-body')?.textContent ?? null,
    paths: (): string[] => [...target.querySelectorAll('[data-testid="index-popover"] .path')]
      .map((el: Element): string => el.textContent ?? ''),
    clickPath: (label: string): void => {
      const paths: HTMLElement[] = [...target.querySelectorAll<HTMLElement>('[data-testid="index-popover"] .path')];
      const path: HTMLElement | undefined = paths.find((el: HTMLElement): boolean => el.textContent === label);
      if (!path) throw new Error(`no path to click: ${label}`);
      path.click();
      flushSync();
    },
    revealed,
    fileTreeActive: (): boolean => {
      const node: MultiplexNode | null = multiplex.findFirstNodeWithViewType('FileTree');
      const itemId: string | undefined = node?.itemIds?.find((id: string): boolean => multiplex.getItemType(id) === 'FileTree');
      return node !== null && itemId !== undefined && node.activeItemId === itemId;
    },
    leave: (): void => {
      if (instance) unmount(instance);
      instance = null;
      flushSync();
    },
    enter: (): void => {
      instance = mountStatus();
      flushSync();
    },
    destroy: (): void => {
      unbridge();
      if (instance) unmount(instance);
      target.remove();
    },
  };
  rigs.push(r);
  return r;
}

afterEach(() => {
  for (const r of rigs) r.destroy();
  rigs = [];
});

describe('the refused index toast opens the file tree\'s index log, whose paths reveal each copy', () => {

  // happy path

  it('happy path: the badge counts the files that share a filename, and the toast click brings the file tree forward with the popover open', async () => {
    const r: Rig = await rig(REFUSED);
    expect(r.badge()).toEqual({ count: 2, label: '2 files share a filename: open the index log' });
    expect(r.popover()).toBeNull();

    await r.clickToast();

    expect(r.fileTreeActive()).toBe(true);
    expect(r.popover()).toContain('links find notes by filename');
    expect(r.popover()).toContain('"dup"');
    expect(r.paths()).toEqual(['a/dup.md', 'b/dup.md']);
    expect(r.popover()).toContain('rename or delete one of the copies');
  });

  it('happy path: a click on a path reveals that file, and the popover stays open', async () => {
    const r: Rig = await rig(REFUSED);
    r.clickBadge();

    r.clickPath('b/dup.md');

    expect(r.revealed).toEqual(['/vault/b/dup.md']);
    expect(r.paths()).toEqual(['a/dup.md', 'b/dup.md']);
  });

  // edge case

  it('edge case: the toast click over the open popover leaves it open', async () => {
    const r: Rig = await rig(REFUSED);
    r.clickBadge();
    expect(r.paths()).toEqual(['a/dup.md', 'b/dup.md']);

    await r.clickToast();

    expect(r.paths()).toEqual(['a/dup.md', 'b/dup.md']);
  });

  it('edge case: a file tree that mounts after the toast click opens its log', async () => {
    const r: Rig = await rig(REFUSED);
    r.leave();

    await r.clickToast();
    r.enter();

    expect(r.paths()).toEqual(['a/dup.md', 'b/dup.md']);
  });

  it('edge case: a file tree that mounts again does not reopen the log it took', async () => {
    const r: Rig = await rig(REFUSED);
    await r.clickToast();
    expect(r.paths()).toEqual(['a/dup.md', 'b/dup.md']);

    r.leave();
    r.enter();

    expect(r.badge()).toEqual({ count: 2, label: '2 files share a filename: open the index log' });
    expect(r.popover()).toBeNull();
  });

  it('edge case: a clean index shows no badge', async () => {
    const r: Rig = await rig(CLEAN);
    expect(r.badge()).toBeNull();
    expect(r.popover()).toBeNull();
  });

  // error

  it('error: a failed build shows the sigil alone, and the toast click opens the popover with its message', async () => {
    const r: Rig = await rig(CLEAN, 'scan failed: parse down');
    expect(r.badge()).toEqual({ count: null, label: 'the index build failed: open the index log' });

    await r.clickToast();

    expect(r.popover()).toBe('scan failed: parse down');
    expect(r.paths()).toEqual([]);
  });

});
