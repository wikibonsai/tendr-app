import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { flushSync, mount, unmount } from 'svelte';
import { trug } from '@wikibonsai/synth-core';

import FileTreeNode from '$lib/gui/tools/tree/file/FileTreeNode.svelte';
import { createFileTreeState } from '$lib/gui/tools/tree/file/state';
import { vaultStatus } from '$lib/gui/tools/tree/file/utils';

const FILE_TREE_NODE_CSS: string = readFileSync('src/lib/gui/tools/tree/file/FileTreeNode.svelte', 'utf8');

function rowClass(excluded: boolean, hidden: boolean = false): DOMTokenList {
  const target: HTMLElement = document.createElement('div');
  const app = mount(FileTreeNode, {
    target,
    props: { fileNode: { path: '/v/a.md', name: 'a.md', type: 'file' }, excluded, hidden, treeState: createFileTreeState(), onhandlepress: (): void => {} },
    context: new Map([['hover', {}]]),
  });
  flushSync();
  const cls: DOMTokenList = target.querySelector('.node')!.classList;
  unmount(app);
  return cls;
}

describe('a file tree row outside the [vault] scope', () => {

  it('is marked excluded', () => {
    expect(rowClass(true).contains('excluded')).toBe(true);
  });

  it('an ordinary row is not', () => {
    expect(rowClass(false).contains('excluded')).toBe(false);
  });

});

describe('a file tree row the vault always keeps out', () => {

  it('is marked hidden, not excluded', () => {
    const cls: DOMTokenList = rowClass(false, true);
    expect(cls.contains('hidden')).toBe(true);
    expect(cls.contains('excluded')).toBe(false);
  });

  it('a hidden row and an excluded row share one faded style', () => {
    expect(FILE_TREE_NODE_CSS).toMatch(/\.node\.excluded,\s*\.node\.hidden\s*\{\s*opacity:\s*0\.5;\s*\}/);
  });

  it('neither row is italic', () => {
    expect(FILE_TREE_NODE_CSS).not.toMatch(/font-style:\s*italic/);
  });

});

describe('vaultStatus', () => {

  // the default config's excludes plus a user's own
  const scope: trug.VaultScope = { include: [], exclude: [...trug.DEFAULT_VAULT.exclude!, 'drafts'] };

  it('a path in the vault is in', () => {
    expect(vaultStatus('/v/a.md', scope, '/v')).toBe('in');
  });

  it('a path `[vault]` drops is excluded', () => {
    expect(vaultStatus('/v/drafts/a.md', scope, '/v')).toBe('excluded');
  });

  it('a dot file, a dot folder, and what sits inside it are excluded by the default config', () => {
    expect(vaultStatus('/v/.env', scope, '/v')).toBe('excluded');
    expect(vaultStatus('/v/.notes', scope, '/v')).toBe('excluded');
    expect(vaultStatus('/v/.notes/a.md', scope, '/v')).toBe('excluded');
  });

  it('node_modules and what sits inside it are excluded by the default config', () => {
    expect(vaultStatus('/v/node_modules/pkg/a.md', scope, '/v')).toBe('excluded');
  });

  it('a scope without those excludes holds dot paths and node_modules', () => {
    const bare: trug.VaultScope = { include: [], exclude: [] };
    expect(vaultStatus('/v/.env', bare, '/v')).toBe('in');
    expect(vaultStatus('/v/node_modules/pkg/a.md', bare, '/v')).toBe('in');
  });

  it('.tendr and what sits inside it are hidden, at any depth', () => {
    expect(vaultStatus('/v/.tendr', scope, '/v')).toBe('hidden');
    expect(vaultStatus('/v/sub/.tendr/cache.json', scope, '/v')).toBe('hidden');
  });

  it('hidden wins when `exclude` also names the path', () => {
    expect(vaultStatus('/v/.tendr/cache.json', { include: [], exclude: ['.tendr'] }, '/v')).toBe('hidden');
  });

  it('EDGE: `include` cannot bring .tendr in', () => {
    expect(vaultStatus('/v/.tendr/cache.json', { include: ['.tendr'], exclude: [] }, '/v')).toBe('hidden');
  });

  it('a vault inside a dot folder holds its files', () => {
    expect(vaultStatus('/u/.vaults/g/a.md', scope, '/u/.vaults/g')).toBe('in');
  });

});
