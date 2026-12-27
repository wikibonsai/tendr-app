import { describe, it, expect, vi, afterEach } from 'vitest';
import { mount, unmount, flushSync } from 'svelte';
import ToastStack from '$lib/gui/components/widget/ToastStack.svelte';
import { CTX } from '$lib/gui/context';
import { createToasts, type ToastController } from '$lib/gui/interact/toast';

/**
 * the one toast host. Pins: each toast shows its title and message, toasts stack, the
 * close button dismisses only its own toast, an excerpt keeps its layout, a toast
 * with an action opens on click, and a notice renders in the neutral tone as a status
 * while a failure stays an alert
 */

let mounted: ReturnType<typeof mount> | null = null;

function setup(): ToastController {
  const toasts: ToastController = createToasts();
  mounted = mount(ToastStack, {
    target: document.body,
    context: new Map<string, unknown>([[CTX.TOASTS, toasts]]),
  });
  return toasts;
}

function shown(): HTMLElement[] {
  return [...document.body.querySelectorAll<HTMLElement>('.toast')];
}

afterEach(() => {
  if (mounted) unmount(mounted);
  mounted = null;
});

describe('ToastStack', () => {

  it('shows nothing while no toast stands', () => {
    setup();
    expect(shown()).toHaveLength(0);
  });

  it('a failure shows its title and the original message, as an alert', () => {
    const toasts: ToastController = setup();
    toasts.fail('Could not delete "a.md"', new Error('EBUSY: resource busy'));
    flushSync();
    expect(shown()).toHaveLength(1);
    expect(shown()[0].getAttribute('role')).toBe('alert');
    expect(shown()[0].textContent).toContain('Could not delete "a.md"');
    expect(shown()[0].textContent).toContain('EBUSY: resource busy');
  });

  it('toasts stack, oldest first', () => {
    const toasts: ToastController = setup();
    toasts.fail('one', new Error('first'));
    toasts.fail('two', new Error('second'));
    flushSync();
    expect(shown().map((el: HTMLElement): string => el.textContent ?? '')).toEqual([
      expect.stringContaining('first'),
      expect.stringContaining('second'),
    ]);
  });

  it('the close button dismisses only its own toast', () => {
    const toasts: ToastController = setup();
    toasts.fail('one', new Error('first'));
    toasts.fail('two', new Error('second'));
    flushSync();
    shown()[0].querySelector<HTMLButtonElement>('button[aria-label="Dismiss"]')!.click();
    flushSync();
    expect(shown()).toHaveLength(1);
    expect(shown()[0].textContent).toContain('second');
  });

  it('an excerpt renders preformatted, so the caret lines up', () => {
    const toasts: ToastController = setup();
    toasts.post('config', {
      title: 'config error',
      message: 'bad toml',
      excerpt: '1 | a =\n'
             + '  |    ^',
      action: null,
      ondismiss: null,
    });
    flushSync();
    expect(shown()[0].querySelector('pre')?.textContent).toBe(
      '1 | a =\n'
    + '  |    ^',
    );
  });

  it('a toast with an action opens on click, titled by its label', async () => {
    const toasts: ToastController = setup();
    const run = vi.fn().mockResolvedValue(undefined);
    toasts.post('config', { title: 'config error', message: 'bad toml', excerpt: null, action: { label: 'Open config.toml', failTitle: 'Could not open config.toml', run }, ondismiss: null });
    flushSync();
    const open: HTMLButtonElement = shown()[0].querySelector<HTMLButtonElement>('.toast-open')!;
    expect(open.title).toBe('Open config.toml');
    open.click();
    await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(1));
  });

  it('EDGE: a toast without an action has nothing to open', () => {
    const toasts: ToastController = setup();
    toasts.fail('one', new Error('first'));
    flushSync();
    expect(shown()[0].querySelector('.toast-open')).toBeNull();
  });

  it('a notice shows its title and detail in the neutral tone, as a status', () => {
    const toasts: ToastController = setup();
    toasts.notify('multiplex.json changed outside the app', '/my/vault/.tendr/multiplex.json: loaded the file\'s version');
    flushSync();
    expect(shown()).toHaveLength(1);
    expect(shown()[0].classList.contains('toast-notice')).toBe(true);
    expect(shown()[0].getAttribute('role')).toBe('status');
    expect(shown()[0].textContent).toContain('multiplex.json changed outside the app');
    expect(shown()[0].textContent).toContain('loaded the file\'s version');
  });

  it('EDGE: a notice and a failure in one stack each keep their tone', () => {
    const toasts: ToastController = setup();
    toasts.notify('settings.json changed outside the app', 'detail');
    toasts.fail('Could not delete "a.md"', new Error('EBUSY'));
    flushSync();
    expect(shown().map((el: HTMLElement): boolean => el.classList.contains('toast-notice'))).toEqual([true, false]);
    expect(shown().map((el: HTMLElement): string | null => el.getAttribute('role'))).toEqual(['status', 'alert']);
  });

});
