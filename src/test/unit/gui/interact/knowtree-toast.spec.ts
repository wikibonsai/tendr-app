/**
 * the knowtree build failed toast: each structural revision reads the outline's fatal
 * error, and one keyed toast in the shared stack points to the knowtree. Pins: it shows
 * once per error with the error's headline, follows a changing error in place, a dismissal
 * holds for that error, a clean build ends it, and a refused index raises none (the refused
 * index toast already stands)
 */
import { describe, it, expect, vi } from 'vitest';
import { get, writable, type Writable } from 'svelte/store';
import { bridgeKnowtreeToast, type KnowtreeErrorSource } from '$lib/gui/interact/knowtree-toast';
import { createToasts, type Toast, type ToastController } from '$lib/gui/interact/toast';

const INDENT: string = 'improper indentation found:\n'
                     + '\n'
                     + '- File "i.notes" Line 2 (over-indented): "    - [[gamma]]"\n';

const ROOT: string = 'knowtree root "i.root" not found: no index file has that name. '
                   + 'Set [knowtree] root in config.toml to an existing index file.';

interface Bridged {
  toasts: ToastController;
  show: ReturnType<typeof vi.fn>;
  /** set the index's state, then land a structural revision */
  land: (knowtreeError: string | null, indexError?: string | null) => void;
  knowtree: () => Toast | undefined;
}

function setup(show = vi.fn().mockResolvedValue(undefined)): Bridged {
  const revision: Writable<number> = writable(0);
  let knowtreeError: string | null = null;
  let indexError: string | null = null;
  const source: KnowtreeErrorSource = { knowtreeError: () => knowtreeError, indexError: () => indexError };
  const toasts: ToastController = createToasts();
  bridgeKnowtreeToast(revision, source, toasts, show);
  return {
    toasts,
    show,
    land: (k: string | null, i: string | null = null): void => {
      knowtreeError = k;
      indexError = i;
      revision.update((n: number): number => n + 1);
    },
    knowtree: () => get(toasts.toasts).find((t: Toast): boolean => t.key === 'knowtree'),
  };
}

describe('bridgeKnowtreeToast', () => {

  it('a clean build shows no toast', () => {
    const b = setup();
    b.land(null);
    expect(b.knowtree()).toBeUndefined();
  });

  it('a failed build shows one toast with the error\'s headline, and points to the knowtree', () => {
    const b = setup();
    b.land(INDENT);
    expect(b.knowtree()).toEqual(expect.objectContaining({
      title: 'knowtree build failed',
      message: 'improper indentation found: see the knowtree',
    }));
    expect(get(b.toasts.toasts)).toHaveLength(1);
  });

  it('a one line error keeps the text before its first colon as the headline', () => {
    const b = setup();
    b.land(ROOT);
    expect(b.knowtree()?.message).toBe('knowtree root "i.root" not found: see the knowtree');
  });

  it('clicking it opens the knowtree with its log', async () => {
    const b = setup();
    b.land(INDENT);
    expect(b.knowtree()!.action?.label).toBe('Show in knowtree');
    await b.toasts.act(b.knowtree()!.id);
    expect(b.show).toHaveBeenCalledTimes(1);
  });

  it('a later revision with the same error leaves the one toast', () => {
    const b = setup();
    b.land(INDENT);
    b.land(INDENT);
    expect(get(b.toasts.toasts)).toHaveLength(1);
  });

  it('a changed error updates the toast in place', () => {
    const b = setup();
    b.land(INDENT);
    const id: number = b.knowtree()!.id;
    b.land(ROOT);
    expect(b.knowtree()).toEqual(expect.objectContaining({ id, message: 'knowtree root "i.root" not found: see the knowtree' }));
  });

  it('the fix clears the toast', () => {
    const b = setup();
    b.land(INDENT);
    b.land(null);
    expect(b.knowtree()).toBeUndefined();
  });

  // edge

  it('a refused index raises no knowtree toast, and clears a standing one', () => {
    const b = setup();
    b.land(INDENT);
    b.land(INDENT, 'duplicate filenames: ...');
    expect(b.knowtree()).toBeUndefined();
  });

  it('a dismissal holds while the error lasts, and a new failure shows again', () => {
    const b = setup();
    b.land(INDENT);
    b.toasts.dismiss(b.knowtree()!.id);
    b.land(ROOT);
    expect(b.knowtree()).toBeUndefined();
    b.land(null);
    b.land(INDENT);
    expect(b.knowtree()).toBeDefined();
  });

  // error

  it('a failed open becomes its own toast', async () => {
    const b = setup(vi.fn().mockRejectedValue(new Error('no pane can hold the knowtree')));
    b.land(INDENT);
    await b.toasts.act(b.knowtree()!.id);
    expect(get(b.toasts.toasts)).toEqual(expect.arrayContaining([
      expect.objectContaining({ title: 'Could not open the knowtree', message: 'no pane can hold the knowtree' }),
    ]));
  });

});
