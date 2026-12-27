/**
 * vault switch: the workspace switches vaults by reloading the page in a window that is
 * already showing, so what the page paints before the new vault's settings and config load is
 * what the user sees. Both switch paths, the workspace vault switcher and the vault page, go
 * through the app's one vault switch (gui/state/vaults.ts), which reloads into the workspace
 * route. Three things hold through the reload:
 *
 * - the theme: every paint of the theme (gui/state/theme-paint.ts) remembers it in
 *   localStorage, and app.html's inline script paints the remembered theme before the app
 *   runs, so the first frame wears the last theme and never the default; the app re-resolves
 *   the theme once the vault's settings load.
 * - the file tree: it prunes by synth's `[vault]` scope, which holds the default scope (dot
 *   names and node_modules out) until the vault's config loads, so the first listing never
 *   shows a dot file the config keeps out.
 * - a discard at the unsaved-edits question: the switch writes the vault's documents.json
 *   after the question and the flush, so the vault reopens without an edit the user dropped;
 *   the session's own debounced write (gui/state/session.ts) cannot run past the reload.
 *
 * The rig for the tree is the real synth over the harness's in-mem fs and the tree's own
 * listToTree, as FileTree.svelte composes them; the rig for the discard is the real documents
 * store over the in-mem vault (fixtures/editor-rig.ts) under the app's vault switch, with the
 * reload a spy; the component's scope read and the two theme paints are pinned in their
 * source, since no harness mounts them
 */
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { get } from 'svelte/store';

import * as synthesis from '@wikibonsai/synth-core';
import { trug } from '@wikibonsai/synth-core';

import { createMemFs, createMemPath, createInlineParseBackend } from '../feat/harness';
import type { MemFs } from '../feat/harness';
import { editorRig, CONFIG } from './fixtures/editor-rig';
import type { EditorRig } from './fixtures/editor-rig';
import { closeGuardDocs, confirmCloseTabs } from '$lib/gui/close-tab';
import { createVaultsStore, createVaultSwitch } from '$lib/gui/state/vaults';
import type { VaultSwitch } from '$lib/gui/state/vaults';
import { listToTree } from '$lib/gui/tools/tree/file/utils';
import type { FileEntryLike } from '$lib/gui/tools/tree/file/utils';
import type { FileSystemNode } from '$lib/gui/tools/tree/file/types';
import { paintTheme, THEME_KEY } from '$lib/gui/state/theme-paint';
import type { VaultInfo, VaultRegistryAdapter } from '$lib/system/types';

const read = (rel: string): string => readFileSync(resolve(rel), 'utf8');

// ================================================================== one switch path

describe('both switch paths reload into the workspace through the app\'s one vault switch', () => {

  it('the vault switcher and the vault page open a vault through the vault switch and hold none of its steps', () => {
    for (const rel of ['src/lib/gui/tools/tree/file/VaultSwitcher.svelte', 'src/routes/vaults/+page.svelte']) {
      const src: string = read(rel);
      expect(src, rel).toContain('getVaultSwitch()');
      expect(src, rel).not.toContain('writeLocalStorage(\'lastVault\'');
      expect(src, rel).not.toContain('location.reload');
      expect(src, rel).not.toContain('flushAll');
      expect(src, rel).not.toContain('confirmCloseTabs');
      expect(src, rel).not.toContain('documents.persist');
    }
  });

  it('the vault page leaves the open vault in the settings, as the reload seeds it from lastVault', () => {
    expect(read('src/routes/vaults/+page.svelte')).not.toContain('$settings.path =');
  });

  it('initApp builds the one vault switch, and its reload loads the workspace route', () => {
    const src: string = read('src/lib/gui/init.ts');
    expect(src).toContain('createVaultSwitch(');
    expect(src).toContain('location.replace(resolve(ROUTE_ROOT))');
  });

  it('initApp writes documents.json through the switch, into the config folder the workspace resolves for the open vault', () => {
    const src: string = read('src/lib/gui/init.ts');
    expect(src).toContain('persistDocuments:');
    expect(src).toContain('documents.persist(await vaultConfigDir(platform, root))');
  });

});

// ================================================================== the file tree's first listing

const VAULT: string = '/vault';

/** what a vault with a .git checkout, an Obsidian config and a Finder file lists */
const ENTRIES: FileEntryLike[] = [
  { path: '/vault/.git', name: '.git', isFolder: true },
  { path: '/vault/.git/HEAD', name: 'HEAD', isFolder: false },
  { path: '/vault/.obsidian', name: '.obsidian', isFolder: true },
  { path: '/vault/.obsidian/app.json', name: 'app.json', isFolder: false },
  { path: '/vault/.DS_Store', name: '.DS_Store', isFolder: false },
  { path: '/vault/.tendr', name: '.tendr', isFolder: true },
  { path: '/vault/.tendr/settings.json', name: 'settings.json', isFolder: false },
  { path: '/vault/node_modules', name: 'node_modules', isFolder: true },
  { path: '/vault/drafts', name: 'drafts', isFolder: true },
  { path: '/vault/drafts/d.md', name: 'd.md', isFolder: false },
  { path: '/vault/note.md', name: 'note.md', isFolder: false },
];

