import { describe, it, expect } from 'vitest';
import { trug } from '@wikibonsai/synth-core';
import {
  sortChildren,
  findNodeByPath,
  filterTree,
  treeToList,
  updateNodePaths,
  listToTree,
  generateUniqueName,
  expandToPath,
  isMarkdownRename,
  fileTypeChange,
  resolveCreateParentPath,
  collectExpandedPaths,
  restoreExpanded,
  setAllFoldersExpanded,
} from '$lib/gui/tools/tree/file/utils';
import type { FileEntryLike } from '$lib/gui/tools/tree/file/utils';
import type { FileSystemNode } from '$lib/gui/tools/tree/file/types';

// helpers

/** the gate the default config's `[vault]` scope compiles to, for a vault at /root */
const DEFAULT_GATE: trug.VaultGate = trug.compileVaultScope({ include: [], exclude: trug.DEFAULT_VAULT.exclude! }, '/root');

function makeFile(name: string, path?: string): FileSystemNode {
  return { name, path: path || `/root/${name}`, type: 'file' };
}

function makeFolder(name: string, children: FileSystemNode[] = [], expanded: boolean = false, path?: string): FileSystemNode {
  return { name, path: path || `/root/${name}`, type: 'folder', children, expanded };
}

function makeTree(): FileSystemNode {
  return makeFolder('root', [
    makeFolder('docs', [
      makeFile('readme.md', '/root/docs/readme.md'),
      makeFile('changelog.md', '/root/docs/changelog.md'),
    ], true, '/root/docs'),
    makeFolder('src', [
      makeFile('index.ts', '/root/src/index.ts'),
      makeFolder('lib', [
        makeFile('utils.ts', '/root/src/lib/utils.ts'),
      ], false, '/root/src/lib'),
    ], true, '/root/src'),
    makeFile('package.json', '/root/package.json'),
    makeFile('tsconfig.json', '/root/tsconfig.json'),
  ], true, '/root');
}

// tests

describe('collectExpandedPaths', () => {

  it('collects the path of every expanded folder (nested), skipping collapsed', () => {
    const paths = collectExpandedPaths(makeTree());   // root, docs, src expanded; lib collapsed
    expect([...paths].sort()).toEqual(['/root', '/root/docs', '/root/src']);
  });

  it('returns an empty set for a null node', () => {
    expect(collectExpandedPaths(null).size).toBe(0);
  });

  it('returns an empty set when no folder is expanded', () => {
    const tree = makeFolder('root', [makeFolder('a', [], false, '/root/a')], false, '/root');
    expect(collectExpandedPaths(tree).size).toBe(0);
  });

  it('does not collect files, only folders', () => {
    const tree = makeFolder('root', [makeFile('f.md', '/root/f.md')], true, '/root');
    expect([...collectExpandedPaths(tree)]).toEqual(['/root']);
  });

});

describe('restoreExpanded', () => {

  it('sets each folder expanded iff its path is in the saved set', () => {
    const tree = makeTree();
    restoreExpanded(tree, new Set(['/root', '/root/src/lib']));
    expect(tree.expanded).toBe(true);                                   // in set
    expect(tree.children!.find(c => c.path === '/root/docs')!.expanded).toBe(false);  // not in set
    const src = tree.children!.find(c => c.path === '/root/src')!;
    expect(src.expanded).toBe(false);                                   // not in set
    expect(src.children!.find(c => c.path === '/root/src/lib')!.expanded).toBe(true); // in set
  });

  it('collapses every folder when the set is empty', () => {
    const tree = makeTree();
    restoreExpanded(tree, new Set());
    expect(collectExpandedPaths(tree).size).toBe(0);
  });

  it('round-trips with collectExpandedPaths', () => {
    const tree = makeTree();
    const saved = collectExpandedPaths(tree);
    restoreExpanded(tree, saved);
    expect(collectExpandedPaths(tree)).toEqual(saved);
  });

});

