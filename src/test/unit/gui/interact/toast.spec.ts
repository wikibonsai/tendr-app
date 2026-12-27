/**
 * toast store: the one place a failure or a notice tells the user. Pins: a failure keeps
 * the original message, toasts stack oldest first, a dismissal removes only its own toast,
 * and every failure is also logged. A keyed toast stands for a condition (the config fails
 * to load): a post replaces it in place, a clear ends it. A notice carries its own kind,
 * logs at info, and stands beside a failure without changing it
 */
import { describe, it, expect, vi } from 'vitest';
import { get } from 'svelte/store';
import { createToasts, type StandingFailure, type Toast, type ToastController, type ToastKind, type ToastPost } from '$lib/gui/interact/toast';
import { logged } from '../../fixtures/logged';

function messages(t: ToastController): string[] {
  return get(t.toasts).map((toast: Toast): string => toast.message);
}

describe('createToasts', () => {

  it('starts empty', () => {
    expect(get(createToasts().toasts)).toEqual([]);
  });

  it('fail shows the title and keeps the original error message', () => {
    const t: ToastController = createToasts();
    t.fail('Could not delete "a.md"', new Error('EBUSY: resource busy'));
    expect(get(t.toasts)).toEqual([
      expect.objectContaining({ title: 'Could not delete "a.md"', message: 'EBUSY: resource busy' }),
    ]);
  });

  it('EDGE: a thrown non-Error becomes its string form', () => {
    const t: ToastController = createToasts();
    t.fail('Could not delete "a.md"', 'trash unavailable');
    t.fail('Could not delete "b.md"', 42);
    expect(messages(t)).toEqual(['trash unavailable', '42']);
  });

  it('toasts stack oldest first, each with its own id', () => {
    const t: ToastController = createToasts();
    t.fail('one', new Error('first'));
    t.fail('two', new Error('second'));
    const toasts: Toast[] = get(t.toasts);
    expect(toasts.map((toast: Toast): string => toast.title)).toEqual(['one', 'two']);
    expect(toasts[0].id).not.toBe(toasts[1].id);
  });

  it('EDGE: the same failure twice shows twice (no dedupe hides a repeat)', () => {
    const t: ToastController = createToasts();
    t.fail('same', new Error('again'));
    t.fail('same', new Error('again'));
    expect(get(t.toasts)).toHaveLength(2);
  });

  it('dismiss removes only that toast', () => {
    const t: ToastController = createToasts();
    t.fail('one', new Error('first'));
    t.fail('two', new Error('second'));
    t.dismiss(get(t.toasts)[0].id);
    expect(messages(t)).toEqual(['second']);
  });

  it('EDGE: dismissing an unknown id changes nothing', () => {
    const t: ToastController = createToasts();
    t.fail('one', new Error('first'));
    t.dismiss(-1);
    expect(messages(t)).toEqual(['first']);
  });

  it('toasts stay until dismissed (no timer clears a failure)', async () => {
    const t: ToastController = createToasts();
    t.fail('one', new Error('first'));
    await new Promise<void>((resolve: () => void): void => { setTimeout(resolve, 20); });
    expect(get(t.toasts)).toHaveLength(1);
  });

  it('every failure is also logged with its title and the original error', () => {
    const t: ToastController = createToasts();
    const error: Error = new Error('EBUSY: resource busy');
    t.fail('Could not delete "a.md"', error);
    expect(logged('error')).toContainEqual(expect.objectContaining({
      tag: '[toast]',
      args: ['Could not delete "a.md":', error],
    }));
  });

});

const standing = (over: { title?: string; message?: string } = {}): ToastPost => ({
  title: over.title ?? 'config error',
  message: over.message ?? 'bad toml',
  excerpt: null,
  action: null,
  ondismiss: null,
});

