/**
 * boot visibility gate. The tauri window is created HIDDEN (`"visible": false`
 * in tauri.conf.json) so the boot sequence can't flicker: dev-server reload
 * waves (`.svelte-kit/generated` rewrites), theme application, and the bare
 * pre-paint webview background all happen off-screen. Each boot route calls
 * showAppWindow() from its onMount; the first call wins and reveals the window
 * AFTER a paint frame, so the first thing ever shown is a painted app.
 *
 * Safety net: if boot wedges before any route mounts (boots CAN die mid-mount),
 * a timer reveals the window anyway; a visible error beats an invisible hang
 */
import { getCurrentWindow } from '@tauri-apps/api/window';
import { log } from '$lib/system/logger';

const appWindow = getCurrentWindow();
const blog = log.scope('boot');

const SAFETY_NET_MS = 4000;

let shown: boolean = false;

/**
 * reveal the (hidden-at-creation) tauri window — idempotent, paint-frame deferred.
 * Outside tauri show()/setFocus() reject; the rejection is logged at debug
 */
export function showAppWindow(): void {
  if (shown) return;
  shown = true;
  requestAnimationFrame(() => {
    appWindow.show().catch((e: unknown): void => blog.debug('show() rejected (outside tauri):', e));
    appWindow.setFocus().catch((e: unknown): void => blog.debug('setFocus() rejected (outside tauri):', e));
  });
}

// safety net (module scope: arms as soon as ANY boot path imports this)
setTimeout(showAppWindow, SAFETY_NET_MS);