describe('setAllFoldersExpanded', () => {

  it('expands every folder in the subtree', () => {
    const tree = makeTree();
    setAllFoldersExpanded(tree, true);
    expect([...collectExpandedPaths(tree)].sort()).toEqual(['/root', '/root/docs', '/root/src', '/root/src/lib']);
  });

  it('collapses every folder in the subtree', () => {
    const tree = makeTree();
    setAllFoldersExpanded(tree, false);
    expect(collectExpandedPaths(tree).size).toBe(0);
  });

  it('leaves files untouched (no expanded flag toggled onto them)', () => {
    const tree = makeFolder('root', [makeFile('f.md', '/root/f.md')], false, '/root');
    setAllFoldersExpanded(tree, true);
    const file = tree.children!.find(c => c.path === '/root/f.md')!;
    expect(file.type).toBe('file');
    expect(file.expanded).toBeUndefined();
  });

});

describe('sortChildren', () => {

  it('folders before files', () => {
    const children: FileSystemNode[] = [
      makeFile('zebra.md'),
      makeFolder('alpha'),
      makeFile('apple.md'),
      makeFolder('beta'),
    ];
    const sorted: FileSystemNode[] = sortChildren(children);
    expect(sorted[0].name).toBe('alpha');
    expect(sorted[1].name).toBe('beta');
    expect(sorted[2].name).toBe('apple.md');
    expect(sorted[3].name).toBe('zebra.md');
  });

  it('case-insensitive alphabetical within type groups', () => {
    const children: FileSystemNode[] = [
      makeFolder('Zebra'),
      makeFolder('alpha'),
      makeFile('Beta.md'),
      makeFile('alpha.md'),
    ];
    const sorted: FileSystemNode[] = sortChildren(children);
    expect(sorted[0].name).toBe('alpha');
    expect(sorted[1].name).toBe('Zebra');
    expect(sorted[2].name).toBe('alpha.md');
    expect(sorted[3].name).toBe('Beta.md');
  });

  it('empty array', () => {
    expect(sortChildren([])).toEqual([]);
  });

  it('single item', () => {
    const sorted: FileSystemNode[] = sortChildren([makeFile('only.md')]);
    expect(sorted).toHaveLength(1);
  });

  it('same name, different types — folder wins', () => {
    const children: FileSystemNode[] = [
      makeFile('readme'),
      makeFolder('readme'),
    ];
    const sorted: FileSystemNode[] = sortChildren(children);
    expect(sorted[0].type).toBe('folder');
    expect(sorted[1].type).toBe('file');
  });

  it('mutates in-place', () => {
    const children: FileSystemNode[] = [makeFile('b.md'), makeFile('a.md')];
    const sorted: FileSystemNode[] = sortChildren(children);
    expect(sorted).toBe(children);
  });

});

describe('findNodeByPath', () => {

  it('root path', () => {
    const found: FileSystemNode | null = findNodeByPath(makeTree(), '/root');
    expect(found).not.toBeNull();
    expect(found!.name).toBe('root');
  });

  it('deeply nested path', () => {
    const found: FileSystemNode | null = findNodeByPath(makeTree(), '/root/src/lib/utils.ts');
    expect(found).not.toBeNull();
    expect(found!.name).toBe('utils.ts');
    expect(found!.type).toBe('file');
  });

  it('folder path', () => {
    const found: FileSystemNode | null = findNodeByPath(makeTree(), '/root/docs');
    expect(found).not.toBeNull();
    expect(found!.type).toBe('folder');
  });

  it('returns null for non-existent path', () => {
    expect(findNodeByPath(makeTree(), '/root/nonexistent')).toBeNull();
  });

  it('returns null for partial path match', () => {
    expect(findNodeByPath(makeTree(), '/root/doc')).toBeNull();
  });

  it('direct child of root', () => {
    const found: FileSystemNode | null = findNodeByPath(makeTree(), '/root/package.json');
    expect(found).not.toBeNull();
    expect(found!.name).toBe('package.json');
  });

  it('leaf-only tree (no children)', () => {
    const leaf: FileSystemNode = makeFile('solo.md', '/solo.md');
    expect(findNodeByPath(leaf, '/solo.md')!.name).toBe('solo.md');
    expect(findNodeByPath(leaf, '/other.md')).toBeNull();
  });

});

