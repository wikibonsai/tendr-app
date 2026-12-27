import { describe, it, expect, vi } from 'vitest';

import type { kernel } from '@wikibonsai/synth-core';

import { awaitsIndex, readTree, type IndexStatus, type TreeRead } from '$lib/gui/tools/tree/know/read';

// the knowtree's one read: cmd.tree's answer, its refusal as the error, and its
// diagnostics as the grouped list the banner shows (the cli's text).

function diag(message: string, line: number, snippet: string): kernel.Diagnostic {
  return { scope: 'tree', severity: 'warn', rule: 'markdown-bullet', message, file: 'i.root', line, snippet };
}

function answer(diagnostics: kernel.Diagnostic[]): kernel.CmdReturns<'tree'> {
  return {
    root: 'i.root',
    nodes: [{ name: 'i.root', kind: 'doc', state: 'live', children: [], ancestors: [] }],
    diagnostics,
  } as kernel.CmdReturns<'tree'>;
}

describe('readTree', () => {

  it('a clean answer: the tree, no error, no warn', async () => {
    const res: kernel.CmdReturns<'tree'> = answer([]);
    const read: TreeRead = await readTree({ tree: vi.fn().mockResolvedValue(res) });
    expect(read).toEqual({ tree: res, error: null, warn: null });
  });

  it('diagnostics: the warn is the grouped list, one heading per message', async () => {
    const res: kernel.CmdReturns<'tree'> = answer([
      diag('missing bullet', 3, '[[beta]]'),
      diag('missing bullet', 5, '[[gamma]]'),
    ]);
    const read: TreeRead = await readTree({ tree: vi.fn().mockResolvedValue(res) });
    expect(read.tree).toBe(res);
    expect(read.error).toBeNull();
    expect(read.warn).toBe(
      'missing bullet:\n'
    + '\n'
    + '- i.root:3 "[[beta]]"\n'
    + '- i.root:5 "[[gamma]]"\n',
    );
  });

  it('a refusal: no tree, the error keeps the command message', async () => {
    const tree = vi.fn().mockRejectedValue(new Error('tree: duplicate entity names: alpha'));
    const read: TreeRead = await readTree({ tree });
    expect(read).toEqual({ tree: null, error: 'tree: duplicate entity names: alpha', warn: null });
  });

  it('a refusal with no index docs says so', async () => {
    const tree = vi.fn().mockRejectedValue(new Error('tree: there are no index docs'));
    const read: TreeRead = await readTree({ tree });
    expect(read.error).toBe('tree: there are no index docs');
  });

  it('a refused index: the error points to the file tree, never the duplicate list', async () => {
    const refused: Error = Object.assign(new Error('the index is refused: duplicate filenames: ...'), { rule: 'index-refused' });
    const read: TreeRead = await readTree({ tree: vi.fn().mockRejectedValue(refused) });
    expect(read).toEqual({ tree: null, error: 'the index is refused: see the file tree', warn: null });
  });

  it('a non-Error rejection still lands in the error slot, as text', async () => {
    const tree = vi.fn().mockRejectedValue('boom');
    const read: TreeRead = await readTree({ tree });
    expect(read).toEqual({ tree: null, error: 'boom', warn: null });
  });

});

/**
 * whether the view waits on the index (the loader) or reads the tree (its answer or its
 * refusal): a refused or failed build carries an index error, so it reads and shows it
 */
interface AwaitsCase { name: string; index: IndexStatus; awaits: boolean }

const AWAITS_CASES: AwaitsCase[] = [
  { name: 'a build running waits', index: { loading: true, ready: false, error: null }, awaits: true },
  { name: 'a rebuild running waits, even over a ready index', index: { loading: true, ready: true, error: null }, awaits: true },
  { name: 'no build begun yet waits', index: { loading: false, ready: false, error: null }, awaits: true },
  { name: 'a ready index reads', index: { loading: false, ready: true, error: null }, awaits: false },
  { name: 'a refused index reads, so its refusal shows', index: { loading: false, ready: false, error: 'duplicate filenames' }, awaits: false },
  { name: 'a failed build reads, so its refusal shows', index: { loading: false, ready: false, error: 'scan failed: parse down' }, awaits: false },
];

describe('awaitsIndex', () => {

  for (const c of AWAITS_CASES) {
    it(c.name, () => {
      expect(awaitsIndex(c.index)).toBe(c.awaits);
    });
  }

});