/** the real synth over `seed`, its config not loaded, as the workspace holds it right after a reload */
function compose(seed: Record<string, string>): synthesis.Synth {
  const fs: MemFs = createMemFs(seed);
  return synthesis.compose({ io: { fs, path: createMemPath() }, parse: createInlineParseBackend() }, {
    getVaultPath: (): string => VAULT,
  });
}

/** the top-level names the tree lists, pruned by synth's scope as FileTree's refreshTree prunes */
function listed(synth: synthesis.Synth): string[] {
  const gate: trug.VaultGate = trug.compileVaultScope(synth.config.vaultScope(), VAULT);
  return listToTree(ENTRIES, gate).map((node: FileSystemNode): string => node.name);
}

describe('the file tree never lists a dot name the config keeps out, not even before the config loads', () => {

  // happy path

  it('happy path: before the vault config loads, the tree lists by the default scope: dot names, .tendr and node_modules out', () => {
    expect(listed(compose({}))).toEqual(['drafts', 'note.md']);
  });

  it('happy path: once the config loads, its own excludes apply on top of the first listing', async () => {
    const synth: synthesis.Synth = compose({
      '/vault/config.toml': '[vault]\n'
                          + 'exclude = ["**/.*", "**/node_modules", "drafts"]\n',
    });
    expect(listed(synth)).toEqual(['drafts', 'note.md']);
    await synth.config.load(VAULT);
    expect(listed(synth)).toEqual(['note.md']);
  });

  // edge case

  it('edge case: a config that re-admits a dot folder shows it only once the config loads', async () => {
    const synth: synthesis.Synth = compose({
      '/vault/config.toml': '[vault]\n'
                          + 'exclude = ["**/.*", "**/node_modules"]\n'
                          + 'include = [".obsidian"]\n',
    });
    expect(listed(synth)).toEqual(['drafts', 'note.md']);
    await synth.config.load(VAULT);
    expect(listed(synth)).toEqual(['.obsidian', 'drafts', 'note.md']);
  });

  // error

  it('error: a config that does not parse rejects its load, and the tree keeps listing by the default scope', async () => {
    const synth: synthesis.Synth = compose({
      '/vault/config.toml': '[vault\n'
                          + 'exclude = [\n',
    });
    await expect(synth.config.load(VAULT)).rejects.toThrow('config.toml');
    expect(listed(synth)).toEqual(['drafts', 'note.md']);
  });

  // the component reads synth's scope and holds no scope of its own

  it('FileTree.svelte prunes by synth\'s scope and holds no empty scope of its own', () => {
    const src: string = read('src/lib/gui/tools/tree/file/FileTree.svelte');
    expect(src).toContain('synth.config.vaultScope()');
    expect(src).not.toContain('{ include: [], exclude: [] }');
  });

});

// ================================================================== the theme through a reload

/** app.html's inline script that paints the remembered theme */
function paintScript(): string {
  const html: string = read('src/app.html');
  const scripts: string[] = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m: RegExpMatchArray): string => m[1]);
  const script: string | undefined = scripts.find((s: string): boolean => s.includes('data-theme'));
  if (!script) throw new Error('app.html has no inline script that paints data-theme');
  return script;
}

/** run app.html's paint script against this page */
function runPaintScript(): void {
  new Function(paintScript())();
}

describe('the theme holds through a reload: the remembered theme paints before the app runs', () => {

  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute('data-theme');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    document.documentElement.removeAttribute('data-theme');
  });

  // happy path

  it('happy path: painting a theme sets it on the page and remembers it', () => {
    paintTheme(document.documentElement, 'dark-forest');
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark-forest');
    expect(localStorage.getItem(THEME_KEY)).toBe('dark-forest');
  });

  it('happy path: app.html paints the remembered theme before the app runs', () => {
    paintTheme(document.documentElement, 'dark');
    document.documentElement.removeAttribute('data-theme');
    runPaintScript();
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
  });

  it('happy path: the theme painted last is the one a reload paints', () => {
    paintTheme(document.documentElement, 'light');
    paintTheme(document.documentElement, 'dark');
    document.documentElement.removeAttribute('data-theme');
    runPaintScript();
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
  });

  // edge case

  it('edge case: with no remembered theme, app.html leaves the page for the app to paint', () => {
    runPaintScript();
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
  });

  it('edge case: app.html reads the key paintTheme writes', () => {
    expect(paintScript()).toContain(`getItem('${THEME_KEY}')`);
  });

  // error

  it('error: a localStorage that throws leaves the page for the app to paint and warns, so the app still runs', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation((): void => {});
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation((): string | null => { throw new Error('SecurityError: localStorage is blocked'); });
    expect((): void => runPaintScript()).not.toThrow();
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('theme'), expect.objectContaining({ message: 'SecurityError: localStorage is blocked' }));
  });

  // every paint of the theme remembers it

  it('the workspace and the theme control paint the theme through paintTheme, so every paint is remembered', () => {
    for (const rel of ['src/routes/+page.svelte', 'src/lib/gui/components/element/Theme.svelte']) {
      const src: string = read(rel);
      expect(src, rel).toContain('paintTheme(document.documentElement,');
      expect(src, rel).not.toContain('setAttribute(\'data-theme\'');
    }
  });

  it('the vault page paints no theme of its own, so a reload from it paints the theme it shows', () => {
    const src: string = read('src/routes/vaults/+page.svelte');
    expect(src).not.toContain('data-theme');
    expect(src).not.toContain('paintTheme');
  });

});