describe('filterTree', () => {

  it('null input returns null', () => {
    expect(filterTree(null, 'test')).toBeNull();
  });

  it('includes matching files, excludes non-matching', () => {
    const result: FileSystemNode | null = filterTree(makeTree(), 'readme');
    const names: string[] = treeToList(result).map(n => n.name);
    expect(names).toContain('readme.md');
    expect(names).not.toContain('package.json');
    expect(names).not.toContain('tsconfig.json');
  });

  it('retains ancestor folders of matching files', () => {
    const result: FileSystemNode | null = filterTree(makeTree(), 'utils');
    const names: string[] = treeToList(result).map(n => n.name);
    expect(names).toContain('src');
    expect(names).toContain('lib');
    expect(names).toContain('utils.ts');
    expect(names).not.toContain('docs');
  });

  it('auto-expands collapsed folders containing matches', () => {
    const tree: FileSystemNode = makeTree();
    expect(findNodeByPath(tree, '/root/src/lib')!.expanded).toBe(false);
    const result: FileSystemNode | null = filterTree(tree, 'utils');
    expect(findNodeByPath(result!, '/root/src/lib')!.expanded).toBe(true);
  });

  it('returns null when nothing matches', () => {
    expect(filterTree(makeTree(), 'zzzzzzz')).toBeNull();
  });

  it('matched folder excludes non-matching children', () => {
    const result: FileSystemNode | null = filterTree(makeTree(), 'docs');
    const names: string[] = treeToList(result).map(n => n.name);
    expect(names).toContain('docs');
    expect(names).not.toContain('readme.md');
    expect(names).not.toContain('changelog.md');
  });

  it('does not mutate the original tree', () => {
    const tree: FileSystemNode = makeTree();
    const libBefore: FileSystemNode | null = findNodeByPath(tree, '/root/src/lib');
    expect(libBefore!.expanded).toBe(false);
    filterTree(tree, 'utils');
    expect(libBefore!.expanded).toBe(false);
  });

  it('empty query matches everything', () => {
    const result: FileSystemNode | null = filterTree(makeTree(), '');
    expect(result).not.toBeNull();
  });

  it('partial name substring', () => {
    const result: FileSystemNode | null = filterTree(makeTree(), 'pack');
    const names: string[] = treeToList(result).map(n => n.name);
    expect(names).toContain('package.json');
  });

  it('flat tree (files only, no nested folders)', () => {
    const root: FileSystemNode = makeFolder('root', [
      makeFile('a.md', '/root/a.md'),
      makeFile('b.md', '/root/b.md'),
    ], true, '/root');
    const nodes: FileSystemNode[] = treeToList(filterTree(root, 'a'));
    expect(nodes).toHaveLength(1);
    expect(nodes[0].name).toBe('a.md');
  });

});

describe('treeToList', () => {

  it('null returns empty array', () => {
    expect(treeToList(null)).toEqual([]);
  });

  it('includes direct children of root', () => {
    const names: string[] = treeToList(makeTree()).map(n => n.name);
    expect(names).toContain('docs');
    expect(names).toContain('src');
    expect(names).toContain('package.json');
    expect(names).toContain('tsconfig.json');
  });

  it('traverses into expanded folders', () => {
    const names: string[] = treeToList(makeTree()).map(n => n.name);
    expect(names).toContain('readme.md');
    expect(names).toContain('index.ts');
  });

  it('stops at collapsed folders', () => {
    const names: string[] = treeToList(makeTree()).map(n => n.name);
    expect(names).not.toContain('utils.ts');
  });

  it('excludes the root node itself', () => {
    expect(treeToList(makeTree()).map(n => n.name)).not.toContain('root');
  });

  it('depth-first order', () => {
    const names: string[] = treeToList(makeTree()).map(n => n.name);
    expect(names.indexOf('docs')).toBeLessThan(names.indexOf('readme.md'));
    expect(names.indexOf('readme.md')).toBeLessThan(names.indexOf('src'));
    expect(names.indexOf('src')).toBeLessThan(names.indexOf('index.ts'));
  });

  it('empty expanded folder', () => {
    const tree: FileSystemNode = makeFolder('root', [
      makeFolder('empty', [], true, '/root/empty'),
    ], true, '/root');
    const flat: FileSystemNode[] = treeToList(tree);
    expect(flat).toHaveLength(1);
    expect(flat[0].name).toBe('empty');
  });

  it('fully expanded deep chain', () => {
    const tree: FileSystemNode = makeFolder('root', [
      makeFolder('a', [
        makeFolder('b', [
          makeFolder('c', [
            makeFile('deep.md', '/root/a/b/c/deep.md'),
          ], true, '/root/a/b/c'),
        ], true, '/root/a/b'),
      ], true, '/root/a'),
    ], true, '/root');
    expect(treeToList(tree).map(n => n.name)).toEqual(['a', 'b', 'c', 'deep.md']);
  });

  it('collapsed folder mid-chain hides descendants', () => {
    const tree: FileSystemNode = makeFolder('root', [
      makeFolder('a', [
        makeFolder('b', [
          makeFile('hidden.md', '/root/a/b/hidden.md'),
        ], false, '/root/a/b'),
      ], true, '/root/a'),
    ], true, '/root');
    const names: string[] = treeToList(tree).map(n => n.name);
    expect(names).toEqual(['a', 'b']);
    expect(names).not.toContain('hidden.md');
  });

});

