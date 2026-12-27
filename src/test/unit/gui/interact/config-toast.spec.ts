/**
 * the config failure toast: the config error signal drives one keyed toast in the shared
 * stack. Pins: it follows the error, clicking opens the named file, a dismissal holds for
 * one failure, a clean load ends that failure, and a failed open is reported
 */
import { describe, it, expect, vi } from 'vitest';
import { get } from 'svelte/store';
import { bridgeConfigToast } from '$lib/gui/interact/config-toast';
import { createConfigSignals } from '$lib/gui/state/config';
import { createToasts, type Toast, type ToastController } from '$lib/gui/interact/toast';

const BROKEN: string = 'config: failed to load config.toml: bad toml';

interface Bridged {
  signals: ReturnType<typeof createConfigSignals>;
  toasts: ToastController;
  open: ReturnType<typeof vi.fn>;
  config: () => Toast | undefined;
}

function setup(open = vi.fn().mockResolvedValue(undefined)): Bridged {
  const signals = createConfigSignals();
  const toasts: ToastController = createToasts();
  bridgeConfigToast(signals, toasts, open);
  return {
    signals, toasts, open,
    config: () => get(toasts.toasts).find((t: Toast): boolean => t.key === 'config'),
  };
}

function setError(b: Bridged, message: string | null): void {
  b.signals.onChange({ config: null, loading: false, error: message });
}

function dismiss(b: Bridged): void {
  b.toasts.dismiss(b.config()!.id);
}

describe('bridgeConfigToast', () => {

  it('shows the message (minus the `config:` prefix the title already says) while the error stands, and leaves on a clean load', () => {
    const b = setup();
    expect(b.config()).toBeUndefined();
    setError(b, BROKEN);
    expect(b.config()).toEqual(expect.objectContaining({ title: 'config error', message: 'failed to load config.toml: bad toml' }));
    setError(b, null);
    expect(b.config()).toBeUndefined();
  });

  it('the action opens the named file', async () => {
    const b = setup();
    setError(b, BROKEN);
    expect(b.config()!.action?.label).toBe('Open config.toml');
    await b.toasts.act(b.config()!.id);
    expect(b.open).toHaveBeenCalledWith('config.toml');
  });

  it('EDGE: an error naming no file shows, but has nothing to open', () => {
    const b = setup();
    setError(b, 'EACCES: denied');
    expect(b.config()).toBeDefined();
    expect(b.config()!.action).toBeNull();
  });

  it('a dismissal holds for that failure; a different failure shows again', () => {
    const b = setup();
    setError(b, BROKEN);
    dismiss(b);
    expect(b.config()).toBeUndefined();
    expect(get(b.signals.errorDismissed)).toBe(true);
    setError(b, 'config: failed to load t.doc.toml: bad toml');
    expect(b.config()).toBeDefined();
  });

  it('a reload failing the same way keeps the dismissal', () => {
    const b = setup();
    setError(b, BROKEN);
    dismiss(b);
    setError(b, BROKEN);
    expect(b.config()).toBeUndefined();
  });

  it('a fix ends the failure: the same breakage after it shows again', () => {
    const b = setup();
    setError(b, BROKEN);
    dismiss(b);
    setError(b, null);
    setError(b, BROKEN);
    expect(b.config()).toBeDefined();
  });

  it('undoing the dismissal (the status bar chip) shows it again', () => {
    const b = setup();
    setError(b, BROKEN);
    dismiss(b);
    b.signals.errorDismissed.set(false);
    expect(b.config()).toBeDefined();
  });

  it('FAILURE: a failed open keeps the config toast up and adds its own', async () => {
    const b = setup(vi.fn().mockRejectedValue(new Error('no editor')));
    setError(b, BROKEN);
    await b.toasts.act(b.config()!.id);
    expect(b.config()).toBeDefined();
    expect(get(b.toasts.toasts)).toContainEqual(expect.objectContaining({ title: 'Could not open config.toml', message: 'no editor' }));
  });

});
