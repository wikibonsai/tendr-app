/**
 * the Tauri window adapter (host/tauri-window.ts): the app's WindowAdapter over
 * getCurrentWindow(), each event unwrapped to the app's shape
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

type FocusListener = (event: { payload: boolean }) => void;
type CloseListener = (event: { preventDefault: () => void }) => Promise<void>;
const tauriWin: {
  focus: FocusListener | null;
  close: CloseListener | null;
  unlistenFocus: () => void;
  unlistenClose: () => void;
  destroy: ReturnType<typeof vi.fn<() => Promise<void>>>;
} = { focus: null, close: null, unlistenFocus: (): void => {}, unlistenClose: (): void => {}, destroy: vi.fn(async () => {}) };
vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({
    onFocusChanged: async (l: FocusListener): Promise<() => void> => { tauriWin.focus = l; return tauriWin.unlistenFocus; },
    onCloseRequested: async (l: CloseListener): Promise<() => void> => { tauriWin.close = l; return tauriWin.unlistenClose; },
    destroy: tauriWin.destroy,
  }),
}));

import { tauriWindow } from '$lib/host/tauri-window';

describe('tauriWindow: the WindowAdapter over the current Tauri window', () => {

  beforeEach(() => {
    tauriWin.focus = null;
    tauriWin.close = null;
    tauriWin.destroy = vi.fn(async () => {});
  });

  it('onFocusChanged hands the handler the focus flag and returns the host unlisten', async () => {
    const seen: boolean[] = [];
    const off: () => void = await tauriWindow.onFocusChanged((focused: boolean): void => { seen.push(focused); });
    tauriWin.focus!({ payload: true });
    tauriWin.focus!({ payload: false });
    expect(seen).toEqual([true, false]);
    expect(off).toBe(tauriWin.unlistenFocus);
  });

  it('onCloseRequested hands the handler a request whose preventDefault reaches the host event', async () => {
    const held: string[] = [];
    const off: () => void = await tauriWindow.onCloseRequested(async (request): Promise<void> => { request.preventDefault(); });
    await tauriWin.close!({ preventDefault: (): void => { held.push('held'); } });
    expect(held).toEqual(['held']);
    expect(off).toBe(tauriWin.unlistenClose);
  });

  it('destroy destroys the host window', async () => {
    await tauriWindow.destroy();
    expect(tauriWin.destroy).toHaveBeenCalledOnce();
  });

});