describe('updateNodePaths', () => {

  it('single file', () => {
    const node: FileSystemNode = makeFile('test.md', '/old/test.md');
    updateNodePaths(node, '/new/test.md');
    expect(node.path).toBe('/new/test.md');
  });

  it('recursively updates all descendants', () => {
    const folder: FileSystemNode = makeFolder('src', [
      makeFile('index.ts', '/old/src/index.ts'),
      makeFolder('lib', [
        makeFile('utils.ts', '/old/src/lib/utils.ts'),
      ], false, '/old/src/lib'),
    ], true, '/old/src');

    updateNodePaths(folder, '/new/src');

    expect(folder.path).toBe('/new/src');
    expect(folder.children![0].path).toBe('/new/src/index.ts');
    expect(folder.children![1].path).toBe('/new/src/lib');
    expect(folder.children![1].children![0].path).toBe('/new/src/lib/utils.ts');
  });

  it('node with no children property', () => {
    const file: FileSystemNode = makeFile('solo.md', '/a/solo.md');
    updateNodePaths(file, '/b/solo.md');
    expect(file.path).toBe('/b/solo.md');
  });

  it('folder with empty children array', () => {
    const folder: FileSystemNode = makeFolder('empty', [], false, '/old/empty');
    updateNodePaths(folder, '/new/empty');
    expect(folder.path).toBe('/new/empty');
    expect(folder.children).toEqual([]);
  });

});