describe('createToasts: keyed toasts', () => {

  it('post shows a failure under its key', () => {
    const t: ToastController = createToasts();
    t.post('config', standing());
    expect(get(t.toasts)).toEqual([expect.objectContaining({ kind: 'failure', key: 'config', title: 'config error', message: 'bad toml' })]);
  });

  it('a fail toast is a failure with no key, excerpt, action or ondismiss', () => {
    const t: ToastController = createToasts();
    t.fail('Could not delete "a.md"', new Error('EBUSY'));
    expect(get(t.toasts)).toEqual([expect.objectContaining({ kind: 'failure', key: null, excerpt: null, action: null, ondismiss: null })]);
  });

  it('EDGE: posting the same key again replaces it in place, keeping its id and position', () => {
    const t: ToastController = createToasts();
    t.post('config', standing({ message: 'first' }));
    t.fail('later', new Error('after'));
    const id: number = get(t.toasts)[0].id;
    t.post('config', standing({ message: 'second' }));
    expect(get(t.toasts).map((toast: Toast): string => toast.message)).toEqual(['second', 'after']);
    expect(get(t.toasts)[0].id).toBe(id);
  });

  it('clear removes only that key', () => {
    const t: ToastController = createToasts();
    t.post('config', standing());
    t.fail('other', new Error('stays'));
    t.clear('config');
    expect(messages(t)).toEqual(['stays']);
  });

  it('EDGE: clearing an absent key changes nothing', () => {
    const t: ToastController = createToasts();
    t.fail('other', new Error('stays'));
    t.clear('config');
    expect(messages(t)).toEqual(['stays']);
  });

  it('dismiss calls the toast\'s ondismiss once; a clear does not', () => {
    const t: ToastController = createToasts();
    const ondismiss = vi.fn();
    t.post('config', { ...standing(), ondismiss });
    t.dismiss(get(t.toasts)[0].id);
    expect(ondismiss).toHaveBeenCalledTimes(1);
    t.post('config', { ...standing(), ondismiss });
    t.clear('config');
    expect(ondismiss).toHaveBeenCalledTimes(1);
  });

  it('act runs the toast\'s action and keeps the toast up', async () => {
    const t: ToastController = createToasts();
    const run = vi.fn().mockResolvedValue(undefined);
    t.post('config', { ...standing(), action: { label: 'Open config.toml', failTitle: 'Could not open config.toml', run } });
    await t.act(get(t.toasts)[0].id);
    expect(run).toHaveBeenCalledTimes(1);
    expect(get(t.toasts)).toHaveLength(1);
  });

  it('EDGE: act on a toast with no action, or an unknown id, does nothing', async () => {
    const t: ToastController = createToasts();
    t.post('config', standing());
    await expect(t.act(get(t.toasts)[0].id)).resolves.toBeUndefined();
    await expect(t.act(-1)).resolves.toBeUndefined();
    expect(get(t.toasts)).toHaveLength(1);
  });

  it('FAILURE: a failed action becomes its own toast, with the original error', async () => {
    const t: ToastController = createToasts();
    const error: Error = new Error('no editor');
    t.post('config', { ...standing(), action: { label: 'Open config.toml', failTitle: 'Could not open config.toml', run: vi.fn().mockRejectedValue(error) } });
    await t.act(get(t.toasts)[0].id);
    expect(get(t.toasts)).toEqual([
      expect.objectContaining({ key: 'config' }),
      expect.objectContaining({ key: null, title: 'Could not open config.toml', message: 'no editor' }),
    ]);
  });

});

