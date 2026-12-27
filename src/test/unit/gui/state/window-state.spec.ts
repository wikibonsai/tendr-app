/**
 * tests for createWindowStatePersistence — the per-vault window size/fullscreen
 * restore + persist-on-resize logic behind routes/+page.svelte.
 *
 * The Tauri window is injected as a plain-number WindowAdapter (the component adapts
 * appWindow/LogicalSize), and the saved-state getters/setters + persist hook are
 * injected too, so restore branching and the resize handler (fullscreen gate +
 * physical→logical rounding) are unit-testable with no Tauri and no DOM
 */
import { describe, it, expect, vi } from 'vitest';
import { createWindowStatePersistence } from '$lib/gui/state/window-state';
import { logged } from '../../fixtures/logged';

/**
 * a fake window: records calls, captures the resize handler so tests can fire it,
 * and hands back a spy unlisten. `fullscreen` is what isFullscreen() reports;
 * `scale` is the scaleFactor. `throwOn` names methods that should reject
 */
function fakeWindow(opts: { fullscreen?: boolean; scale?: number; throwOn?: Set<string> } = {}) {
  const throwOn = opts.throwOn ?? new Set<string>();
  let resizeHandler: ((size: { width: number; height: number }) => void) | null = null;
  const unlisten = vi.fn();
  const win = {
    setFullscreen: vi.fn(async (_on: boolean): Promise<void> => { if (throwOn.has('setFullscreen')) throw new Error('x'); }),
    setSize: vi.fn(async (_w: number, _h: number): Promise<void> => { if (throwOn.has('setSize')) throw new Error('x'); }),
    isFullscreen: vi.fn(async (): Promise<boolean> => opts.fullscreen ?? false),
    scaleFactor: vi.fn(async (): Promise<number> => opts.scale ?? 1),
    onResized: vi.fn(async (h: (size: { width: number; height: number }) => void): Promise<() => void> => {
      if (throwOn.has('onResized')) throw new Error('x');
      resizeHandler = h;
      return unlisten;
    }),
  };
  return { win, unlisten, fireResize: (size: { width: number; height: number }) => resizeHandler?.(size) };
}

function setup(
  opts: {
    win: ReturnType<typeof fakeWindow>['win'];
    savedSize?: { w: number; h: number } | null;
    savedFullscreen?: boolean;
  },
) {
  const deps = {
    window: opts.win,
    getSavedSize: vi.fn((): { w: number; h: number } | null => opts.savedSize ?? null),
    getSavedFullscreen: vi.fn((): boolean => opts.savedFullscreen ?? false),
    setSavedSize: vi.fn(),
    setSavedFullscreen: vi.fn(),
    onPersist: vi.fn(),
  };
  return { persistence: createWindowStatePersistence(deps), deps };
}

describe('createWindowStatePersistence', () => {

  // restore

  it('restores fullscreen (and does NOT resize) when the vault was left fullscreen', async () => {
    const { win } = fakeWindow();
    const { persistence } = setup({ win, savedFullscreen: true, savedSize: { w: 800, h: 600 } });
    await persistence.start();
    expect(win.setFullscreen).toHaveBeenCalledWith(true);
    expect(win.setSize).not.toHaveBeenCalled();
  });

  it('restores the saved windowed size (ensuring windowed first)', async () => {
    const { win } = fakeWindow();
    const { persistence } = setup({ win, savedFullscreen: false, savedSize: { w: 800, h: 600 } });
    await persistence.start();
    expect(win.setFullscreen).toHaveBeenCalledWith(false);
    expect(win.setSize).toHaveBeenCalledWith(800, 600);
  });

  it('falls back to the default size when no size is saved', async () => {
    const { win } = fakeWindow();
    const { persistence } = setup({ win, savedFullscreen: false, savedSize: null });
    await persistence.start();
    expect(win.setSize).toHaveBeenCalledWith(1000, 700);
  });

  it('swallows restore failures (non-Tauri) yet still attaches the resize listener', async () => {
    const { win } = fakeWindow({ throwOn: new Set(['setFullscreen', 'setSize']) });
    const { persistence } = setup({ win, savedFullscreen: false });
    await expect(persistence.start()).resolves.toBeUndefined();
    expect(win.onResized).toHaveBeenCalledTimes(1);
    expect(logged('warn')).toContainEqual(expect.objectContaining({
      tag: '[window]', args: [expect.stringContaining('restore failed'), expect.any(Error)],
    }));
  });

  // persist on resize

  it('on resize while windowed: divides by scaleFactor, rounds, saves + persists', async () => {
    const { win, fireResize } = fakeWindow({ fullscreen: false, scale: 2 });
    const { persistence, deps } = setup({ win });
    await persistence.start();
    fireResize({ width: 1601, height: 1201 });          // /2 → 800.5, 600.5 → round → 801, 601
    await Promise.resolve(); await Promise.resolve();
    expect(deps.setSavedFullscreen).toHaveBeenCalledWith(false);
    expect(deps.setSavedSize).toHaveBeenCalledWith(801, 601);
    expect(deps.onPersist).toHaveBeenCalledTimes(1);
  });

  it('on resize while fullscreen: records fullscreen but does NOT clobber the saved size', async () => {
    const { win, fireResize } = fakeWindow({ fullscreen: true, scale: 2 });
    const { persistence, deps } = setup({ win });
    await persistence.start();
    fireResize({ width: 1600, height: 1200 });
    await Promise.resolve(); await Promise.resolve();
    expect(deps.setSavedFullscreen).toHaveBeenCalledWith(true);
    expect(deps.setSavedSize).not.toHaveBeenCalled();
    expect(deps.onPersist).toHaveBeenCalledTimes(1);
  });

  // teardown

  it('stop() detaches the resize listener', async () => {
    const { win, unlisten } = fakeWindow();
    const { persistence } = setup({ win });
    await persistence.start();
    persistence.stop();
    expect(unlisten).toHaveBeenCalledTimes(1);
  });

  it('stop() is safe when the listener never attached (non-Tauri)', async () => {
    const { win } = fakeWindow({ throwOn: new Set(['onResized']) });
    const { persistence } = setup({ win });
    await persistence.start();
    expect(() => persistence.stop()).not.toThrow();
    expect(logged('warn')).toContainEqual(expect.objectContaining({
      tag: '[window]', args: [expect.stringContaining('resize listener not attached'), expect.any(Error)],
    }));
  });

});
