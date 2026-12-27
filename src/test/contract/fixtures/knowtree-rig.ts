/**
 * the knowtree contract rig: Knowtree.svelte over a real synth on the harness's in-mem vault,
 * its caudex signals fed by the synth's own index changes, with fake timers standing in for the
 * clock. The synth composes with the tree settle window the app's own compose opts carry
 * (gui/build.ts), so a tree-affecting change builds once the changes pause, as in the app, and
 * `pause()` waits out that same window. The knowtree build failed toast is bridged to the
 * synth's index changes, its action revealing the knowtree through the rig's multiplex store,
 * as the app's init wires them. A spec calls `setupRig()` before each case and `teardownRig()`
 * after it
 */
import { vi } from 'vitest';
import { mount, unmount, flushSync } from 'svelte';
import { get, writable } from 'svelte/store';
import type { Unsubscriber, Writable } from 'svelte/store';

import type * as synthesis from '@wikibonsai/synth-core';

import { CONFIG_TOML, setupVault } from '../../feat/harness';
import type { VaultHandle } from '../../feat/harness';
import { createMockPlatform } from '../../unit/host/mock';
import type { PlatformAdapter } from '$lib/system/types';
import { buildComposeOpts } from '$lib/gui/build';
import type { CoreWiring } from '$lib/gui/build';
import { CTX } from '$lib/gui/context';
import type { CaudexSignals, DocumentsStore, MultiplexStore } from '$lib/gui/context';
import {
  createCaudexSignals,
  createConfigSignals,
  createConfigStore,
  createDocumentsStore,
  createSettingsStore,
  createSidebars,
  createStateFiles,
} from '$lib/gui/state';
import { createDragDropIndicator } from '$lib/gui/state';
import type { FileConflict, Sidebars, StateFiles } from '$lib/gui/state';
import { createLogReveal } from '$lib/gui/state/log-reveal';
import type { LogReveal } from '$lib/gui/state/log-reveal';
import { createMultiplexStore } from '$lib/gui/multiplex/store';
import { createHoverService } from '$lib/gui/interact/hover';
import { createConfirm } from '$lib/gui/interact/confirm';
import { createToasts } from '$lib/gui/interact/toast';
import type { Toast, ToastController } from '$lib/gui/interact/toast';
import { bridgeKnowtreeToast } from '$lib/gui/interact/knowtree-toast';
import { revealKnowtreeLog } from '$lib/gui/tools/tree/know/reveal-log';
import { deserializeViewStates } from '$lib/gui/tools/tool-state';
import Knowtree from '$lib/gui/tools/tree/know/Knowtree.svelte';
import { rigFocusItem } from '../../unit/gui/fixtures/focus-item';

type TreeSettle = NonNullable<synthesis.ComposeOpts['treeSettle']>;

/** the badge at the root row's right end: its severity, its count (null = the sigil alone), its accessible name */
export interface BadgeView {
  kind: 'error' | 'warn';
  count: number | null;
  label: string;
}

export interface Rig {
  vault: VaultHandle;
  toasts: ToastController;
  multiplex: MultiplexStore;
  /** the request to open the file tree's index log, as the rig's world holds it */
  indexLogReveal: LogReveal;
  /** the loader shows in the toolbar */
  loader: () => boolean;
  /** the full size sprout loader stands in for the tree */
  fullLoader: () => boolean;
  /** the full size sprout loader showed at any point since the rig mounted */
  fullLoaderShown: () => boolean;
  /** the badge in the toolbar; null when none shows */
  badge: () => BadgeView | null;
  /** the error badge shows in the toolbar: the last build failed */
  failed: () => boolean;
  /** click the badge (it opens or closes the popover), then render */
  clickBadge: () => void;
  /** the popover's text; null while it is closed */
  popover: () => string | null;
  /** the toolbar's root row is selected as the create target */
  rootSelected: () => boolean;
  /** the toolbar's root name; null when no toolbar shows */
  root: () => string | null;
  /** the shown tree rows, in order */
  rows: () => string[];
  /** the build error the view body shows when no tree stands; null otherwise */
  body: () => string | null;
  /** the body's "Show in file tree" button shows (the index is refused) */
  showInFileTree: () => boolean;
  /** click the body's "Show in file tree" button, then render; a missing one throws */
  clickShowInFileTree: () => void;
  /** the knowtree build failed toast, while it stands */
  knowtreeToast: () => Toast | undefined;
  /** click the knowtree build failed toast, then render; no toast throws */
  clickToast: () => Promise<void>;
  /** the knowtree tab is the active item of its pane */
  knowtreeActive: () => boolean;
  destroy: () => void;
}

class StubResizeObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

/** the knowtree's pane item: its view state starts with nothing collapsed, so every row shows */
const ITEM: string = 'knowtree-pane';

/** the tree settle window the app composes synth with: its compose opts over its own stores */
function appTreeSettle(): TreeSettle {
  const platform: PlatformAdapter = createMockPlatform();
  const toasts: ToastController = createToasts();
  const stateFiles: StateFiles = createStateFiles({
    exists: (path: string): Promise<boolean> => platform.fs.exists(path),
    readTextFile: (path: string): Promise<string> => platform.fs.readTextFile(path),
  });
  const documents: DocumentsStore = createDocumentsStore(platform, toasts.fail);
  const wiring: CoreWiring = {
    documents,
    multiplex: createMultiplexStore((keep: Set<string>): string[] => documents.pruneExcept(keep)),
    settings: createSettingsStore(platform, toasts.standing('settings-save', 'Could not save settings'), toasts.fail, toasts.notify, stateFiles),
    fsChanged: writable<number>(0),
    fileConflicts: writable<FileConflict[]>([]),
    onConfig: createConfigSignals().onChange,
    onIndex: createCaudexSignals().onChange,
  };
  const settle: synthesis.ComposeOpts['treeSettle'] = buildComposeOpts(wiring).treeSettle;
  if (!settle) throw new Error('the app composes synth with no tree settle window');
  return settle;
}

/** whether an added node is the full size sprout loader or holds it */
function holdsFullLoader(node: Node): boolean {
  if (!(node instanceof Element)) return false;
  const full: string = '.sprout-loader:not(.mini)';
  return node.matches(full) || (node.querySelector(full) !== null);
}

/** click the element the selector finds in the rig, then render; a missing one throws */
function click(target: HTMLElement, selector: string): void {
  const el: HTMLElement | null = target.querySelector<HTMLElement>(selector);
  if (!el) throw new Error(`nothing to click: ${selector}`);
  el.click();
  flushSync();
}

function readBadge(target: HTMLElement): BadgeView | null {
  const badge: HTMLElement | null = target.querySelector<HTMLElement>('[data-testid="knowtree-badge"]');
  if (!badge) return null;
  const count: string | undefined = badge.querySelector('.count')?.textContent ?? undefined;
  return {
    kind: badge.classList.contains('error') ? 'error' : 'warn',
    count: count === undefined ? null : Number(count),
    label: badge.getAttribute('aria-label') ?? '',
  };
}