describe('listToTree', () => {

  it('sorts entries alphabetically', () => {
    const entries: FileEntryLike[] = [
      { path: '/root/b.md', name: 'b.md', isFolder: false },
      { path: '/root/a.md', name: 'a.md', isFolder: false },
    ];
    const nodes: FileSystemNode[] = listToTree(entries);
    expect(nodes).toHaveLength(2);
    expect(nodes[0].name).toBe('a.md');
    expect(nodes[1].name).toBe('b.md');
    expect(nodes[0].type).toBe('file');
  });

  it('folder entries are typed as folders', () => {
    const entries: FileEntryLike[] = [
      { path: '/root/src', name: 'src', isFolder: true },
      { path: '/root/readme.md', name: 'readme.md', isFolder: false },
    ];
    const nodes: FileSystemNode[] = listToTree(entries);
    expect(nodes.find(n => n.name === 'src')!.type).toBe('folder');
    expect(nodes.find(n => n.name === 'readme.md')!.type).toBe('file');
  });

  it('folders sort before files', () => {
    const entries: FileEntryLike[] = [
      { path: '/root/z.md', name: 'z.md', isFolder: false },
      { path: '/root/a-folder', name: 'a-folder', isFolder: true },
    ];
    const nodes: FileSystemNode[] = listToTree(entries);
    expect(nodes[0].name).toBe('a-folder');
    expect(nodes[0].type).toBe('folder');
    expect(nodes[1].name).toBe('z.md');
  });

  it('nests entries by path (flat list -> tree)', () => {
    const entries: FileEntryLike[] = [
      { path: '/root/src', name: 'src', isFolder: true },
      { path: '/root/src/index.ts', name: 'index.ts', isFolder: false },
      { path: '/root/src/lib', name: 'lib', isFolder: true },
      { path: '/root/src/lib/utils.ts', name: 'utils.ts', isFolder: false },
    ];
    const nodes: FileSystemNode[] = listToTree(entries);
    expect(nodes).toHaveLength(1);
    expect(nodes[0].name).toBe('src');
    expect(nodes[0].children).toHaveLength(2);
    expect(nodes[0].children![0].name).toBe('lib');          // folder sorts first
    expect(nodes[0].children![1].name).toBe('index.ts');
    expect(nodes[0].children![0].children![0].name).toBe('utils.ts');
  });

  it('nests regardless of entry order (child listed before parent)', () => {
    const entries: FileEntryLike[] = [
      { path: '/root/src/lib/utils.ts', name: 'utils.ts', isFolder: false },
      { path: '/root/src/lib', name: 'lib', isFolder: true },
      { path: '/root/src', name: 'src', isFolder: true },
    ];
    const nodes: FileSystemNode[] = listToTree(entries);
    expect(nodes).toHaveLength(1);
    expect(nodes[0].name).toBe('src');
    expect(nodes[0].children![0].name).toBe('lib');
    expect(nodes[0].children![0].children![0].name).toBe('utils.ts');
  });

  it('prunes the files the gate keeps out', () => {
    const entries: FileEntryLike[] = [
      { path: '/root/.gitignore', name: '.gitignore', isFolder: false },
      { path: '/root/.DS_Store', name: '.DS_Store', isFolder: false },
      { path: '/root/readme.md', name: 'readme.md', isFolder: false },
    ];
    const nodes: FileSystemNode[] = listToTree(entries, DEFAULT_GATE);
    expect(nodes).toHaveLength(1);
    expect(nodes[0].name).toBe('readme.md');
  });

  it('keeps every entry with no gate, dot files too', () => {
    const entries: FileEntryLike[] = [
      { path: '/root/.gitignore', name: '.gitignore', isFolder: false },
      { path: '/root/readme.md', name: 'readme.md', isFolder: false },
    ];
    const nodes: FileSystemNode[] = listToTree(entries);
    expect(nodes).toHaveLength(2);
    expect(nodes.some(n => n.name === '.gitignore')).toBe(true);
  });

  it('prunes a folder the gate keeps out with its contents (no orphaned children)', () => {
    const entries: FileEntryLike[] = [
      { path: '/root/.git', name: '.git', isFolder: true },
      { path: '/root/.git/config', name: 'config', isFolder: false },
      { path: '/root/src', name: 'src', isFolder: true },
    ];
    const nodes: FileSystemNode[] = listToTree(entries, DEFAULT_GATE);
    expect(nodes).toHaveLength(1);
    expect(nodes[0].name).toBe('src');
  });

  it('all nodes start collapsed', () => {
    const entries: FileEntryLike[] = [
      { path: '/root/src', name: 'src', isFolder: true },
      { path: '/root/src/a.ts', name: 'a.ts', isFolder: false },
    ];
    const nodes: FileSystemNode[] = listToTree(entries);
    expect(nodes[0].expanded).toBe(false);
  });

  it('empty entries array', () => {
    expect(listToTree([])).toEqual([]);
  });

});

describe('generateUniqueName', () => {

  it('returns base name when no conflicts', () => {
    const siblings: FileSystemNode[] = [makeFile('other.md')];
    expect(generateUniqueName('untitled.md', siblings)).toBe('untitled.md');
  });

  it('appends counter before extension on conflict', () => {
    const siblings: FileSystemNode[] = [makeFile('untitled.md')];
    expect(generateUniqueName('untitled.md', siblings)).toBe('untitled1.md');
  });

  it('increments counter for multiple conflicts', () => {
    const siblings: FileSystemNode[] = [
      makeFile('untitled.md'),
      makeFile('untitled1.md'),
      makeFile('untitled2.md'),
    ];
    expect(generateUniqueName('untitled.md', siblings)).toBe('untitled3.md');
  });

  it('appends counter with space for names without extension', () => {
    const siblings: FileSystemNode[] = [makeFolder('New Folder')];
    expect(generateUniqueName('New Folder', siblings)).toBe('New Folder 1');
  });

  it('increments counter for folder name conflicts', () => {
    const siblings: FileSystemNode[] = [
      makeFolder('New Folder'),
      makeFolder('New Folder 1'),
    ];
    expect(generateUniqueName('New Folder', siblings)).toBe('New Folder 2');
  });

  it('no siblings', () => {
    expect(generateUniqueName('untitled.md', [])).toBe('untitled.md');
  });

});

