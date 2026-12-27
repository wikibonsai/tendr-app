/**
 * `Wizard.svelte` over platform.fs.listDirEntries: the non-markdown file list belongs to the
 * open picker. A closed wizard does no walk on an fs change, opening walks the vault once, a
 * burst of fs changes while open costs at most two walks, and a failed walk is logged as a
 * warning with no unhandled rejection
 */
import { describe, it, expect, beforeEach, afterEach, vi, type Mock } from 'vitest';
import { mount, unmount, flushSync, tick } from 'svelte';
import { writable } from 'svelte/store';
import type { Writable } from 'svelte/store';
import type * as synthesis from '@wikibonsai/synth-core';

import { CTX } from '$lib/gui/context';
import Wizard from '$lib/gui/wizard/Wizard.svelte';
import { reactiveProps } from '../tools/fixtures/reactive-props.svelte';
import { logged } from '../../fixtures/logged';

interface PendingWalk {
  resolve: (entries: synthesis.FileEntry[]) => void;
  reject: (error: Error) => void;
}

/** a listDirEntries stub whose walks the spec settles by hand */
interface DeferredWalk {
  list: Mock<(rootPath: string) => Promise<synthesis.FileEntry[]>>;
  pending: PendingWalk[];
}

function deferredWalk(): DeferredWalk {
  const pending: PendingWalk[] = [];
  const list: DeferredWalk['list'] = vi.fn((): Promise<synthesis.FileEntry[]> =>
                                             new Promise<synthesis.FileEntry[]>((resolve, reject): void => { pending.push({ resolve, reject }); })
                                           );
  return { list, pending };
}

interface Mounted {
  target: HTMLElement;
  props: { isOpen: boolean };
  instance: Record<string, unknown>;
}

type RejectionListener = (reason: unknown) => void;
interface RejectionEvents {
  on(event: 'unhandledRejection', listener: RejectionListener): void;
  off(event: 'unhandledRejection', listener: RejectionListener): void;
}

/** the spec tsconfig carries no node types */
const nodeProcess: RejectionEvents = (globalThis as unknown as { process: RejectionEvents }).process;

const VAULT: string = '/vault';

let mounted: Mounted | null = null;
let fsChanged: Writable<number> = writable(0);

function mountWizard(walk: DeferredWalk, isOpen: boolean = false): Mounted {
  const target: HTMLElement = document.createElement('div');
  document.body.appendChild(target);
  const props: { isOpen: boolean } = reactiveProps({ isOpen });
  fsChanged = writable(0);
  const synthConfig = {
    docTypeOpts: (): Record<string, unknown> => ({}),
    resolveMotif: (): Record<string, unknown> => ({ classes: [] }),
    vaultScope: (): { include: string[]; exclude: string[] } => ({ include: [], exclude: [] }),
  };
  const synthCaudex = {
    inst: () => ({ nodes: (): unknown[] => [] }),
    describeRef: (): { state: string } => ({ state: 'tended' }),
  };
  const instance: Record<string, unknown> = mount(Wizard, {
    target,
    props,
    context: new Map<string, unknown>([
      [CTX.SYNTH, { cmd: {}, config: synthConfig, caudex: synthCaudex }],
      [CTX.CAUDEX_SIGNALS, { revision: writable(1), ready: writable(true) }],
      [CTX.SETTINGS, writable({ path: VAULT })],
      [CTX.VAULT_CONFIG, { subscribe: writable({}).subscribe }],
      [CTX.NAVIGATE, {}],
      [CTX.PLATFORM, { fs: { listDirEntries: walk.list } }],
      [CTX.FILE_OPS, {}],
      [CTX.TOASTS, { fail: vi.fn() }],
      [CTX.FS_CHANGED, fsChanged],
      [CTX.IS_DARK, writable<boolean>(false)],
    ]),
  });
  mounted = { target, props, instance };
  flushSync();
  return mounted;
}

/** one fs change per bump, each flushed so the wizard sees it on its own */
function bumpFs(times: number): void {
  for (let i: number = 0; i < times; i++) {
    fsChanged.update((n: number): number => n + 1);
    flushSync();
  }
}

