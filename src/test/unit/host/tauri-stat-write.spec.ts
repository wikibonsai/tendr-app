/**
 * the Tauri fs adapter's stat and writes against the synth-core port: stat maps the
 * Rust file_stat answer (symlink flag, mode, read-only), and a write passes the port's
 * mode to the Rust write_text_path and write_binary_path. synth-core's atomic writes read both
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

import type { FileStat } from '$lib/system/types';

vi.mock('@tauri-apps/plugin-fs', () => ({
  readDir: vi.fn(),
  mkdir: vi.fn(),
  readTextFile: vi.fn(),
  writeTextFile: vi.fn(),
  writeFile: vi.fn(),
  rename: vi.fn(),
  remove: vi.fn(),
  exists: vi.fn(),
}));
vi.mock('@tauri-apps/api/path', () => ({ dirname: vi.fn(), basename: vi.fn(), join: vi.fn() }));
vi.mock('@tauri-apps/plugin-dialog', () => ({ confirm: vi.fn(), save: vi.fn(), open: vi.fn() }));
vi.mock('@tauri-apps/plugin-opener', () => ({ openUrl: vi.fn(), revealItemInDir: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));
vi.mock('$lib/watch/tauri-watch', () => ({ tauriWatch: undefined }));

import * as core from '@tauri-apps/api/core';
import * as pluginFs from '@tauri-apps/plugin-fs';

import { tauriPlatform } from '$lib/host/tauri-env';

/** the Rust file_stat answer over IPC */
interface RustStat {
  mtime: number;
  is_folder: boolean;
  is_symlink: boolean;
  mode: number | null;
  readonly: boolean;
}

interface StatCase {
  name: string;
  rust: RustStat;
  expect: FileStat;
}

const STAT_CASES: Record<string, StatCase[]> = {
  'success': [
    {
      name: 'a writable file reports its mode',
      rust: { mtime: 7, is_folder: false, is_symlink: false, mode: 0o640, readonly: false },
      expect: { mtime: 7, isFolder: false, isSymlink: false, mode: 0o640, readonly: false },
    },
  ],
  'edge': [
    {
      name: 'a read-only file reports read-only',
      rust: { mtime: 7, is_folder: false, is_symlink: false, mode: 0o444, readonly: true },
      expect: { mtime: 7, isFolder: false, isSymlink: false, mode: 0o444, readonly: true },
    },
    {
      name: 'a symlinked file reports the symlink, with the target\'s mode',
      rust: { mtime: 7, is_folder: false, is_symlink: true, mode: 0o600, readonly: false },
      expect: { mtime: 7, isFolder: false, isSymlink: true, mode: 0o600, readonly: false },
    },
    {
      name: 'an os with no mode bits reports a null mode',
      rust: { mtime: 7, is_folder: true, is_symlink: false, mode: null, readonly: false },
      expect: { mtime: 7, isFolder: true, isSymlink: false, mode: null, readonly: false },
    },
  ],
};

describe('host/tauri-env fs.stat', () => {

  beforeEach(() => vi.mocked(core.invoke).mockReset());

  for (const [tier, tests] of Object.entries(STAT_CASES)) {
    describe(tier, () => {

      for (const test of tests) {
        it(test.name, async () => {
          vi.mocked(core.invoke).mockResolvedValueOnce(test.rust);
          expect(await tauriPlatform.fs.stat('/vault/a.md')).toStrictEqual(test.expect);
          expect(core.invoke).toHaveBeenCalledWith('file_stat', { path: '/vault/a.md' });
        });
      }

    });
  }

  describe('failure', () => {

    it('a stat the Rust side refuses rejects with its message', async () => {
      vi.mocked(core.invoke).mockRejectedValueOnce('No such file or directory (os error 2)');
      await expect(tauriPlatform.fs.stat('/vault/gone.md'))
        .rejects.toBe('No such file or directory (os error 2)');
    });

  });

});

describe('host/tauri-env fs writes', () => {

  beforeEach(() => {
    vi.mocked(core.invoke).mockReset();
  });

  describe('success', () => {

    it('a text write passes the mode to rust', async () => {
      await tauriPlatform.fs.writeTextFile('/vault/a.md', 'x', { mode: 0o600 });
      expect(core.invoke).toHaveBeenCalledWith('write_text_path', { path: '/vault/a.md', contents: 'x', mode: 0o600 });
      expect(pluginFs.writeTextFile).not.toHaveBeenCalled();
    });

    it('a binary write passes the bytes and the mode to rust', async () => {
      const bytes: Uint8Array = new Uint8Array([1, 2]);
      await tauriPlatform.fs.writeBinaryFile('/vault/a.png', bytes, { mode: 0o600 });
      expect(core.invoke).toHaveBeenCalledWith('write_binary_path', bytes, { headers: { path: '%2Fvault%2Fa.png', mode: '384' } });
      expect(pluginFs.writeFile).not.toHaveBeenCalled();
    });

  });

  describe('edge', () => {

    it('a write with no mode passes none', async () => {
      await tauriPlatform.fs.writeTextFile('/vault/a.md', 'x');
      expect(core.invoke).toHaveBeenCalledWith('write_text_path', { path: '/vault/a.md', contents: 'x', mode: undefined });
    });

  });

  describe('failure', () => {

    it('a write rust refuses rejects with its message', async () => {
      vi.mocked(core.invoke).mockRejectedValueOnce('No space left on device (os error 28)');
      await expect(tauriPlatform.fs.writeTextFile('/vault/a.md', 'x', { mode: 0o600 }))
        .rejects.toBe('No space left on device (os error 28)');
    });

    it('a binary write rust refuses rejects with its message', async () => {
      vi.mocked(core.invoke).mockRejectedValueOnce('Permission denied (os error 13)');
      await expect(tauriPlatform.fs.writeBinaryFile('/vault/a.png', new Uint8Array([1])))
        .rejects.toBe('Permission denied (os error 13)');
    });

  });

});
