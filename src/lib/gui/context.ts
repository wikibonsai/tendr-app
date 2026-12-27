/**
 * typed Svelte context accessors.
 *
 * Components use these instead of raw getContext() with string keys.
 * Each accessor returns a strictly-typed store/service instance, and throws, naming the
 * entry and what registers it, when nothing registered it
 */

import { getContext } from 'svelte';
import type { Readable, Writable } from 'svelte/store';

import type * as synthesis from '@wikibonsai/synth-core';

import type { createCaudexSignals } from '$lib/gui/state/caudex';
import type { createDocumentsStore } from '$lib/gui/state/documents';
import type { createMultiplexStore } from '$lib/gui/multiplex/store';
import type { createSettingsStore } from '$lib/gui/state/settings';
import type { StateFiles } from '$lib/gui/state/state-files';
import type { createConfigStore } from '$lib/gui/state/config';
import type { ConfigDraftView } from '$lib/gui/components/widget/settings/config/draft.svelte';
import type { createVaultsStore, VaultSwitch } from '$lib/gui/state/vaults';
import type { FocusItem } from '$lib/gui/state/focus-item';
import type { Sidebars } from '$lib/gui/state/sidebars';
import type { LogReveal } from '$lib/gui/state/log-reveal';
import type { Busy } from '$lib/gui/state/busy';
import type { DragDropIndicator, EditorStatus, FileConflict, GlobalEditorMode, SearchHighlightSpan, SettingsOpenReq, ViewActionStore } from '$lib/gui/state';
import type { createNavigate } from '$lib/gui/interact/nav/nav-file';
import type { HoverService } from '$lib/gui/interact/hover';
import type { ConfirmController } from '$lib/gui/interact/confirm';
import type { ToastController } from '$lib/gui/interact/toast';
import type { AppFileOps } from '$lib/gui/synth-adapters';
import type { ToolAdapter } from '$lib/gui/tools/tool-adapter';
import type { PlatformAdapter } from '$lib/system/types';

// store types

export type CaudexSignals = ReturnType<typeof createCaudexSignals>;
export type DocumentsStore = ReturnType<typeof createDocumentsStore>;
export type MultiplexStore = ReturnType<typeof createMultiplexStore>;
export type SettingsStore = ReturnType<typeof createSettingsStore>;
export type ConfigStore = ReturnType<typeof createConfigStore>;
export type VaultsStore = ReturnType<typeof createVaultsStore>;
export type Navigate = ReturnType<typeof createNavigate>;

// context keys

export const CTX = {
  PLATFORM: 'platform',
  CAUDEX_SIGNALS: 'caudex',
  DOCUMENTS: 'documents',
  MULTIPLEX: 'multiplex',
  SETTINGS: 'settings',
  STATE_FILES: 'stateFiles',
  VAULT_CONFIG: 'vaultConfig',
  VAULTS: 'vaults',
  VAULT_SWITCH: 'vaultSwitch',
  FILE_OPS: 'fileOps',
  SYNTH: 'synth',
  TOOL_ADAPTER: 'toolAdapter',
  NAVIGATE: 'navigate',
  HOVER: 'hover',
  CONFIG_DRAFT: 'configDraft',
  CONFIRM: 'confirm',
  TOASTS: 'toasts',
  FOCUS_ITEM: 'focusItem',
  SIDEBARS: 'sidebars',
  INDEX_LOG_REVEAL: 'indexLogReveal',
  KNOWTREE_LOG_REVEAL: 'knowtreeLogReveal',
  FS_CHANGED: 'fsChanged',
  FILE_CONFLICTS: 'fileConflicts',
  SYNC_ERROR: 'syncError',
  FILE_OP_BUSY: 'fileOpBusy',
  THEME: 'theme',
  IS_DARK: 'isDark',
  ACTIVE_NODE_ID: 'activeNodeId',
  ACTIVE_NODE_ID_WITH_EDITOR: 'activeNodeIdWithEditor',
  SEARCH_FOCUS_REQ: 'searchFocusReq',
  EDITOR_SEARCH_HIGHLIGHTS: 'editorSearchHighlights',
  EDITOR_STATUS: 'editorStatus',
  GLOBAL_EDITOR_MODE: 'globalEditorMode',
  DRAG_DROP_INDICATOR: 'dragDropIndicator',
  OPEN_VIEW_MENU: 'openViewMenu',
  CUSTOM_VIEW_ACTIONS: 'customViewActions',
  CONSOLE_OPEN: 'consoleOpen',
  SETTINGS_OPEN_REQ: 'settingsOpenReq',
} as const;

// typed accessors

/** the entry registered under key; a missing one throws, naming the key and its registrar */
function registered<T>(key: (typeof CTX)[keyof typeof CTX], registrar: string = 'initApp'): T {
  const entry: T | undefined = getContext<T | undefined>(key);
  if (entry === undefined) throw new Error(`context "${key}" is missing: ${registrar} registers it`);
  return entry;
}