describe('createToasts: standing failures', () => {

  it('the first fail shows a keyed toast with the original error and logs it', () => {
    const t: ToastController = createToasts();
    const error: Error = new Error('disk full');
    t.standing('layout-save', 'Could not save the window layout').fail(error);
    expect(get(t.toasts)).toEqual([
      expect.objectContaining({ kind: 'failure', key: 'layout-save', title: 'Could not save the window layout', message: 'disk full' }),
    ]);
    expect(logged('error')).toContainEqual(expect.objectContaining({
      tag: '[toast]',
      args: ['Could not save the window layout:', error],
    }));
  });

  it('clear removes the toast once the operation works again', () => {
    const t: ToastController = createToasts();
    const save: StandingFailure = t.standing('layout-save', 'Could not save the window layout');
    save.fail(new Error('disk full'));
    save.clear();
    expect(get(t.toasts)).toEqual([]);
  });

  it('EDGE: a failure that keeps going shows and logs once', () => {
    const t: ToastController = createToasts();
    const save: StandingFailure = t.standing('layout-save', 'Could not save the window layout');
    save.fail(new Error('disk full'));
    save.fail(new Error('disk full'));
    expect(get(t.toasts)).toHaveLength(1);
    expect(logged('error')).toHaveLength(1);
  });

  it('EDGE: a dismissal holds while the failure keeps going', () => {
    const t: ToastController = createToasts();
    const save: StandingFailure = t.standing('layout-save', 'Could not save the window layout');
    save.fail(new Error('disk full'));
    t.dismiss(get(t.toasts)[0].id);
    save.fail(new Error('disk full'));
    expect(get(t.toasts)).toEqual([]);
  });

  it('EDGE: a failure after a clear is a new failure: it shows and logs again', () => {
    const t: ToastController = createToasts();
    const save: StandingFailure = t.standing('layout-save', 'Could not save the window layout');
    save.fail(new Error('disk full'));
    t.dismiss(get(t.toasts)[0].id);
    save.clear();
    save.fail(new Error('read only'));
    expect(messages(t)).toEqual(['read only']);
    expect(logged('error')).toHaveLength(2);
  });

  it('EDGE: clear with no failure changes nothing, and leaves other toasts', () => {
    const t: ToastController = createToasts();
    t.fail('other', new Error('stays'));
    t.standing('layout-save', 'Could not save the window layout').clear();
    expect(messages(t)).toEqual(['stays']);
  });

  it('EDGE: two standing failures keep their own toasts', () => {
    const t: ToastController = createToasts();
    const layout: StandingFailure = t.standing('layout-save', 'Could not save the window layout');
    const settings: StandingFailure = t.standing('settings-save', 'Could not save settings');
    layout.fail(new Error('a'));
    settings.fail(new Error('b'));
    layout.clear();
    expect(get(t.toasts)).toEqual([expect.objectContaining({ key: 'settings-save', message: 'b' })]);
  });

});

const NOTICE_TITLE: string = 'multiplex.json changed outside the app';
const NOTICE_DETAIL: string = '/my/vault/.tendr/multiplex.json: loaded the file\'s version; the app\'s unsaved layout changes were not written';

describe('createToasts: notices', () => {

  it('notify shows a notice with its title and detail', () => {
    const t: ToastController = createToasts();
    t.notify(NOTICE_TITLE, NOTICE_DETAIL);
    expect(get(t.toasts)).toEqual([
      expect.objectContaining({ kind: 'notice', key: null, title: NOTICE_TITLE, message: NOTICE_DETAIL, excerpt: null, action: null, ondismiss: null }),
    ]);
  });

  it('a notice is logged at info with its title and detail, never as an error', () => {
    const t: ToastController = createToasts();
    t.notify(NOTICE_TITLE, NOTICE_DETAIL);
    expect(logged('info')).toContainEqual(expect.objectContaining({
      tag: '[toast]',
      args: [`${NOTICE_TITLE}:`, NOTICE_DETAIL],
    }));
    expect(logged('error')).toEqual([]);
  });

  it('a notice stays until dismissed (no timer clears it)', async () => {
    const t: ToastController = createToasts();
    t.notify(NOTICE_TITLE, NOTICE_DETAIL);
    await new Promise<void>((resolve: () => void): void => { setTimeout(resolve, 20); });
    expect(get(t.toasts)).toHaveLength(1);
  });

  it('EDGE: a notice and a failure in one stack keep their kinds, oldest first', () => {
    const t: ToastController = createToasts();
    t.notify(NOTICE_TITLE, NOTICE_DETAIL);
    t.fail('Could not delete "a.md"', new Error('EBUSY'));
    expect(get(t.toasts).map((toast: Toast): ToastKind => toast.kind)).toEqual(['notice', 'failure']);
  });

  it('EDGE: dismiss removes a notice and leaves the failure beside it', () => {
    const t: ToastController = createToasts();
    t.notify(NOTICE_TITLE, NOTICE_DETAIL);
    t.fail('Could not delete "a.md"', new Error('EBUSY'));
    t.dismiss(get(t.toasts)[0].id);
    expect(get(t.toasts)).toEqual([expect.objectContaining({ kind: 'failure', message: 'EBUSY' })]);
  });

  it('FAILURE: fail beside notify is still a failure, logged as an error', () => {
    const t: ToastController = createToasts();
    const error: Error = new Error('EBUSY: resource busy');
    t.notify(NOTICE_TITLE, NOTICE_DETAIL);
    t.fail('Could not delete "a.md"', error);
    expect(get(t.toasts)[1]).toEqual(expect.objectContaining({ kind: 'failure', message: 'EBUSY: resource busy' }));
    expect(logged('error')).toEqual([expect.objectContaining({
      tag: '[toast]',
      args: ['Could not delete "a.md":', error],
    })]);
  });

});
