/**
 * tauriWindow: the Tauri fulfillment of the app's WindowAdapter port over the current
 * window. The window handle is read per call, so importing this module needs no Tauri
 * runtime; a call outside Tauri rejects
 */
import { getCurrentWindow } from '@tauri-apps/api/window';

import type { CloseRequest, WindowAdapter } from '$lib/system/types';

export const tauriWindow: WindowAdapter = {
  async onFocusChanged(handler: (focused: boolean) => void): Promise<() => void> {
    return getCurrentWindow().onFocusChanged(({ payload }): void => handler(payload));
  },
  async onCloseRequested(handler: (request: CloseRequest) => Promise<void>): Promise<() => void> {
    return getCurrentWindow().onCloseRequested(handler);
  },
  async destroy(): Promise<void> {
    return getCurrentWindow().destroy();
  },
};