export const getPlatform = (): PlatformAdapter => registered<PlatformAdapter>(CTX.PLATFORM);
export const getCaudexSignals = (): CaudexSignals => registered<CaudexSignals>(CTX.CAUDEX_SIGNALS);
export const getDocuments = (): DocumentsStore => registered<DocumentsStore>(CTX.DOCUMENTS);
export const getMultiplex = (): MultiplexStore => registered<MultiplexStore>(CTX.MULTIPLEX);
export const getSettings = (): SettingsStore => registered<SettingsStore>(CTX.SETTINGS);
export const getStateFiles = (): StateFiles => registered<StateFiles>(CTX.STATE_FILES);
export const getVaultConfig = (): ConfigStore => registered<ConfigStore>(CTX.VAULT_CONFIG);
export const getConfigDraft = (): ConfigDraftView => registered<ConfigDraftView>(CTX.CONFIG_DRAFT, 'SettingsModal');
export const getVaults = (): VaultsStore => registered<VaultsStore>(CTX.VAULTS);
export const getVaultSwitch = (): VaultSwitch => registered<VaultSwitch>(CTX.VAULT_SWITCH);
export const getFileOps = (): AppFileOps => registered<AppFileOps>(CTX.FILE_OPS);
export const getSynth = (): synthesis.Synth => registered<synthesis.Synth>(CTX.SYNTH);
export const getToolAdapter = (): ToolAdapter => registered<ToolAdapter>(CTX.TOOL_ADAPTER);
export const getNavigate = (): Navigate => registered<Navigate>(CTX.NAVIGATE);
export const getHover = (): HoverService => registered<HoverService>(CTX.HOVER);
export const getConfirm = (): ConfirmController => registered<ConfirmController>(CTX.CONFIRM);
export const getToasts = (): ToastController => registered<ToastController>(CTX.TOASTS);
export const getFocusItem = (): FocusItem => registered<FocusItem>(CTX.FOCUS_ITEM);
export const getSidebars = (): Sidebars => registered<Sidebars>(CTX.SIDEBARS);
export const getIndexLogReveal = (): LogReveal => registered<LogReveal>(CTX.INDEX_LOG_REVEAL);
export const getKnowtreeLogReveal = (): LogReveal => registered<LogReveal>(CTX.KNOWTREE_LOG_REVEAL);
export const getFsChanged = (): Writable<number> => registered<Writable<number>>(CTX.FS_CHANGED);
export const getFileConflicts = (): Writable<FileConflict[]> => registered<Writable<FileConflict[]>>(CTX.FILE_CONFLICTS);
export const getSyncError = (): Writable<string | null> => registered<Writable<string | null>>(CTX.SYNC_ERROR);
export const getFileOpBusy = (): Busy => registered<Busy>(CTX.FILE_OP_BUSY);
export const getTheme = (): Writable<string> => registered<Writable<string>>(CTX.THEME);
export const getIsDark = (): Readable<boolean> => registered<Readable<boolean>>(CTX.IS_DARK);
export const getActiveNodeId = (): Writable<string> => registered<Writable<string>>(CTX.ACTIVE_NODE_ID);
export const getActiveNodeIdWithEditor = (): Writable<string> => registered<Writable<string>>(CTX.ACTIVE_NODE_ID_WITH_EDITOR);
export const getSearchFocusReq = (): Writable<number> => registered<Writable<number>>(CTX.SEARCH_FOCUS_REQ);
export const getEditorSearchHighlights = (): Writable<SearchHighlightSpan[]> => registered<Writable<SearchHighlightSpan[]>>(CTX.EDITOR_SEARCH_HIGHLIGHTS);
export const getEditorStatus = (): Writable<EditorStatus> => registered<Writable<EditorStatus>>(CTX.EDITOR_STATUS);
export const getGlobalEditorMode = (): Writable<GlobalEditorMode | null> => registered<Writable<GlobalEditorMode | null>>(CTX.GLOBAL_EDITOR_MODE);
export const getDragDropIndicator = (): Writable<DragDropIndicator> => registered<Writable<DragDropIndicator>>(CTX.DRAG_DROP_INDICATOR);
export const getOpenViewMenu = (): Writable<string | null> => registered<Writable<string | null>>(CTX.OPEN_VIEW_MENU);
export const getCustomViewActions = (): ViewActionStore => registered<ViewActionStore>(CTX.CUSTOM_VIEW_ACTIONS);
export const getConsoleOpen = (): Writable<boolean> => registered<Writable<boolean>>(CTX.CONSOLE_OPEN);
export const getSettingsOpenReq = (): SettingsOpenReq => registered<SettingsOpenReq>(CTX.SETTINGS_OPEN_REQ);
