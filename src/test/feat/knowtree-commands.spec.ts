/**
 * the knowledge tree through its COMMANDS over the real stack (feat tier): an add and a drop
 * land as index-file bytes, the live tree follows, and open tabs stay honest. The tree
 * edits nothing itself, so its edits are pinned here, at the commands
 */
import { describe, it, expect, vi } from 'vitest';

import type * as synthesis from '@wikibonsai/synth-core';

import { setupVault } from './harness';
import type { VaultHandle } from './harness';
import { performDrop } from '$lib/gui/tools/tree/know/drag';

const ROOT: string = '/vault/tree/index/i.root.md';
const READ: string = '/vault/tree/index/i.read.md';
const SEED: Record<string, string> = {
  [ROOT]: ': title :: root\n'
        + '\n'
        + '- [[bonsai]]\n'
        + '- [[i.read]]\n'
        + '- [[test]]\n'
        + '  - [[kid]]\n',
  [READ]: ': title :: read\n'
        + '\n'
        + '- [[read]]\n'
        + '  - [[active]]\n'
        + '- [[loose]]\n',
  '/vault/bonsai.md': '# bonsai\n',
};

/** a tree add: a link and no file, under the target or the root */
async function addLink(v: VaultHandle, name: string, target: string | null): Promise<void> {
  await v.synth.cmd.graft(name, target ?? 'i.root', { zombie: true });
}

function ancestorsOf(v: VaultHandle, name: string): string[] | undefined {
  return v.caudex.tree()?.nodes.find((n: { filename: string }): boolean => n.filename === name)?.ancestors;
}

describe('feat: a tree add', () => {

  it('under a branch lands at the top of its own file, and writes no note', async () => {
    const v: VaultHandle = await setupVault({ seed: SEED });
    await addLink(v, 'new-node', 'i.read');
    expect(v.files.get(READ)).toBe(
      ': title :: read\n'
    + '\n'
    + '- [[new-node]]\n'
    + '- [[read]]\n'
    + '  - [[active]]\n'
    + '- [[loose]]\n',
    );
    expect(v.files.get(ROOT)).toBe(SEED[ROOT]);
    expect(v.files.has('/vault/new-node.md')).toBe(false);
    expect(ancestorsOf(v, 'new-node')).toEqual(['i.root', 'i.read']);
  });

  it('under a leaf is its first child, in the file holding it', async () => {
    const v: VaultHandle = await setupVault({ seed: SEED });
    await addLink(v, 'new-node', 'test');
    expect(v.files.get(ROOT)).toBe(
      ': title :: root\n'
    + '\n'
    + '- [[bonsai]]\n'
    + '- [[i.read]]\n'
    + '- [[test]]\n'
    + '  - [[new-node]]\n'
    + '  - [[kid]]\n',
    );
  });

  it('with no target goes to the top of the root index', async () => {
    const v: VaultHandle = await setupVault({ seed: SEED });
    await addLink(v, 'new-node', null);
    expect(v.files.get(ROOT)).toBe(
      ': title :: root\n'
    + '\n'
    + '- [[new-node]]\n'
    + '- [[bonsai]]\n'
    + '- [[i.read]]\n'
    + '- [[test]]\n'
    + '  - [[kid]]\n',
    );
  });

  it('under a zombie with a bullet nests in the file holding it', async () => {
    const v: VaultHandle = await setupVault({ seed: { ...SEED, [ROOT]: '- [[i.foo]]\n' } });
    await addLink(v, 'foo-child', 'i.foo');
    expect(v.files.get(ROOT)).toBe(
      '- [[i.foo]]\n'
    + '  - [[foo-child]]\n',
    );
  });

});

