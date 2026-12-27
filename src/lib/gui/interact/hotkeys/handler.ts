/**
 * global keyboard event handler.
 *
 * Matches key events against registered hotkeys and fires the
 * corresponding action. Attach to window keydown at app startup
 */

import { get } from 'svelte/store';
import { hotkeys, matchesEvent, isRecording } from './store';
import type { Hotkey, HotkeyAction } from './types';
import { log } from '$lib/system/logger';

const hlog = log.scope('hotkeys');

/**
 * handle a keydown event by checking all registered bindings.
 * Returns true if a binding matched and was handled
 */
export function handleGlobalKeydown(event: KeyboardEvent): boolean {
  // suppress all actions while recording a new hotkey
  if (get(isRecording)) return false;

  const bindings: Hotkey[] = get(hotkeys);

  for (const binding of bindings) {
    if (!binding.enabled) continue;
    // only handle global bindings at the window level
    if (binding.category !== 'global') continue;

    if (matchesEvent(event, binding.key)) {
      const action = hotkeys.getAction(binding.id);
      if (action) {
        event.preventDefault();
        event.stopPropagation();
        runAction(binding.id, action);
        return true;
      }
    }
  }

  return false;
}

/**
 * invoke an action; when it returns a promise (an async handler), attach a reporting
 * catch so a rejection surfaces instead of floating
 */
function runAction(id: string, action: HotkeyAction): void {
  const result: void | Promise<void> = action();
  if (result) result.catch((err: unknown): void => hlog.error(`action '${id}' failed:`, err));
}

/**
 * handle a keydown event for editor-scoped bindings.
 * Called from within editor components (CodeMirrorEditor).
 * Returns true if a binding matched and was handled
 */
export function handleEditorKeydown(event: KeyboardEvent): boolean {
  if (get(isRecording)) return false;

  const bindings: Hotkey[] = get(hotkeys);

  for (const binding of bindings) {
    if (!binding.enabled) continue;
    if (binding.category !== 'editor') continue;

    if (matchesEvent(event, binding.key)) {
      const action = hotkeys.getAction(binding.id);
      if (action) {
        event.preventDefault();
        event.stopPropagation();
        runAction(binding.id, action);
        return true;
      }
    }
  }

  return false;
}
