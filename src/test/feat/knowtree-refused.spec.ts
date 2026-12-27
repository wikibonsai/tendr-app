/**
 * the knowledge tree over a refused index (feat tier): a vault with a shared filename builds
 * no answerable index, and the view reads the refusal instead of waiting on the loader. The
 * refusal is the index's error, never the knowtree's: the view points to the file tree
 */
import { describe, it, expect } from 'vitest';

import { setupVault } from './harness';
import type { VaultHandle } from './harness';
import { awaitsIndex, readTree } from '$lib/gui/tools/tree/know/read';
import type { IndexStatus, TreeRead } from '$lib/gui/tools/tree/know/read';

const ROOT: string = '/vault/tree/index/i.root.md';

/** the index status the view sees once the build has run */
function built(v: VaultHandle): IndexStatus {
  return { loading: false, ready: v.caudex.isReady(), error: v.caudex.indexError() };
}

describe('feat: the knowledge tree over a refused index', () => {

  it('a healthy vault reads its tree', async () => {
    const v: VaultHandle = await setupVault({ seed: { [ROOT]: '- [[dup]]\n', '/vault/dup.md': '# one\n' } });
    expect(awaitsIndex(built(v))).toBe(false);
    const read: TreeRead = await readTree(v.synth.cmd);
    expect(read.error).toBeNull();
    expect(read.tree?.root).toBe('i.root');
  });

  it('a shared filename: the view reads, and the refusal is its error', async () => {
    const v: VaultHandle = await setupVault({
      seed: { [ROOT]: '- [[dup]]\n', '/vault/a/dup.md': '# one\n', '/vault/b/dup.md': '# two\n' },
    });
    expect(awaitsIndex(built(v))).toBe(false);
    const read: TreeRead = await readTree(v.synth.cmd);
    expect(read.tree).toBeNull();
    expect(read.error).toBe('the index is refused: see the file tree');
    expect(v.caudex.knowtreeError()).toBeNull();
  });

});