export async function rig(seed: Record<string, string>): Promise<Rig> {
  const caudex: CaudexSignals = createCaudexSignals();
  const vault: VaultHandle = await setupVault({ seed, onIndex: caudex.onChange, treeSettle: appTreeSettle() });
  const toasts: ToastController = createToasts();
  const multiplex: MultiplexStore = createMultiplexStore((): void => {});
  const sidebars: Sidebars = createSidebars();
  const indexLogReveal: LogReveal = createLogReveal();
  const knowtreeLogReveal: LogReveal = createLogReveal();
  const unbridge: Unsubscriber = bridgeKnowtreeToast(caudex.treeRevision, vault.synth.caudex, toasts, async (): Promise<void> => {
    revealKnowtreeLog(multiplex, knowtreeLogReveal, sidebars);
  });
  const settings: Writable<Settings> = writable({ wikilinks: { linkDisplay: 'filename' } } as Settings);
  const context: Map<string, unknown> = new Map<string, unknown>([
    [CTX.CAUDEX_SIGNALS, caudex],
    [CTX.SYNTH, vault.synth],
    [CTX.DOCUMENTS, writable({})],
    [CTX.SETTINGS, settings],
    [CTX.VAULT_CONFIG, createConfigStore(createConfigSignals())],
    [CTX.CONFIRM, createConfirm({ isSilenced: (): boolean => false, setSilenced: (): void => {} })],
    // no registered tools: no per-view hover gates
    [CTX.HOVER, createHoverService({ caudex: vault.synth.caudex, settings, tool: (): undefined => undefined })],
    [CTX.NAVIGATE, { openByFilename: async (): Promise<void> => {} }],
    [CTX.FILE_OPS, vault.fileOps],
    [CTX.MULTIPLEX, multiplex],
    [CTX.SIDEBARS, sidebars],
    [CTX.INDEX_LOG_REVEAL, indexLogReveal],
    [CTX.KNOWTREE_LOG_REVEAL, knowtreeLogReveal],
    [CTX.DRAG_DROP_INDICATOR, createDragDropIndicator()],
    [CTX.IS_DARK, writable<boolean>(false)],
    [CTX.ACTIVE_NODE_ID, writable<string>('')],
    [CTX.ACTIVE_NODE_ID_WITH_EDITOR, writable<string>('')],
    [CTX.TOASTS, toasts],
    [CTX.FOCUS_ITEM, rigFocusItem(writable(''))],
  ]);
  const target: HTMLElement = document.body.appendChild(document.createElement('div'));
  const instance: Record<string, unknown> = mount(Knowtree, { target, props: { activeItemId: ITEM }, context });
  await settle();
  // every node added from here: a full size loader that shows and leaves between two looks still counts
  let fullLoaderShown: boolean = false;
  const watch = (records: MutationRecord[]): void => {
    for (const record of records) {
      if ([...record.addedNodes].some(holdsFullLoader)) fullLoaderShown = true;
    }
  };
  const observer: MutationObserver = new MutationObserver(watch);
  observer.observe(target, { childList: true, subtree: true });
  return {
    vault,
    toasts,
    multiplex,
    indexLogReveal,
    loader: (): boolean => target.querySelector('[data-testid="knowtree-loader"]') !== null,
    fullLoader: (): boolean => target.querySelector('.knowtree-content .sprout-loader') !== null,
    fullLoaderShown: (): boolean => {
      watch(observer.takeRecords());
      return fullLoaderShown;
    },
    badge: (): BadgeView | null => readBadge(target),
    failed: (): boolean => readBadge(target)?.kind === 'error',
    clickBadge: (): void => click(target, '[data-testid="knowtree-badge"]'),
    popover: (): string | null => target.querySelector('[data-testid="knowtree-popover"] .popover-body')?.textContent ?? null,
    rootSelected: (): boolean => target.querySelector('.root-cell.selected') !== null,
    root: (): string | null => target.querySelector('.root-name')?.textContent ?? null,
    rows: (): string[] => [...target.querySelectorAll('.tree-cell[data-node-name]')]
      .map((el: Element): string => el.getAttribute('data-node-name') ?? ''),
    body: (): string | null => target.querySelector('[data-testid="knowtree-error"] .build-error-text')?.textContent ?? null,
    showInFileTree: (): boolean => target.querySelector('[data-testid="knowtree-show-file-tree"]') !== null,
    clickShowInFileTree: (): void => click(target, '[data-testid="knowtree-show-file-tree"]'),
    knowtreeToast: (): Toast | undefined => get(toasts.toasts).find((t: Toast): boolean => t.key === 'knowtree'),
    clickToast: async (): Promise<void> => {
      const toast: Toast | undefined = get(toasts.toasts).find((t: Toast): boolean => t.key === 'knowtree');
      if (!toast) throw new Error('no knowtree build failed toast to click');
      await toasts.act(toast.id);
      flushSync();
    },
    knowtreeActive: (): boolean => {
      const node: MultiplexNode | null = multiplex.findFirstNodeWithViewType('Knowtree');
      const itemId: string | undefined = node?.itemIds?.find((id: string): boolean => multiplex.getItemType(id) === 'Knowtree');
      return node !== null && itemId !== undefined && node.activeItemId === itemId;
    },
    destroy: (): void => {
      observer.disconnect();
      unbridge();
      unmount(instance);
      target.remove();
    },
  };
}

/** let the index changes and the tree reads land, then render; the clock stays where it is */
export async function settle(): Promise<void> {
  for (let i: number = 0; i < 3; i++) {
    flushSync();
    await vi.advanceTimersByTimeAsync(0);
  }
  flushSync();
}

/** let the app's quiet window pass, then render */
export async function pause(): Promise<void> {
  await vi.advanceTimersByTimeAsync(appTreeSettle().quietMs);
  await settle();
}

/** write `[knowtree] root` to config.toml and reload it, as a save in the settings does */
export function configureRoot(v: VaultHandle, root: string): Promise<void> {
  const config: string = CONFIG_TOML
                       + '\n'
                       + '[knowtree]\n'
                       + `root = "${root}"\n`;
  v.files.set('/vault/config.toml', config);
  return v.synth.reload();
}

/** the clock, the layout jsdom lacks, and stored state, fresh for each case */
export function setupRig(): void {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  vi.stubGlobal('ResizeObserver', StubResizeObserver);
  // the tree's scroller has room for every row
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement): number {
    return this.classList.contains('vtree') ? 600 : 0;
  });
  localStorage.clear();
  deserializeViewStates({ [ITEM]: { collapsed: [] } });
}

export function teardownRig(): void {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
}
