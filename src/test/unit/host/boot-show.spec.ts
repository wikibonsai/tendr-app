/**
 * tests for the boot visibility gate (boot-show.ts): the tauri window starts
 * hidden (`"visible": false` in tauri.conf.json) so boot reloads/repaints can't
 * flicker; showAppWindow() reveals it once a route has actually mounted —
 * idempotently, after a paint frame — and a safety-net timer guarantees a
 * wedged boot still surfaces the window. Fake timers throughout: every import
 * arms the module-scope safety net, which must never leak between tests
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const show = vi.fn(() => Promise.resolve());
const setFocus = vi.fn(() => Promise.resolve());
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => ({ show, setFocus }) }));

describe('showAppWindow', () => {

  beforeEach(() => {
    vi.resetModules();
    show.mockClear();
    setFocus.mockClear();
    vi.useFakeTimers();
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { cb(0); return 0; });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('shows + focuses the window after a paint frame', async () => {
    const { showAppWindow } = await import('$lib/host/boot-show');
    showAppWindow();
    expect(show).toHaveBeenCalledTimes(1);
    expect(setFocus).toHaveBeenCalledTimes(1);
  });

  it('is idempotent — every mounting route may call it', async () => {
    const { showAppWindow } = await import('$lib/host/boot-show');
    showAppWindow();
    showAppWindow();
    showAppWindow();
    expect(show).toHaveBeenCalledTimes(1);
  });

  it('the safety net reveals the window even if no route ever mounts', async () => {
    await import('$lib/host/boot-show');
    expect(show).not.toHaveBeenCalled();
    vi.advanceTimersByTime(4000);
    expect(show).toHaveBeenCalledTimes(1);
  });

  it('a route mount BEFORE the net fires wins; the net then no-ops', async () => {
    const { showAppWindow } = await import('$lib/host/boot-show');
    showAppWindow();
    vi.advanceTimersByTime(4000);
    expect(show).toHaveBeenCalledTimes(1);
  });

  it('outside tauri, a rejected show() does not throw and is reported at debug', async () => {
    show.mockImplementationOnce(() => Promise.reject(new Error('no ipc')));
    const { showAppWindow } = await import('$lib/host/boot-show');
    // resetModules gave boot-show a fresh logger: read that instance, not a stale import
    const { setLogLevel, getLogEntries } = await import('$lib/system/logger');
    setLogLevel('debug');
    expect(() => showAppWindow()).not.toThrow();
    await Promise.resolve();   // let the rejection settle through the handler
    await Promise.resolve();
    expect(getLogEntries()).toContainEqual(expect.objectContaining({
      level: 'debug', tag: '[boot]', args: [expect.stringContaining('show() rejected'), expect.any(Error)],
    }));
  });

});
