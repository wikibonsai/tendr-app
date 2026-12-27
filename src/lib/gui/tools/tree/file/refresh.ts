/**
 * the file tree's listing, one at a time (createCoalesced). The tree also changes in place: a
 * command's move, create or delete, a folder opened. A listing that started before such a
 * change is older than the tree it would replace, so it is dropped and the vault is listed
 * again
 */
import { createCoalesced } from '$lib/gui/reactive/coalesced';
import type { Coalesced } from '$lib/gui/reactive/coalesced';
import type { FileEntry } from '$lib/system/types';

export interface TreeListingDeps {
  /** every entry under the vault root */
  list(): Promise<FileEntry[]>;
  /** the listing becomes the tree */
  apply(entries: FileEntry[]): void;
  /** a listing failed: the tree stays as it was */
  failed(error: unknown): void;
}

export interface TreeListing {
  /** list now when idle; during a listing, list once more after it */
  request(): Promise<void>;
  /** the tree just changed in place: a listing in flight is older than it */
  edited(): void;
}

export function createTreeListing(deps: TreeListingDeps): TreeListing {
  let edits: number = 0;
  const runner: Coalesced = createCoalesced(async (): Promise<void> => {
    const seen: number = edits;
    try {
      const entries: FileEntry[] = await deps.list();
      // the tree changed in place while the listing ran: list again once this run ends
      if (edits !== seen) {
        void runner.request();
        return;
      }
      deps.apply(entries);
    } catch (error) {
      deps.failed(error);
    }
  });
  return {
    request: runner.request,
    edited: (): void => { edits++; },
  };
}
