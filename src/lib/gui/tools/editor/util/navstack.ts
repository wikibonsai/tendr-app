/**
 * per-tab navigation stack for the editor.
 *
 * Tracks back/forward history when following wikilinks within a tab
 * (plain click replaces content, Cmd+click opens new tab).
 *
 * Stored in the view state registry so it persists across tab switches
 */

import { getViewState, setViewState } from '$lib/gui/tools/tool-state';

export interface NavStack {
  back: string[];     // paths behind the current position
  forward: string[];  // paths ahead (populated by going back)
}

function getStack(itemId: string): NavStack {
  const state = getViewState(itemId);
  return {
    back: state.navBack || [],
    forward: state.navForward || [],
  };
}

function saveStack(itemId: string, stack: NavStack): void {
  setViewState(itemId, {
    navBack: stack.back,
    navForward: stack.forward,
  });
}

/**
 * push the current path onto the back stack before navigating to a new file.
 * Clears the forward stack (new branch of history)
 */
export function pushNavigation(itemId: string, currentPath: string): void {
  const stack = getStack(itemId);
  stack.back.push(currentPath);
  stack.forward = [];
  saveStack(itemId, stack);
}

/**
 * go back in the navigation stack.
 * Returns the path to navigate to, or null if at the beginning.
 * Pushes the current path onto the forward stack
 */
export function goBack(itemId: string, currentPath: string): string | null {
  const stack = getStack(itemId);
  if (stack.back.length === 0) return null;
  const path = stack.back.pop()!;
  stack.forward.push(currentPath);
  saveStack(itemId, stack);
  return path;
}

/**
 * go forward in the navigation stack.
 * Returns the path to navigate to, or null if at the end.
 * Pushes the current path onto the back stack
 */
export function goForward(itemId: string, currentPath: string): string | null {
  const stack = getStack(itemId);
  if (stack.forward.length === 0) return null;
  const path = stack.forward.pop()!;
  stack.back.push(currentPath);
  saveStack(itemId, stack);
  return path;
}

/** check if back/forward are available */
export function canGoBack(itemId: string): boolean {
  return getStack(itemId).back.length > 0;
}

export function canGoForward(itemId: string): boolean {
  return getStack(itemId).forward.length > 0;
}