describe('feat: a tree drop', () => {

  it("inside a branch: the subtree lands in the branch's own file, as its last entry", async () => {
    const v: VaultHandle = await setupVault({ seed: SEED });
    await performDrop(v.synth.cmd, ['test'], 'i.read', 'inside');
    expect(v.files.get(ROOT)).toBe(
      ': title :: root\n'
    + '\n'
    + '- [[bonsai]]\n'
    + '- [[i.read]]\n',
    );
    expect(v.files.get(READ)).toBe(
      ': title :: read\n'
    + '\n'
    + '- [[read]]\n'
    + '  - [[active]]\n'
    + '- [[loose]]\n'
    + '- [[test]]\n'
    + '  - [[kid]]\n',
    );
    expect(ancestorsOf(v, 'kid')).toEqual(['i.root', 'i.read', 'test']);
    expect(v.caudex.knowtreeError()).toBeNull();
  });

  it('inside a branch: a nested entry of the same file comes up to its top level', async () => {
    const v: VaultHandle = await setupVault({ seed: SEED });
    await performDrop(v.synth.cmd, ['active'], 'i.read', 'inside');
    expect(v.files.get(READ)).toBe(
      ': title :: read\n'
    + '\n'
    + '- [[read]]\n'
    + '- [[loose]]\n'
    + '- [[active]]\n',
    );
    expect(v.files.get(ROOT)).toBe(SEED[ROOT]);
  });

  it('inside the root, which has no entry of its own', async () => {
    const v: VaultHandle = await setupVault({ seed: SEED });
    await performDrop(v.synth.cmd, ['loose'], 'i.root', 'inside');
    expect(v.files.get(READ)).toBe(
      ': title :: read\n'
    + '\n'
    + '- [[read]]\n'
    + '  - [[active]]\n',
    );
    expect(v.files.get(ROOT)).toBe(
      ': title :: root\n'
    + '\n'
    + '- [[bonsai]]\n'
    + '- [[i.read]]\n'
    + '- [[test]]\n'
    + '  - [[kid]]\n'
    + '- [[loose]]\n',
    );
  });

  it('beside a branch: stays in the parent file', async () => {
    const v: VaultHandle = await setupVault({ seed: SEED });
    await performDrop(v.synth.cmd, ['bonsai'], 'i.read', 'after');
    expect(v.files.get(ROOT)).toBe(
      ': title :: root\n'
    + '\n'
    + '- [[i.read]]\n'
    + '- [[bonsai]]\n'
    + '- [[test]]\n'
    + '  - [[kid]]\n',
    );
    expect(v.files.get(READ)).toBe(SEED[READ]);
  });

  it('inside a plain entry: stays where the entry is, reindented', async () => {
    const v: VaultHandle = await setupVault({ seed: SEED });
    await performDrop(v.synth.cmd, ['test'], 'bonsai', 'inside');
    expect(v.files.get(ROOT)).toBe(
      ': title :: root\n'
    + '\n'
    + '- [[bonsai]]\n'
    + '  - [[test]]\n'
    + '    - [[kid]]\n'
    + '- [[i.read]]\n',
    );
  });

  it('across files beside a nested entry: frontmatter stays, the subtree takes its indent', async () => {
    const v: VaultHandle = await setupVault({
      seed: {
        [ROOT]: ': title :: root\n'
              + '- [[alpha]]\n'
              + '  - [[kid]]\n'
              + '- [[beta]]\n'
              + '- [[i.read]]',
        [READ]: '---\n'
              + 'title: read\n'
              + '---\n'
              + '- [[gamma]]\n'
              + '  - [[delta]]',
      },
    });
    await performDrop(v.synth.cmd, ['alpha'], 'delta', 'before');
    expect(v.files.get(ROOT)).toBe(
      ': title :: root\n'
    + '- [[beta]]\n'
    + '- [[i.read]]',
    );
    expect(v.files.get(READ)).toBe(
      '---\n'
    + 'title: read\n'
    + '---\n'
    + '- [[gamma]]\n'
    + '  - [[alpha]]\n'
    + '    - [[kid]]\n'
    + '  - [[delta]]',
    );
  });

  it('several items land in order', async () => {
    const v: VaultHandle = await setupVault({ seed: SEED });
    await performDrop(v.synth.cmd, ['bonsai', 'test'], 'loose', 'inside');
    expect(v.files.get(READ)).toBe(
      ': title :: read\n'
    + '\n'
    + '- [[read]]\n'
    + '  - [[active]]\n'
    + '- [[loose]]\n'
    + '  - [[bonsai]]\n'
    + '  - [[test]]\n'
    + '    - [[kid]]\n',
    );
    expect(v.files.get(ROOT)).toBe(
      ': title :: root\n'
    + '\n'
    + '- [[i.read]]\n',
    );
  });

  it('refuses a missing file and writes nothing', async () => {
    const v: VaultHandle = await setupVault({ seed: SEED });
    await expect(performDrop(v.synth.cmd, ['missing'], 'i.read', 'inside')).rejects.toThrow('no file named "missing"');
    expect(v.files.get(ROOT)).toBe(SEED[ROOT]);
    expect(v.files.get(READ)).toBe(SEED[READ]);
  });

  it('refuses a drop beside the root, saying why', async () => {
    const v: VaultHandle = await setupVault({ seed: SEED });
    await expect(performDrop(v.synth.cmd, ['test'], 'i.root', 'after')).rejects.toThrow('no bullet');
    expect(v.files.get(ROOT)).toBe(SEED[ROOT]);
  });

  it('a failed write rejects, and neither file moved', async () => {
    const v: VaultHandle = await setupVault({ seed: SEED });
    v.fs.failNext('writeTextFile', new Error('EACCES'));
    await expect(performDrop(v.synth.cmd, ['test'], 'i.read', 'inside')).rejects.toThrow('EACCES');
    expect(v.files.get(ROOT)).toBe(SEED[ROOT]);
    expect(v.files.get(READ)).toBe(SEED[READ]);
  });

});

