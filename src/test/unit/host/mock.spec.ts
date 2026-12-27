import { describe, it, expect } from 'vitest';
import { createMockPlatform } from './mock';
import type { MockPlatform } from './mock';
import type { PlatformAdapter } from '$lib/system/types';
import type { FileEntry } from '$lib/system/types';

// Captures the reusable platform surface (the in-memory adapter used by tests +
// storybook). Tauri-free by design, so it survives the system/ → host/ split as a
// pure import-path change.
describe('mock platform adapter', () => {

  function seeded(): PlatformAdapter {
    return createMockPlatform([
      { path: '/vault', content: '', isFolder: true },
      { path: '/vault/a.md', content: '# A', isFolder: false },
      { path: '/vault/b.md', content: '# B', isFolder: false },
    ]);
  }

  it('exposes the full adapter shape (fs / path / dialog / shell / vaults / window)', () => {
    const p: PlatformAdapter = seeded();
    expect(p.fs).toBeDefined();
    expect(p.path).toBeDefined();
    expect(p.dialog).toBeDefined();
    expect(p.shell).toBeDefined();
    expect(p.vaults).toBeDefined();
    expect(p.window).toBeDefined();
  });

  it('window: a fired event reaches each live subscription, and an unlisten ends only its own', async () => {
    const p: MockPlatform = createMockPlatform();
    const focused: boolean[] = [];
    const requests: number[] = [];
    const offFocus: () => void = await p.window.onFocusChanged((f: boolean): void => { focused.push(f); });
    const offClose: () => void = await p.window.onCloseRequested(async (): Promise<void> => { requests.push(1); });
    expect(p.window.subscriptions()).toBe(2);
    p.window.fireFocusChanged(true);
    p.window.fireFocusChanged(false);
    await p.window.fireCloseRequested({ preventDefault: (): void => {} });
    expect(focused).toEqual([true, false]);
    expect(requests).toEqual([1]);
    offFocus();
    p.window.fireFocusChanged(true);
    expect(focused).toEqual([true, false]);
    expect(p.window.subscriptions()).toBe(1);
    offClose();
    expect(p.window.subscriptions()).toBe(0);
  });

  it('vaults: with no host dialog every pick cancels and the list stays empty', async () => {
    const p: PlatformAdapter = seeded();
    expect(await p.vaults.pick()).toBeNull();
    expect(await p.vaults.pickLocation()).toBeNull();
    expect(await p.vaults.list()).toEqual([]);
  });

  it('vaults: naming a new vault before a location is picked rejects, as the host does', async () => {
    const p: PlatformAdapter = seeded();
    await expect(p.vaults.addInLocation('notes')).rejects.toThrow('pick a location for the new vault first');
    await expect(p.vaults.probeInLocation('notes')).rejects.toThrow('pick a location for the new vault first');
    await expect(p.vaults.rename('/g/nope', 'x')).rejects.toThrow('no vault is listed at /g/nope');
  });

  it('fs.readTextFile returns seeded content; missing throws', async () => {
    const p: PlatformAdapter = seeded();
    expect(await p.fs.readTextFile('/vault/a.md')).toBe('# A');
    await expect(p.fs.readTextFile('/vault/nope.md')).rejects.toThrow();
  });

  it('fs.readDir lists direct children only', async () => {
    const p: PlatformAdapter = seeded();
    const names: string[] = (await p.fs.readDir('/vault')).map((e: FileEntry) => e.name).sort();
    expect(names).toEqual(['a.md', 'b.md']);
  });

  it('fs.writeTextFile then readTextFile round-trips; exists reflects it', async () => {
    const p: PlatformAdapter = seeded();
    expect(await p.fs.exists('/vault/c.md')).toBe(false);
    await p.fs.writeTextFile('/vault/c.md', '# C');
    expect(await p.fs.exists('/vault/c.md')).toBe(true);
    expect(await p.fs.readTextFile('/vault/c.md')).toBe('# C');
  });

  it('happy path: fs.renameFile with replace lands over a file, as the host does', async () => {
    const p: PlatformAdapter = seeded();
    await p.fs.renameFile('/vault/a.md', '/vault/b.md', { replace: true });
    expect(await p.fs.readTextFile('/vault/b.md')).toBe('# A');
    expect(await p.fs.exists('/vault/a.md')).toBe(false);
  });

  it('error: fs.renameFile without replace refuses a taken name and keeps both files, as the host does', async () => {
    const p: PlatformAdapter = seeded();
    await expect(p.fs.renameFile('/vault/a.md', '/vault/b.md', { replace: false })).rejects.toThrow('File exists: /vault/b.md');
    expect(await p.fs.readTextFile('/vault/a.md')).toBe('# A');
    expect(await p.fs.readTextFile('/vault/b.md')).toBe('# B');
  });

  it('path helpers compose as expected', async () => {
    const p: PlatformAdapter = seeded();
    expect(await p.path.dirname('/vault/a.md')).toBe('/vault');
    expect(await p.path.basename('/vault/a.md')).toBe('a.md');
    expect(await p.path.join('/vault', 'sub', 'x.md')).toBe('/vault/sub/x.md');
  });

  // failure injection — the seam error-branch specs use to make disk ops reject.
  describe('failNext (failure injection)', () => {

    it('rejects exactly the NEXT call of the injected op, then behaves normally', async () => {
      const p: MockPlatform = createMockPlatform([
        { path: '/vault/a.md', content: '# A', isFolder: false },
      ]);
      p.failNext('writeTextFile', new Error('disk full'));
      await expect(p.fs.writeTextFile('/vault/a.md', 'x')).rejects.toThrow('disk full');
      // the failed write must NOT have mutated the store
      expect(await p.fs.readTextFile('/vault/a.md')).toBe('# A');
      // next call is back to the default success path
      await p.fs.writeTextFile('/vault/a.md', '# A2');
      expect(await p.fs.readTextFile('/vault/a.md')).toBe('# A2');
    });

    it('queues FIFO — two injections fail the next two calls, other ops untouched', async () => {
      const p: MockPlatform = createMockPlatform([
        { path: '/vault/a.md', content: '# A', isFolder: false },
      ]);
      p.failNext('readTextFile', new Error('first'));
      p.failNext('readTextFile', new Error('second'));
      await expect(p.fs.readTextFile('/vault/a.md')).rejects.toThrow('first');
      await expect(p.fs.readTextFile('/vault/a.md')).rejects.toThrow('second');
      expect(await p.fs.readTextFile('/vault/a.md')).toBe('# A');
      // an injection on ONE op never bleeds into another
      p.failNext('removeFile');
      expect(await p.fs.exists('/vault/a.md')).toBe(true);
      await expect(p.fs.removeFile('/vault/a.md')).rejects.toThrow(/injected removeFile failure/);
    });

  });

});