// ================================================================== a discard through the reload

/** the host's vault registry as the switch reads it: a fixed list, since the switch adds and removes nothing */
function hostListing(listed: VaultInfo[]): VaultRegistryAdapter {
  const unused = (op: string): (() => Promise<never>) => async (): Promise<never> => {
    throw new Error(`${op}: the vault switch never calls it`);
  };
  return {
    list: async (): Promise<VaultInfo[]> => [...listed],
    pick: unused('pick'),
    pickLocation: unused('pickLocation'),
    probeInLocation: unused('probeInLocation'),
    addInLocation: unused('addInLocation'),
    remove: unused('remove'),
    rename: unused('rename'),
  };
}

/** a.md open with an unsaved edit, Auto save off, and documents.json holding the edit as the session's last save left it */
async function editedAndSaved(): Promise<{ r: EditorRig; id: string }> {
  const r: EditorRig = await editorRig({ seed: { [`${VAULT}/a.md`]: 'a\n' } });
  r.setAutoSave(false);
  const id: string = r.open(`${VAULT}/a.md`);
  r.documents.updateMkdn(id, 'a edited\n');
  await r.documents.persist(CONFIG);
  return { r, id };
}

/** the docs .tendr/documents.json holds */
function snapshot(r: EditorRig): Record<string, MkdnDoc> {
  return JSON.parse(r.files.get(`${CONFIG}/documents.json`) as string);
}

/** the app's vault switch over the rig, as initApp wires it; the question answers `choice` for each unsaved tab */
function switchOver(r: EditorRig, choice: string) {
  const reload = vi.fn();
  const fail = vi.fn();
  const vaultSwitch: VaultSwitch = createVaultSwitch({
    vaults: createVaultsStore(hostListing([
      { path: VAULT, name: 'vault', error: null },
      { path: '/other', name: 'other', error: null },
    ])),
    closeTabs: (): Promise<boolean> => confirmCloseTabs(
      Object.keys(get(r.documents)),
      closeGuardDocs(r.documents),
      { ask: async (): Promise<string> => choice },
      {
        fs: { exists: r.fs.exists, writeTextFile: (p: string, c: string): Promise<void> => r.fs.writeTextFile(p, c) },
        dialog: { save: async (): Promise<string | null> => null },
      },
      { root: VAULT, create: r.synth.file.create },
    ),
    flush: (): Promise<void> => r.documents.flushAll(),
    persistDocuments: (): Promise<void> => r.documents.persist(CONFIG),
    reload,
    fail,
  });
  return { vaultSwitch, reload, fail };
}

describe('a discard at the unsaved-edits question holds through the reload', () => {

  it('happy path: a note discarded at the question leaves documents.json without its edit before the reload', async () => {
    const { r, id } = await editedAndSaved();
    expect(snapshot(r)[id]).toMatchObject({ mkdn: 'a edited\n', isDirty: true });
    const s = switchOver(r, 'discard');
    await s.vaultSwitch('/other');
    expect(s.fail).not.toHaveBeenCalled();
    expect(s.reload).toHaveBeenCalledOnce();
    expect(snapshot(r)[id]).toMatchObject({ mkdn: 'a\n', isDirty: false });
  });

  it('edge case: a cancel at the question keeps the edit in the tab and in documents.json, and reloads nothing', async () => {
    const { r, id } = await editedAndSaved();
    const s = switchOver(r, 'cancel');
    await s.vaultSwitch('/other');
    expect(s.reload).not.toHaveBeenCalled();
    expect(r.doc(id)).toMatchObject({ mkdn: 'a edited\n', isDirty: true });
    expect(snapshot(r)[id]).toMatchObject({ mkdn: 'a edited\n', isDirty: true });
  });

});