describe('expandToPath', () => {

  it('expands ancestors of a nested file', () => {
    const tree: FileSystemNode = makeFolder('root', [
      makeFolder('src', [
        makeFolder('lib', [
          makeFile('utils.ts', '/root/src/lib/utils.ts'),
        ], false, '/root/src/lib'),
      ], false, '/root/src'),
    ], false, '/root');

    const found: boolean = expandToPath(tree, '/root/src/lib/utils.ts');
    expect(found).toBe(true);
    expect(tree.expanded).toBe(true);
    expect(tree.children![0].expanded).toBe(true);
    expect(tree.children![0].children![0].expanded).toBe(true);
  });

  it('returns false for non-existent path', () => {
    const tree: FileSystemNode = makeTree();
    const found: boolean = expandToPath(tree, '/root/nonexistent/file.md');
    expect(found).toBe(false);
  });

  it('does not expand unrelated branches', () => {
    const tree: FileSystemNode = makeFolder('root', [
      makeFolder('docs', [], false, '/root/docs'),
      makeFolder('src', [
        makeFile('index.ts', '/root/src/index.ts'),
      ], false, '/root/src'),
    ], false, '/root');

    expandToPath(tree, '/root/src/index.ts');
    expect(tree.children![0].expanded).toBe(false); // docs stays collapsed
    expect(tree.children![1].expanded).toBe(true);   // src gets expanded
  });

  it('works when target is a direct child of root', () => {
    const tree: FileSystemNode = makeFolder('root', [
      makeFile('readme.md', '/root/readme.md'),
    ], false, '/root');

    const found: boolean = expandToPath(tree, '/root/readme.md');
    expect(found).toBe(true);
    expect(tree.expanded).toBe(true);
  });

  it('works when target is a folder', () => {
    const tree: FileSystemNode = makeFolder('root', [
      makeFolder('src', [
        makeFolder('lib', [], false, '/root/src/lib'),
      ], false, '/root/src'),
    ], false, '/root');

    const found: boolean = expandToPath(tree, '/root/src/lib');
    expect(found).toBe(true);
    expect(tree.expanded).toBe(true);
    expect(tree.children![0].expanded).toBe(true);
  });

});

describe('listToTree (vault gate)', () => {

  it('prunes node_modules and what sits inside it under the default excludes', () => {
    const entries: FileEntryLike[] = [
      { path: '/root/node_modules', name: 'node_modules', isFolder: true },
      { path: '/root/node_modules/a.md', name: 'a.md', isFolder: false },
      { path: '/root/b.md', name: 'b.md', isFolder: false },
    ];
    expect(listToTree(entries, DEFAULT_GATE).map((n: FileSystemNode): string => n.name)).toEqual(['b.md']);
  });

  it('prunes a folder a user exclude names', () => {
    const entries: FileEntryLike[] = [
      { path: '/root/drafts', name: 'drafts', isFolder: true },
      { path: '/root/drafts/a.md', name: 'a.md', isFolder: false },
      { path: '/root/b.md', name: 'b.md', isFolder: false },
    ];
    const gate: trug.VaultGate = trug.compileVaultScope({ include: [], exclude: ['drafts'] }, '/root');
    expect(listToTree(entries, gate).map((n: FileSystemNode): string => n.name)).toEqual(['b.md']);
  });

  it('keeps dot paths and node_modules once the scope drops their excludes, never .tendr', () => {
    const entries: FileEntryLike[] = [
      { path: '/root/.tendr', name: '.tendr', isFolder: true },
      { path: '/root/.tendr/cache.json', name: 'cache.json', isFolder: false },
      { path: '/root/.notes', name: '.notes', isFolder: true },
      { path: '/root/node_modules', name: 'node_modules', isFolder: true },
      { path: '/root/.gitignore', name: '.gitignore', isFolder: false },
    ];
    const gate: trug.VaultGate = trug.compileVaultScope({ include: [], exclude: [] }, '/root');
    expect(listToTree(entries, gate).map((n: FileSystemNode): string => n.name).sort())
      .toEqual(['.gitignore', '.notes', 'node_modules']);
  });

  it('EDGE: a folder-only exclude prunes the folder, not a file of that name', () => {
    const entries: FileEntryLike[] = [
      { path: '/root/drafts', name: 'drafts', isFolder: true },
      { path: '/root/notes', name: 'notes', isFolder: true },
      { path: '/root/notes/drafts', name: 'drafts', isFolder: false },
    ];
    const gate: trug.VaultGate = trug.compileVaultScope({ include: [], exclude: ['**/drafts/'] }, '/root');
    const nodes: FileSystemNode[] = listToTree(entries, gate);
    expect(nodes.map((n: FileSystemNode): string => n.name)).toEqual(['notes']);
    expect(nodes[0].children!.map((n: FileSystemNode): string => n.name)).toEqual(['drafts']);
  });

});

