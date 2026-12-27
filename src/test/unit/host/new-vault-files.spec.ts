import { afterEach, describe, expect, it, vi } from 'vitest';

import * as synthesis from '@wikibonsai/synth-core';

import fixture from '../../../../src-tauri/test/fixtures/new-vault-files.json';
import { createInlineParseBackend, createMemFs, createMemPath } from '../../feat/harness';
import type { MemFs } from '../../feat/harness';

/**
 * src-tauri/test/fixtures/new-vault-files.json lists every file a new vault's init writes,
 * and src-tauri/test/fs_scope.rs sends each one through the app's write commands in a served vault.
 * Each list here is what synth-core's real init lands in an in-memory folder, so a file the
 * init starts writing fails this spec until the fixture names it
 */

interface NewVaultFiles {
  fresh: string[];
  starters: Record<string, string[]>;
}

const files: NewVaultFiles = fixture as NewVaultFiles;

function compose(fs: MemFs): synthesis.Synth {
  return synthesis.compose(
    { io: { fs, path: createMemPath() }, parse: createInlineParseBackend() },
    { getVaultPath: (): string => '' },
  );
}

/** run the init as the vault picker calls it, and list the files that landed, relative and sorted */
async function landed(opts?: { starter: string; offline: boolean }): Promise<string[]> {
  const fs: MemFs = createMemFs();
  await compose(fs).cmd.init('/vaults/new', opts);
  const paths: string[] = [...fs.files.keys()];
  return paths.filter((path: string): boolean => path.startsWith('/vaults/new/'))
              .map((path: string): string => path.slice('/vaults/new/'.length))
              .sort();
}

describe('new-vault-files fixture: every file a new vault\'s init writes', () => {

  afterEach(() => { vi.unstubAllGlobals(); });

  it('a fresh init lands the files the fixture lists', async () => {
    expect(await landed()).toEqual(files.fresh);
  });

  it('the fixture lists the files of every bundled starter', async () => {
    // a registry that cannot be reached lists the bundled starters, the ones an offline init uses
    vi.stubGlobal('fetch', vi.fn(async (): Promise<never> => { throw new Error('offline'); }));
    const list: synthesis.StarterList = await compose(createMemFs()).starters();
    expect(list.live).toBe(false);
    expect(Object.keys(files.starters).sort())
      .toEqual(list.starters.map((s: synthesis.StarterEntry): string => s.name).sort());
  });

  it('a minima init lands the files the fixture lists', async () => {
    expect(await landed({ starter: 'minima', offline: true })).toEqual(files.starters.minima);
  });

});
