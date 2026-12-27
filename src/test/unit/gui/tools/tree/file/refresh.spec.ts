/**
 * the file tree's listing: a listing that started before the tree changed in place (a move
 * landing, a row created) is older than the tree it would replace, so it is dropped and the
 * vault is listed again
 */
import { describe, it, expect, vi } from 'vitest';
import type { Mock } from 'vitest';

import type { FileEntry } from '$lib/system/types';
import { createTreeListing } from '$lib/gui/tools/tree/file/refresh';
import type { TreeListing } from '$lib/gui/tools/tree/file/refresh';

interface Rig {
  listing: TreeListing;
  /** every listing asked for, in order; each settles when the case says */
  asked: { resolve: (entries: FileEntry[]) => void; reject: (error: unknown) => void }[];
  apply: Mock<(entries: FileEntry[]) => void>;
  failed: Mock<(error: unknown) => void>;
}

function rig(): Rig {
  const asked: Rig['asked'] = [];
  const list = (): Promise<FileEntry[]> => new Promise<FileEntry[]>((resolve, reject): void => {
    asked.push({ resolve, reject });
  });
  const apply: Mock<(entries: FileEntry[]) => void> = vi.fn();
  const failed: Mock<(error: unknown) => void> = vi.fn();
  return { listing: createTreeListing({ list, apply, failed }), asked, apply, failed };
}

function entry(path: string): FileEntry {
  return { path, name: path.split('/').pop() as string, isFolder: false } as FileEntry;
}

/** let the settled listing's continuation run */
async function tick(): Promise<void> {
  await new Promise<void>((r) => setTimeout(r, 0));
}

describe('createTreeListing', () => {

  it('happy path: a listing with no change to the tree meanwhile becomes the tree', async () => {
    const r: Rig = rig();
    const done: Promise<void> = r.listing.request();
    r.asked[0].resolve([entry('/vault/a.md')]);
    await done;
    expect(r.apply).toHaveBeenCalledExactlyOnceWith([entry('/vault/a.md')]);
    expect(r.asked).toHaveLength(1);
  });

  it('warning: a listing that settles after the tree changed in place is dropped, and the vault is listed again', async () => {
    const r: Rig = rig();
    void r.listing.request();
    // the move lands in the tree while the listing is in flight
    r.listing.edited();
    r.asked[0].resolve([entry('/vault/a/n.md')]);
    await tick();
    expect(r.apply).not.toHaveBeenCalled();
    expect(r.asked).toHaveLength(2);
    r.asked[1].resolve([entry('/vault/b/n.md')]);
    await tick();
    expect(r.apply).toHaveBeenCalledExactlyOnceWith([entry('/vault/b/n.md')]);
  });

  it('edge case: a change to the tree before the listing starts leaves the listing whole', async () => {
    const r: Rig = rig();
    r.listing.edited();
    const done: Promise<void> = r.listing.request();
    r.asked[0].resolve([entry('/vault/b/n.md')]);
    await done;
    expect(r.apply).toHaveBeenCalledExactlyOnceWith([entry('/vault/b/n.md')]);
    expect(r.asked).toHaveLength(1);
  });

  it('error: a failed listing is reported and leaves the tree as it was', async () => {
    const r: Rig = rig();
    const done: Promise<void> = r.listing.request();
    r.asked[0].reject(new Error('EACCES'));
    await done;
    expect(r.failed).toHaveBeenCalledExactlyOnceWith(new Error('EACCES'));
    expect(r.apply).not.toHaveBeenCalled();
  });

});
