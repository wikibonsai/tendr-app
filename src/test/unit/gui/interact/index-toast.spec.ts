/**
 * the refused index toast: each structural revision reads the index's refusal, and one keyed
 * toast in the shared stack points to the file tree. Pins: it shows once per refusal, counts
 * the files that share a filename, follows a changing refusal in place, a dismissal holds
 * for that refusal, a clean index ends it, and a failed build shows its own message
 */
import { describe, it, expect, vi } from 'vitest';
import { get, writable, type Writable } from 'svelte/store';
import { bridgeIndexToast, type IndexErrorSource } from '$lib/gui/interact/index-toast';
import { createToasts, type Toast, type ToastController } from '$lib/gui/interact/toast';

type Duplicates = ReturnType<IndexErrorSource['duplicates']>;

const DUP: Duplicates = [{ filename: 'dup', uris: ['/vault/a/dup.md', '/vault/b/dup.md'] }];
const DUP_3: Duplicates = [{ filename: 'dup', uris: ['/vault/a/dup.md', '/vault/b/dup.md', '/vault/c/dup.md'] }];

interface Bridged {
  toasts: ToastController;
  show: ReturnType<typeof vi.fn>;
  /** set the index's state, then land a structural revision */
  land: (error: string | null, duplicates: Duplicates) => void;
  index: () => Toast | undefined;
}

function setup(show = vi.fn().mockResolvedValue(undefined)): Bridged {
  const revision: Writable<number> = writable(0);
  let error: string | null = null;
  let duplicates: Duplicates = [];
  const source: IndexErrorSource = { indexError: () => error, duplicates: () => duplicates };
  const toasts: ToastController = createToasts();
  bridgeIndexToast(revision, source, toasts, show);
  return {
    toasts,
    show,
    land: (e: string | null, d: Duplicates): void => {
      error = e;
      duplicates = d;
      revision.update((n: number): number => n + 1);
    },
    index: () => get(toasts.toasts).find((t: Toast): boolean => t.key === 'index'),
  };
}

describe('bridgeIndexToast', () => {

  it('a clean index shows no toast', () => {
    const b = setup();
    b.land(null, []);
    expect(b.index()).toBeUndefined();
  });

  it('a refusal shows one toast counting the files that share a filename, and points to the file tree', () => {
    const b = setup();
    b.land('duplicate filenames: ...', DUP);
    expect(b.index()).toEqual(expect.objectContaining({
      title: 'index refused',
      message: '2 files share a filename: see the file tree',
    }));
    expect(get(b.toasts.toasts)).toHaveLength(1);
  });

  it('clicking it opens the file tree with its index log', async () => {
    const b = setup();
    b.land('duplicate filenames: ...', DUP);
    expect(b.index()!.action?.label).toBe('Show in file tree');
    await b.toasts.act(b.index()!.id);
    expect(b.show).toHaveBeenCalledTimes(1);
  });

  it('a later revision with the same refusal leaves the one toast', () => {
    const b = setup();
    b.land('duplicate filenames: ...', DUP);
    b.land('duplicate filenames: ...', DUP);
    expect(get(b.toasts.toasts)).toHaveLength(1);
  });

  it('a third copy updates the count in place', () => {
    const b = setup();
    b.land('duplicate filenames: ...', DUP);
    const id: number = b.index()!.id;
    b.land('duplicate filenames: ...', DUP_3);
    expect(b.index()).toEqual(expect.objectContaining({ id, message: '3 files share a filename: see the file tree' }));
  });

  it('the fix clears the toast', () => {
    const b = setup();
    b.land('duplicate filenames: ...', DUP);
    b.land(null, []);
    expect(b.index()).toBeUndefined();
  });

  // edge
  it('a dismissal holds while the refusal lasts, and a new refusal shows again', () => {
    const b = setup();
    b.land('duplicate filenames: ...', DUP);
    b.toasts.dismiss(b.index()!.id);
    b.land('duplicate filenames: ...', DUP_3);
    expect(b.index()).toBeUndefined();
    b.land(null, []);
    b.land('duplicate filenames: ...', DUP);
    expect(b.index()).toBeDefined();
  });

  // failure
  it('a failed open becomes its own toast', async () => {
    const b = setup(vi.fn().mockRejectedValue(new Error('no pane can hold the file tree')));
    b.land('duplicate filenames: ...', DUP);
    await b.toasts.act(b.index()!.id);
    expect(get(b.toasts.toasts)).toEqual(expect.arrayContaining([
      expect.objectContaining({ title: 'Could not open the file tree', message: 'no pane can hold the file tree' }),
    ]));
  });

  it('a failed build shows its own message', () => {
    const b = setup();
    b.land('scan failed: parse down', []);
    expect(b.index()).toEqual(expect.objectContaining({
      title: 'index refused',
      message: 'scan failed: parse down: see the file tree',
    }));
  });

});