describe('isMarkdownRename', () => {

  // a markdown file kept markdown -> the wikilink-sync rename (ripples [[links]])
  it('stays markdown when renamed to a bare name (no extension)', () => {
    expect(isMarkdownRename('/vault/note.md', 'renamed')).toBe(true);
  });

  it('stays markdown when renamed with an explicit .md', () => {
    expect(isMarkdownRename('/vault/note.md', 'renamed.md')).toBe(true);
  });

  it('stays markdown for other markdown extensions', () => {
    expect(isMarkdownRename('/vault/note.md', 'renamed.markdown')).toBe(true);
  });

  // a markdown file whose rename CHANGES the type -> NOT the markdown path (the bug:
  // the sync rename is markdown-only and forces `.md` back, reverting the type)
  it('is NOT a markdown rename when the type changes md -> toml', () => {
    expect(isMarkdownRename('/vault/note.md', 'note.toml')).toBe(false);
  });

  it('is NOT a markdown rename when the type changes md -> yaml', () => {
    expect(isMarkdownRename('/vault/note.md', 'note.yaml')).toBe(false);
  });

  // non-markdown source is never the markdown path (regardless of the new name)
  it('is NOT a markdown rename when the source is not markdown', () => {
    expect(isMarkdownRename('/vault/config.toml', 'config.yaml')).toBe(false);
    expect(isMarkdownRename('/vault/config.toml', 'config.md')).toBe(false);
  });

});

describe('fileTypeChange', () => {

  // no change → no confirm modal
  it('is null for a bare rename (stays Markdown)', () => {
    expect(fileTypeChange('/vault/note.md', 'renamed')).toBeNull();
  });

  it('is null for md -> .md', () => {
    expect(fileTypeChange('/vault/note.md', 'renamed.md')).toBeNull();
  });

  it('is null for toml -> another toml', () => {
    expect(fileTypeChange('/vault/config.toml', 'other.toml')).toBeNull();
  });

  // type change → {from, to} for the confirm prompt
  it('flags md -> toml', () => {
    expect(fileTypeChange('/vault/note.md', 'note.toml')).toEqual({ from: 'Markdown', to: 'TOML' });
  });

  it('flags md -> yaml (yml normalized to YAML)', () => {
    expect(fileTypeChange('/vault/note.md', 'note.yml')).toEqual({ from: 'Markdown', to: 'YAML' });
  });

  it('flags toml -> yaml', () => {
    expect(fileTypeChange('/vault/config.toml', 'config.yaml')).toEqual({ from: 'TOML', to: 'YAML' });
  });

  it('flags toml -> bare name (becomes the Markdown default)', () => {
    expect(fileTypeChange('/vault/config.toml', 'config')).toEqual({ from: 'TOML', to: 'Markdown' });
  });

});

describe('resolveCreateParentPath', () => {

  // create lands at the SELECTED location: the focused folder / the focused file's folder
  it('uses the focused folder', () => {
    expect(resolveCreateParentPath('/vault', '/vault/docs', 'folder')).toBe('/vault/docs');
  });

  it('uses the focused file\'s folder', () => {
    expect(resolveCreateParentPath('/vault', '/vault/docs/a.md', 'file')).toBe('/vault/docs');
  });

  it('resolves a root-level file to the root', () => {
    expect(resolveCreateParentPath('/vault', '/vault/note.md', 'file')).toBe('/vault');
  });

  // selecting the vault root (or nothing) targets root — the easy root-create path
  it('targets root when the root itself is selected', () => {
    expect(resolveCreateParentPath('/vault', '/vault', 'folder')).toBe('/vault');
  });

  it('falls back to root when nothing is focused', () => {
    expect(resolveCreateParentPath('/vault', '', '')).toBe('/vault');
  });

});
