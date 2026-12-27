import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { MockInstance } from 'vitest';

import { closeSave, onBeforeClose, runClosers, mountCloseGuard } from '$lib/gui/close-save';
import { createMockPlatform } from '../host/mock';
import type { MockWindow } from '../host/mock';
import { logged } from '../fixtures/logged';

describe('closeSave — the guaranteed quit-save sequence', () => {

  it('flushes dirty buffers BEFORE persisting the app snapshot', async () => {
    const order: string[] = [];
    await closeSave({
      flushBuffers: async (): Promise<void> => { order.push('flush'); },
      saveSnapshot: async (): Promise<void> => { order.push('save'); },
    });
    // buffers first: an unflushed editor edit must reach disk before the snapshot
    expect(order).toEqual(['flush', 'save']);
  });

  it('completes both writes on the fast path', async () => {
    const flushBuffers = vi.fn().mockResolvedValue(undefined);
    const saveSnapshot = vi.fn().mockResolvedValue(undefined);
    await closeSave({ flushBuffers, saveSnapshot });
    expect(flushBuffers).toHaveBeenCalledOnce();
    expect(saveSnapshot).toHaveBeenCalledOnce();
  });

  it('resolves via the time-box when a write hangs (never pins the window open)', async () => {
    vi.useFakeTimers();
    try {
      let settled = false;
      const p = closeSave({
        flushBuffers: () => new Promise<void>(() => {}),   // never resolves (hung write)
        saveSnapshot: async (): Promise<void> => {},
        timeoutMs: 1500,
      }).then(() => { settled = true; });
      await vi.advanceTimersByTimeAsync(1500);
      await p;
      expect(settled).toBe(true);
    } finally { vi.useRealTimers(); }
  });

  it('does not run the snapshot if the flush hangs past the time-box', async () => {
    vi.useFakeTimers();
    try {
      const saveSnapshot = vi.fn().mockResolvedValue(undefined);
      const p = closeSave({
        flushBuffers: () => new Promise<void>(() => {}),   // hangs
        saveSnapshot,
        timeoutMs: 1000,
      });
      await vi.advanceTimersByTimeAsync(1000);
      await p;
      expect(saveSnapshot).not.toHaveBeenCalled();          // never reached — flush blocked it
    } finally { vi.useRealTimers(); }
  });

});

describe('close-saver registry — onBeforeClose / runClosers', () => {

  it('runs every registered saver', async () => {
    const a = vi.fn().mockResolvedValue(undefined);
    const b = vi.fn().mockResolvedValue(undefined);
    const offA = onBeforeClose(a);
    const offB = onBeforeClose(b);
    try {
      await runClosers();
      expect(a).toHaveBeenCalledOnce();
      expect(b).toHaveBeenCalledOnce();
    } finally { offA(); offB(); }
  });

  it('unregister removes a saver (route unmount → no stale save)', async () => {
    const a = vi.fn().mockResolvedValue(undefined);
    const off = onBeforeClose(a);
    off();
    await runClosers();
    expect(a).not.toHaveBeenCalled();
  });

  it('runClosers with none registered is a no-op', async () => {
    await expect(runClosers()).resolves.toBeUndefined();
  });

});

describe('mountCloseGuard — the window close hook (+layout onMount)', () => {

  // the platform's mock window: the guard mounts on it, and the spec fires its close
  // request the way the host does
  let appWindow: MockWindow;
  let destroy: MockInstance<() => Promise<void>>;

  beforeEach(() => {
    appWindow = createMockPlatform().window;
    destroy = vi.spyOn(appWindow, 'destroy');
  });

  async function settle(): Promise<void> {
    await new Promise<void>((r) => setTimeout(r, 0));   // let the wiring IIFE finish
  }

  it('on close: holds the window (preventDefault), flushes buffers, then destroys', async () => {
    const flush = vi.fn().mockResolvedValue(undefined);
    mountCloseGuard(appWindow, flush);
    await settle();
    expect(appWindow.subscriptions()).toBe(1);
    const preventDefault = vi.fn();
    await appWindow.fireCloseRequested({ preventDefault });
    expect(preventDefault).toHaveBeenCalledOnce();
    expect(flush).toHaveBeenCalledOnce();
    expect(destroy).toHaveBeenCalledOnce();   // destroy, never close (re-entrancy stall)
  });

  it('destroys EVEN IF the flush rejects (a hung save cannot pin the window open)', async () => {
    const flush = vi.fn().mockRejectedValue(new Error('disk full'));
    mountCloseGuard(appWindow, flush);
    await settle();
    await expect(appWindow.fireCloseRequested({ preventDefault: vi.fn() })).rejects.toThrow('disk full');
    expect(destroy).toHaveBeenCalledOnce();
  });

  it('re-entrancy guard: a second closeRequested is a no-op (no double flush/destroy)', async () => {
    const flush = vi.fn().mockResolvedValue(undefined);
    mountCloseGuard(appWindow, flush);
    await settle();
    await appWindow.fireCloseRequested({ preventDefault: vi.fn() });
    await appWindow.fireCloseRequested({ preventDefault: vi.fn() });
    expect(flush).toHaveBeenCalledOnce();
    expect(destroy).toHaveBeenCalledOnce();
  });

  it('cleanup unsubscribes the listener', async () => {
    const cleanup = mountCloseGuard(appWindow, vi.fn().mockResolvedValue(undefined));
    await settle();
    cleanup();
    expect(appWindow.subscriptions()).toBe(0);
  });

  it('a rejected close subscription: mounting + cleanup are harmless, and the inactive guard is reported', async () => {
    vi.spyOn(appWindow, 'onCloseRequested').mockRejectedValue(new Error('not in tauri'));
    const cleanup = mountCloseGuard(appWindow, vi.fn());
    await settle();
    expect((): void => cleanup()).not.toThrow();
    expect(logged('warn')).toContainEqual(expect.objectContaining({
      tag: '[close]', args: [expect.stringContaining('close guard inactive'), expect.any(Error)],
    }));
  });

});
