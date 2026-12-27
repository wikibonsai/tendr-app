/**
 * GUI state barrel: exports the state factories and types.
 *
 * Per-app state is built by initApp (init.ts) and passed via Svelte context.
 */

import type { Writable } from 'svelte/store';
import { writable } from 'svelte/store';

// factory re-exports

export { createCaudexSignals } from './caudex';
export { createDocumentsStore } from './documents';
export { createSettingsStore } from './settings';
export { createStateFiles } from './state-files';
export type { StateFiles, StateFileSave, StateWrite } from './state-files';
export { configErrorFile, configErrorParts, createConfigSignals, createConfigStore } from './config';
export { createVaultsStore, createVaultSwitch } from './vaults';
export type { VaultSwitch, VaultSwitchDeps, VaultSwitchEnd } from './vaults';
export { createFocusItem } from './focus-item';
export type { FocusItem, FocusItemDeps } from './focus-item';
export { createSidebars } from './sidebars';
export { createBusy } from './busy';
export type { Busy } from './busy';
export type { SidebarCollapsed, Sidebars } from './sidebars';
export * from './view';
export * from './settings-open';

// shared state types

/** an editor tab's mode */
export type EditorMode = 'edit' | 'live' | 'preview';
/**
 * the GLOBAL editor mode broadcast (status-bar toggle): setting it flips every
 * open editor tab (per-tab overrides clear); `seq` re-broadcasts same-mode sets.
 * initApp's store holds null until first use: editors then fall back to settings/legacy defaults
 */
export interface GlobalEditorMode {
  mode: EditorMode;
  seq: number;
}
// jump-to-line is TARGETED per editor item (see ./editor-jump)
export { hasHeader, makeIsInvalidHeader, makeResolveMkdnHeader } from './editor-jump';
export type { PendingJump } from './editor-jump';
/**
 * navigation-initiated request to give the editor keyboard focus (so the green
 * cursor renders). `n` bumps on every request so repeat focuses to the same tab
 * still fire. All kinds focus the editor; the focus-runner border animation also
 * plays on 'open' (a new tab) and 'refocus' (de-dup focus of an open tab), but
 * NOT 'replace' (follow-into-current-tab — the high-frequency case, kept calm).
 * Navigation holds it (navigate.editorFocusReq); the CodeMirror editor whose itemId
 * matches takes it through navigate.takeEditorFocus, which hands the runner out once.
 * `focus`: whether the editor should take *keyboard* focus (`view.focus()`).
 * Default true. Tree/list views that open a note pass false so revealing the
 * note in the editor pane doesn't yank the caret away from the pane the user is
 * actually navigating — the runner still plays as the "here's your file" cue
 */
export interface EditorFocusReq {
  itemId: string;
  n: number;
  kind: 'open' | 'refocus' | 'replace';
  focus: boolean;
}

/** file conflict tracking — set by FileOps when a dirty file is modified externally */
export interface FileConflict {
  path: string;
  itemId: string;
}

export interface SearchHighlightSpan {
  line: number;
  col: number;
  length: number;
}

/**
 * the cursor and file an editor reports for its tab, shown in the status bar while that
 * tab is the focused one: `itemId` names the tab, '' while no editor reports
 */
export interface EditorStatus {
  itemId: string;
  cursorLine: number;
  cursorCol: number;
  filename: string;
  filepath: string;
  isDirty: boolean;
}

/** the status while no editor reports: no tab, the cursor at the top of no file */
export function clearedEditorStatus(): EditorStatus {
  return {
    itemId: '',
    cursorLine: 1,
    cursorCol: 1,
    filename: '',
    filepath: '',
    isDirty: false,
  };
}

export interface DragDropIndicator {
  visible: boolean;
  draggedData: { itemId: string, nodeId: string }[];
  closestNodeId: string;
  position: number;
  /** 'fill' = drop into an empty view (move the tab in) rather than split */
  dropDirection: 'top' | 'bottom' | 'left' | 'right' | 'fill' | null;
}

/** a drag's shared payload and drop indicator, nothing dragged */
export function createDragDropIndicator(): Writable<DragDropIndicator> {
  return writable({
    visible: false,
    draggedData: [],
    closestNodeId: '',
    position: 0,
    dropDirection: null,
  });
}

