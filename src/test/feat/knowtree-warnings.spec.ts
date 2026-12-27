/**
 * the knowledge tree's warnings over the real stack (feat tier): the view re-reads the tree on
 * each new treeRevision, so a change that clears a finding moves it. An orphaned branch file
 * warns until it is deleted, moved out of the index doctype, or linked into the tree
 */
import { describe, it, expect } from 'vitest';

import type * as synthesis from '@wikibonsai/synth-core';

import { setupVault } from './harness';
import type { VaultHandle } from './harness';
import { readTree } from '$lib/gui/tools/tree/know/read';
import type { TreeRead } from '$lib/gui/tools/tree/know/read';

const ROOT: string = '/vault/tree/index/i.root.md';
const ORPHAN: string = '/vault/tree/index/i.orphan.md';
const LOST: string = '/vault/tree/index/i.lost.md';
const SEED: Record<string, string> = {
  [ROOT]: '- [[bonsai]]\n',
  [ORPHAN]: '- [[sprout]]\n',
  '/vault/bonsai.md': '# bonsai\n',
  '/vault/sprout.md': '# sprout\n',
};

interface WarnCase {
  seed?: Record<string, string>;
  act: (v: VaultHandle) => Promise<void>;
  /** each finding the view's read holds after the act, as `<rule> <file>` */
  findings: string[];
  /** the names the tree holds after the act, sorted */
  tree: string[];
  /** whether the act moved treeRevision, the signal the view re-reads on */
  treeBumped: boolean;
}

const testWarn = (c: WarnCase) => async (): Promise<void> => {
  let treeRevision: number = 0;
  const v: VaultHandle = await setupVault({
    seed: c.seed ?? SEED,
    onIndex: (s: synthesis.CaudexState): void => { treeRevision = s.treeRevision; },
  });
  const before: number = treeRevision;
  await c.act(v);
  const read: TreeRead = await readTree(v.synth.cmd);
  const findings: string[] = (read.tree?.diagnostics ?? []).map((d: synthesis.kernel.Diagnostic): string => `${d.rule} ${d.file}`);
  const names: string[] = (read.tree?.nodes ?? []).map((n: { name: string }): string => n.name).sort();
  expect(findings).toEqual(c.findings);
  expect(read.warn === null).toBe(c.findings.length === 0);
  expect(names).toEqual(c.tree);
  expect(treeRevision > before).toBe(c.treeBumped);
};

describe('feat: the knowledge tree warns of an orphaned branch file until it is fixed', () => {

  // success

  it('a scan warns of the orphan', testWarn({
    act: async (): Promise<void> => {},
    findings: ['orphaned-index i.orphan'],
    tree: ['bonsai', 'i.root'],
    treeBumped: false,
  }));

  it('deleting the orphan from the file tree clears its warning', testWarn({
    act: async (v: VaultHandle): Promise<void> => { await v.synth.cmd.delete(ORPHAN, { as: 'uri' }); },
    findings: [],
    tree: ['bonsai', 'i.root'],
    treeBumped: true,
  }));

  it('moving the orphan out of the index doctype clears its warning', testWarn({
    act: async (v: VaultHandle): Promise<void> => { await v.synth.cmd.move(ORPHAN, '/vault/orphan.md'); },
    findings: [],
    tree: ['bonsai', 'i.root'],
    treeBumped: true,
  }));

  it('grafting the orphan into the tree clears its warning', testWarn({
    act: async (v: VaultHandle): Promise<void> => { await v.synth.cmd.graft('i.orphan', 'i.root'); },
    findings: [],
    tree: ['bonsai', 'i.orphan', 'i.root', 'sprout'],
    treeBumped: true,
  }));

  it('an editor save that links the orphan from the root index clears its warning', testWarn({
    act: async (v: VaultHandle): Promise<void> => {
      await v.fileOps.update(
        ROOT,
        '- [[bonsai]]\n'
      + '- [[i.orphan]]\n',
      );
    },
    findings: [],
    tree: ['bonsai', 'i.orphan', 'i.root', 'sprout'],
    treeBumped: true,
  }));

  // edge

  it('two orphans, one deleted: the other still warns', testWarn({
    seed: { ...SEED, [LOST]: '- [[seed]]\n' },
    act: async (v: VaultHandle): Promise<void> => { await v.synth.cmd.delete(ORPHAN, { as: 'uri' }); },
    findings: ['orphaned-index i.lost'],
    tree: ['bonsai', 'i.root'],
    treeBumped: true,
  }));

  it('deleting the folder that holds the orphans clears both warnings', testWarn({
    seed: { ...SEED, '/vault/tree/index/old/i.lost.md': '- [[seed]]\n', '/vault/tree/index/old/i.gone.md': '- [[seed]]\n' },
    act: async (v: VaultHandle): Promise<void> => { await v.synth.cmd.delete('/vault/tree/index/old', { as: 'uri', recursive: true }); },
    findings: ['orphaned-index i.orphan'],
    tree: ['bonsai', 'i.root'],
    treeBumped: true,
  }));

  it('an editor save of a note no outline holds leaves treeRevision alone', testWarn({
    act: async (v: VaultHandle): Promise<void> => { await v.fileOps.update(
      '/vault/sprout.md',
      '# sprout\n'
    + '\n'
    + 'more\n',
    ); },
    findings: ['orphaned-index i.orphan'],
    tree: ['bonsai', 'i.root'],
    treeBumped: false,
  }));

  // failure

  it('a delete the disk refuses keeps the orphan and its warning', testWarn({
    act: async (v: VaultHandle): Promise<void> => {
      v.fs.failNext('trashFile');
      await expect(v.synth.cmd.delete(ORPHAN, { as: 'uri' })).rejects.toThrow(/injected trashFile failure/);
    },
    findings: ['orphaned-index i.orphan'],
    tree: ['bonsai', 'i.root'],
    treeBumped: false,
  }));

});