function typeQuery(target: HTMLElement, text: string): void {
  const input: HTMLInputElement = target.querySelector('.wizard-input') as HTMLInputElement;
  input.value = text;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  flushSync();
}

/** the result rows' names, without the create footer below them */
function resultNames(target: HTMLElement): (string | null)[] {
  return [...target.querySelectorAll('.wizard-results .wizard-item-filename')].map((el: Element): string | null => el.textContent);
}

async function settle(): Promise<void> {
  await tick();
  flushSync();
}

/** jsdom lacks scrollIntoView; the wizard scrolls its highlighted row into view */
beforeEach(() => {
  HTMLElement.prototype.scrollIntoView = (): void => {};
});

afterEach(() => {
  if (mounted) {
    unmount(mounted.instance);
    mounted.target.remove();
    mounted = null;
  }
  vi.restoreAllMocks();
});

describe('Wizard: the non-markdown file list', () => {

  it('closed: fs changes walk nothing', () => {
    const walk: DeferredWalk = deferredWalk();
    mountWizard(walk);
    bumpFs(3);
    expect(walk.list).not.toHaveBeenCalled();
  });

  it('opening walks the vault once', () => {
    const walk: DeferredWalk = deferredWalk();
    const m: Mounted = mountWizard(walk);
    expect(walk.list).not.toHaveBeenCalled();
    m.props.isOpen = true;
    flushSync();
    expect(walk.list).toHaveBeenCalledTimes(1);
    expect(walk.list).toHaveBeenCalledWith(VAULT);
  });

  it('open: a burst of fs changes costs at most two walks', async () => {
    const walk: DeferredWalk = deferredWalk();
    mountWizard(walk, true);
    expect(walk.list).toHaveBeenCalledTimes(1);
    bumpFs(5);
    expect(walk.list).toHaveBeenCalledTimes(1);
    walk.pending[0].resolve([]);
    await vi.waitFor((): void => { expect(walk.list).toHaveBeenCalledTimes(2); });
    walk.pending[1].resolve([]);
    await settle();
    expect(walk.list).toHaveBeenCalledTimes(2);
  });

  it('closing then reopening walks again, once', async () => {
    const walk: DeferredWalk = deferredWalk();
    const m: Mounted = mountWizard(walk, true);
    walk.pending[0].resolve([]);
    await settle();
    m.props.isOpen = false;
    flushSync();
    bumpFs(2);
    expect(walk.list).toHaveBeenCalledTimes(1);
    m.props.isOpen = true;
    flushSync();
    expect(walk.list).toHaveBeenCalledTimes(2);
  });

  it('the walk feeds file mode its non-markdown files', async () => {
    const walk: DeferredWalk = deferredWalk();
    const m: Mounted = mountWizard(walk, true);
    walk.pending[0].resolve([
      { path: `${VAULT}/pic.png`, name: 'pic.png', isFolder: false },
      { path: `${VAULT}/pic.md`, name: 'pic.md', isFolder: false },
      { path: `${VAULT}/pics`, name: 'pics', isFolder: true },
    ]);
    await settle();
    typeQuery(m.target, 'pic');
    expect(resultNames(m.target)).toEqual(['pic.png']);
  });

  it('error: a failed walk is logged as a warning and leaves no unhandled rejection', async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown): void => { unhandled.push(reason); };
    nodeProcess.on('unhandledRejection', onUnhandled);
    try {
      const walk: DeferredWalk = deferredWalk();
      mountWizard(walk, true);
      const failure: Error = new Error('walk failed');
      walk.pending[0].reject(failure);
      await new Promise<void>((resolve): void => { setTimeout(resolve, 0); });
      expect(logged('warn')).toContainEqual(expect.objectContaining({ tag: '[wizard]', args: ['failed to list non-markdown files:', failure] }));
      expect(unhandled).toEqual([]);
    } finally {
      nodeProcess.off('unhandledRejection', onUnhandled);
    }
  });

});
