/**
 * FileTree mounted under the app context (the stories' AppContext decorator) over the
 * mock platform: the host's window reaches it only through the platform adapter
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import type { MockInstance } from 'vitest';
import { mount, unmount, flushSync } from 'svelte';

import type { FileEntry } from '$lib/system/types';
import FileTreeInApp from './fixtures/FileTreeInApp.svelte';
import { createMockPlatform } from '../../../../host/mock';
import type { MockPlatform } from '../../../../host/mock';

interface Rig {
  platform: MockPlatform;
  /** every vault listing the tree asked the platform for */
  listed: MockInstance<(rootPath: string) => Promise<FileEntry[]>>;
  target: HTMLElement;
  close: () => void;
}

/** the async mount work: the first listing and the window subscription */
async function settle(): Promise<void> {
  await new Promise<void>((r) => setTimeout(r, 0));
}

let open: Rig | null = null;

async function mounted(): Promise<Rig> {
  const platform: MockPlatform = createMockPlatform([
    { path: '/vault', content: '', isFolder: true },
    { path: '/vault/a.md', content: '# A', isFolder: false },
  ]);
  const listed: MockInstance<(rootPath: string) => Promise<FileEntry[]>> = vi.spyOn(platform.fs, 'listDirEntries');
  const target: HTMLElement = document.createElement('div');
  document.body.appendChild(target);
  const app = mount(FileTreeInApp, { target, props: { platform, rootPath: '/vault' } });
  flushSync();
  await settle();
  open = { platform, listed, target, close: (): void => { unmount(app); target.remove(); open = null; } };
  return open;
}

afterEach((): void => { open?.close(); });

describe('FileTree under the app context', () => {

  it('mounts through the story decorator and lists the vault once', async () => {
    const r: Rig = await mounted();
    expect(r.listed).toHaveBeenCalledOnce();
    expect(r.listed).toHaveBeenCalledWith('/vault');
    expect(r.target.textContent).toContain('vault');   // the root row; jsdom gives the virtual list no viewport
  });

  it('subscribes to the platform window and lets go on unmount', async () => {
    const r: Rig = await mounted();
    expect(r.platform.window.subscriptions()).toBe(1);
    r.close();
    expect(r.platform.window.subscriptions()).toBe(0);
  });

  it('lists the vault again when the window regains focus', async () => {
    const r: Rig = await mounted();
    r.listed.mockClear();
    r.platform.window.fireFocusChanged(true);
    await settle();
    expect(r.listed).toHaveBeenCalledOnce();
    expect(r.listed).toHaveBeenCalledWith('/vault');
  });

  it('a focus loss lists nothing', async () => {
    const r: Rig = await mounted();
    r.listed.mockClear();
    r.platform.window.fireFocusChanged(false);
    await settle();
    expect(r.listed).not.toHaveBeenCalled();
  });

});
