/**
 * editor-mode default resolution — the chain behind "which mode does a tab
 * open in": per-tab choice > global broadcast (status-bar toggle) >
 * persisted editorMode setting > legacy livePreview boolean > live
 */

import type { EditorMode } from '$lib/gui/state';

export function resolveEditorMode(
  perTab: EditorMode | undefined,
  globalMode: EditorMode | undefined,
  settingsMode: EditorMode | undefined,
  legacyLivePreview: boolean | undefined,
): EditorMode {
  if (perTab) return perTab;
  if (globalMode) return globalMode;
  if (settingsMode) return settingsMode;
  return legacyLivePreview !== false ? 'live' : 'edit';
}