describe('feat: a tree edit with the index file open in a tab', () => {

  interface Tabs {
    hooks: synthesis.FileOpsHooks;
    synced: Mock;
    conflicts: Mock;
  }
  type Mock = ReturnType<typeof vi.fn>;

  function tabsOn(open: Record<string, string>, dirty: string[] = []): Tabs {
    const synced: Mock = vi.fn();
    const conflicts: Mock = vi.fn();
    const hooks = {
      docs: {
        getOpenPaths: (): Map<string, string> => new Map(Object.entries(open)),
        isDirty: (id: string): boolean => dirty.includes(id),
        syncFromDisk: synced,
        markDeletedByPath: vi.fn(),
        renameDocument: vi.fn(),
      },
      onConflict: conflicts,
    } as unknown as synthesis.FileOpsHooks;
    return { hooks, synced, conflicts };
  }

  it('a clean tab shows the add', async () => {
    const tabs: Tabs = tabsOn({ tab: READ });
    const v: VaultHandle = await setupVault({ seed: SEED, hooks: tabs.hooks });
    await addLink(v, 'new-node', 'i.read');
    expect(tabs.synced).toHaveBeenCalledWith('tab', v.files.get(READ), expect.any(Number));
  });

  it('a cross-file drop refreshes the clean tabs on both files', async () => {
    const tabs: Tabs = tabsOn({ src: ROOT, tgt: READ });
    const v: VaultHandle = await setupVault({ seed: SEED, hooks: tabs.hooks });
    await performDrop(v.synth.cmd, ['test'], 'i.read', 'inside');
    expect(tabs.synced).toHaveBeenCalledWith('src', v.files.get(ROOT), expect.any(Number));
    expect(tabs.synced).toHaveBeenCalledWith('tgt', v.files.get(READ), expect.any(Number));
  });

  it('a prune of a zombie entry removes it, keeping its children', async () => {
    const v: VaultHandle = await setupVault({ seed: SEED });
    await v.synth.cmd.prune('test', { single: true });
    expect(v.files.get(ROOT)).toBe(
      ': title :: root\n'
    + '\n'
    + '- [[bonsai]]\n'
    + '- [[i.read]]\n'
    + '- [[kid]]\n',
    );
  });

  it('a prune refreshes a clean tab', async () => {
    const tabs: Tabs = tabsOn({ tab: ROOT });
    const v: VaultHandle = await setupVault({ seed: SEED, hooks: tabs.hooks });
    await v.synth.cmd.prune('test', { single: true });
    expect(tabs.synced).toHaveBeenCalledWith('tab', v.files.get(ROOT), expect.any(Number));
  });

  it('a dirty tab keeps its buffer: the disk moves, the unsaved text is not replaced', async () => {
    const tabs: Tabs = tabsOn({ tab: READ }, ['tab']);
    const v: VaultHandle = await setupVault({ seed: SEED, hooks: tabs.hooks });
    await performDrop(v.synth.cmd, ['test'], 'i.read', 'inside');
    expect(v.files.get(READ)).toContain('[[test]]');
    expect(tabs.synced).not.toHaveBeenCalled();
    expect(v.caudex.tree()?.nodes.some((n: { filename: string }): boolean => n.filename === 'kid')).toBe(true);
  });

  it('a save over a tree edit it never saw refuses, and reports the tab', async () => {
    const tabs: Tabs = tabsOn({ tab: READ }, ['tab']);
    const v: VaultHandle = await setupVault({ seed: SEED, hooks: tabs.hooks });
    await performDrop(v.synth.cmd, ['test'], 'i.read', 'inside');
    const moved: string | undefined = v.files.get(READ);
    await expect(v.fileOps.update(READ, 'stale buffer', { base: SEED[READ] })).rejects.toThrow('changed on disk');
    expect(tabs.conflicts).toHaveBeenCalledWith(READ, 'tab');
    expect(v.files.get(READ)).toBe(moved);
  });

});

describe('feat: status names the index file holding a node', () => {

  it('answers the branch for an entry, the root for itself, and nothing off the tree', async () => {
    const v: VaultHandle = await setupVault({ seed: { ...SEED, '/vault/stray.md': '# stray\n' } });
    expect((await v.synth.cmd.status('bonsai')).tree.index).toBe('i.root');
    expect((await v.synth.cmd.status('active')).tree.index).toBe('i.read');
    expect((await v.synth.cmd.status('i.root')).tree.index).toBe('i.root');
    expect((await v.synth.cmd.status('stray')).tree.index).toBeUndefined();
  });

});
