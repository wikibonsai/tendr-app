/**
 * init.ts — the app INITIALIZER. Called once by +layout during component init: creates
 * every service instance with the injected platform (stores, the one Synth core via
 * build.ts, the consumer fileOps, confirm/navigate/hover), cross-wires them, and
 * registers them all on Svelte context. Layout keeps only the LIFECYCLE pieces that
 * must live in a component (the reactive $effect bridges and window-scoped mounts);
 * everything constructible lives here. Instances are created per call — no singletons,
 * no module-level state — so a second window or a test harness gets its own world
 */

import { setContext } from 'svelte';
import { derived, get, writable } from 'svelte/store';
import type { Readable, Writable } from 'svelte/store';
import { resolve } from '$app/paths';

import * as synthesis from '@wikibonsai/synth-core';
import palette from '@wikibonsai/hue-styles/palette.json';

import { createOverwrite } from '$lib/gui/interact/name-conflict';
import type { NameConflict } from '$lib/gui/interact/name-conflict';
import { createFollowReplaced, createMarkDeleted } from '$lib/gui/state/auto-close';
import { delDestOf } from '$lib/gui/interact/del-dest';

import { ROUTE_ROOT } from '$lib/const';
import type { IpcCountsReader, PlatformAdapter } from '$lib/system/types';
import { log } from '$lib/system/logger';
import { workerParseBackend } from '$lib/system/worker/parse-backend';
import {
  createCaudexSignals,
  createDocumentsStore,
  createSettingsStore,
  createStateFiles,
  createConfigSignals,
  createConfigStore,
  createVaultsStore,
  createVaultSwitch,
  createFocusItem,
  createSidebars,
  createBusy,
  createDragDropIndicator,
  createViewActionStore,
  createSettingsOpenReq,
  clearedEditorStatus,
} from '$lib/gui/state';
import type { Busy, DragDropIndicator, EditorStatus, FileConflict, FocusItem, GlobalEditorMode, SearchHighlightSpan, SettingsOpenReq, Sidebars, StateFiles, VaultSwitch, ViewActionStore } from '$lib/gui/state';
import { autoSaveOn } from '$lib/gui/state/documents';
import { canOpenVault, vaultConfigDir } from '$lib/gui/state/vaults';
import { createLogReveal } from '$lib/gui/state/log-reveal';
import type { LogReveal } from '$lib/gui/state/log-reveal';
import { createMultiplexStore } from '$lib/gui/multiplex/store';
import { createCore, buildComposeOpts } from '$lib/gui/build';
import type { CoreInstances, CoreWiring } from '$lib/gui/build';
import { closeGuardDocs, confirmCloseTabs } from '$lib/gui/close-tab';
import { createAddDoc } from '$lib/gui/synth-adapters';
import type { AppFileOps } from '$lib/gui/synth-adapters';
import { createNavigate } from '$lib/gui/interact/nav/nav-file';
import { createConfirm } from '$lib/gui/interact/confirm';
import type { ConfirmController } from '$lib/gui/interact/confirm';
import { createToasts } from '$lib/gui/interact/toast';
import type { ToastController } from '$lib/gui/interact/toast';
import { bridgeConfigToast } from '$lib/gui/interact/config-toast';
import { bridgeIndexToast } from '$lib/gui/interact/index-toast';
import { bridgeKnowtreeToast } from '$lib/gui/interact/knowtree-toast';
import { revealIndexLog } from '$lib/gui/tools/tree/file/reveal-log';
import { revealKnowtreeLog } from '$lib/gui/tools/tree/know/reveal-log';
import { createHoverService } from '$lib/gui/interact/hover';
import type { HoverService } from '$lib/gui/interact/hover';
import type { Tool } from '$lib/gui/tools/tool-contract';
import { CTX } from '$lib/gui/context';
import type {
  CaudexSignals,
  ConfigStore,
  DocumentsStore,
  MultiplexStore,
  Navigate,
  SettingsStore,
  VaultsStore,
} from '$lib/gui/context';

/** everything initApp built — layout destructures what its $effect bridges need */
export interface AppServices {
  caudex: CaudexSignals;
  documents: DocumentsStore;
  multiplex: MultiplexStore;
  settings: SettingsStore;
  stateFiles: StateFiles;
  vaultConfig: ConfigStore;
  vaults: VaultsStore;
  vaultSwitch: VaultSwitch;
  core: CoreInstances;
  appFileOps: AppFileOps;
  confirm: ConfirmController;
  toasts: ToastController;
  navigate: Navigate;
  hover: HoverService;
  focusItem: FocusItem;
  sidebars: Sidebars;
  indexLogReveal: LogReveal;
  knowtreeLogReveal: LogReveal;
  fsChanged: Writable<number>;
  fileConflicts: Writable<FileConflict[]>;
  syncError: Writable<string | null>;
  fileOpBusy: Busy;
  theme: Writable<string>;
  isDark: Readable<boolean>;
  activeNodeId: Writable<string>;
  activeNodeIdWithEditor: Writable<string>;
  searchFocusReq: Writable<number>;
  editorSearchHighlights: Writable<SearchHighlightSpan[]>;
  editorStatus: Writable<EditorStatus>;
  globalEditorMode: Writable<GlobalEditorMode | null>;
  dragDropIndicator: Writable<DragDropIndicator>;
  openViewMenu: Writable<string | null>;
  customViewActions: ViewActionStore;
  consoleOpen: Writable<boolean>;
  settingsOpenReq: SettingsOpenReq;
}

/**
 * create + cross-wire + context-register every app service. MUST run during
 * component init (setContext) — +layout calls it at the top of its script. `readIpc` is
 * the host's IPC counter, read by the rename and move perf spans (build.ts)
 */
export function initApp(platform: PlatformAdapter, readIpc: IpcCountsReader): AppServices {
  // wire the concrete console logger into core's Logger port BEFORE any store is
  // built (core logs through the injected port; unwired it no-ops). TRANSIENT
  // module-level injection — see core/util/logger.ts + _roadmap/_todo.md ## logging.
  synthesis.setLogger(log);

  // failed mutations tell the user (createToasts + the ToastStack host in layout).
  // Built first: the documents store reports failed saves through it.
  const toasts: ToastController = createToasts();
  // the app's own .tendr json (settings, layout) goes through ONE keeper of what the app
  // last read or wrote per file, so a save reports an outside edit as a conflict instead of overwriting it
  const stateFiles: StateFiles = createStateFiles({
    exists: (path: string): Promise<boolean> => platform.fs.exists(path),
    readTextFile: (path: string): Promise<string> => platform.fs.readTextFile(path),
  });
  const settings: SettingsStore = createSettingsStore(platform, toasts.standing('settings-save', 'Could not save settings'), toasts.fail, toasts.notify, stateFiles);
  // the documents store reads the Auto save setting from the settings store at each write it would make
  const documents: DocumentsStore = createDocumentsStore(platform, toasts.fail, (): boolean => autoSaveOn(get(settings) as Settings));
  // closing tabs releases their docs: the layout says which tabs remain, the documents store drops the
  // rest. a tab whose file is gone and whose text is saved closes for no reopen, so its entry leaves with it
  const multiplex: MultiplexStore = createMultiplexStore(
    (keep: Set<string>): string[] => documents.pruneExcept(keep),
    null,
    (itemId: string): boolean => {
      const doc: MkdnDoc | undefined = get(documents)[itemId];
      return (doc?.isDeleted !== true) || (doc.isDirty === true);
    },
  );
  // the focused pane's id: a pane click, a split, pane keys and navigation set it; the trees own the keyboard when it is their pane
  const activeNodeId: Writable<string> = writable('');
  // the last focused pane that held an editor: set beside activeNodeId for editor panes, the focus item follows it
  const activeNodeIdWithEditor: Writable<string> = writable('');
  // the item the active editor pane shows: the layout and the focused pane decide it
  const focusItem: FocusItem = createFocusItem({ layout: multiplex, findNode: multiplex.findNode, activeNodeIdWithEditor });
  // both sidebars' widths and visibility: the page binds its panes to them, a tree log reveal shows a collapsed side
  const sidebars: Sidebars = createSidebars();
  // a request to open the file tree's index log: the refused index toast and the knowtree ask, the file tree's status takes it
  const indexLogReveal: LogReveal = createLogReveal();
  // a request to open the knowtree log: the failed build toast asks, the knowtree's status or error body takes it
  const knowtreeLogReveal: LogReveal = createLogReveal();
  // bumps when the vault's files change on disk: the core's file ops and the focus sync bump it, the file tree and wizard refresh on it
  const fsChanged: Writable<number> = writable(0);
  // dirty files modified outside the app: the core's file ops raise them, the editor shows the conflict banner
  const fileConflicts: Writable<FileConflict[]> = writable([]);
  // the window focus disk reconcile failed (the index may be stale vs disk): the status bar shows it, the next clean pass clears it
  const syncError: Writable<string | null> = writable(null);
  // a vault file op that outlasts 300 ms (a rename rewriting many backlinks): the status bar shows its label and a sprout loader until it ends
  const fileOpBusy: Busy = createBusy();
  // the live theme id: +page sets it once the startup theme resolves, the Theme control on a user pick; theme keyed views re-render on it
  const theme: Writable<string> = writable('light');
  // whether the live theme is a dark one, per its palette.json entry: read by the views that nudge colors to the theme
  const isDark: Readable<boolean> = derived(theme, (id: string): boolean => !!(palette.themes as Record<string, { dark: boolean }>)[id]?.dark);
  // a request to focus the Search view's input: the searchAll hotkey bumps it, the Search view focuses when it moves
  const searchFocusReq: Writable<number> = writable(0);
  // the match spans Search and Tags mark in the editor showing the clicked file; the editor clears them on the next edit
  const editorSearchHighlights: Writable<SearchHighlightSpan[]> = writable([]);
  // the cursor and file an editor reports for its tab: the CodeMirror editor sets it, the status bar shows it for the focused tab
  const editorStatus: Writable<EditorStatus> = writable(clearedEditorStatus());
  // the app default editor mode: a broadcast clears every tab's own choice; null until the first broadcast
  const globalEditorMode: Writable<GlobalEditorMode | null> = writable(null);
  // a drag's payload and drop indicator: the pointer-drag machine seeds it, the panes and activity bar place the indicator and read the payload on drop
  const dragDropIndicator: Writable<DragDropIndicator> = createDragDropIndicator();
  // the pane whose view menu is open: its toolbar opens and closes it, the editor closes it after an action
  const openViewMenu: Writable<string | null> = writable(null);
  // the actions each hosted item lists in its pane's view menu: the editor adds its own on mount, the view menu reads the active item's
  const customViewActions: ViewActionStore = createViewActionStore();
  // whether the console dock is open: the status bar icon and the console shortcut toggle it, +page renders it
  const consoleOpen: Writable<boolean> = writable(false);
  // a request to open settings to a page: the confirmation dialog asks, the settings modal takes it
  const settingsOpenReq: SettingsOpenReq = createSettingsOpenReq();
  const vaults: VaultsStore = createVaultsStore(platform.vaults);
  const caudex: CaudexSignals = createCaudexSignals();
  const configSignals = createConfigSignals();

  // THE one synth instance: ONE environment + the opts assembled from the stores above.
  // compose does no I/O, so it runs here, before settings name a vault. The core stores
  // wrap the cores it made.
  const wiring: CoreWiring = {
    documents, multiplex, settings, fsChanged, fileConflicts,
    onConfig: configSignals.onChange,
    onIndex: caudex.onChange,
  };
  const core: CoreInstances = createCore(
    { io: platform, parse: workerParseBackend },
    buildComposeOpts(wiring),
    readIpc,
  );
  const vaultConfig: ConfigStore = createConfigStore(configSignals);
  const resolveName = (name: string): string | null => core.synth.caudex.describeRef(name).uri;

  // the consumer-facing fileOps: the coordinator + the createDoc-shaped add adapter
  // (D1 daily divert + exists re-thrown as DuplicateFilenameError — see gui/add-doc.ts)
  const appFileOps: AppFileOps = {
    ...core.synth.file,
    createDoc: createAddDoc({
      cmd: core.synth.cmd,
      // the config→index doctype JOIN lives on the synth facade (bare name → uri → chain)
      resolveDocType: core.synth.resolveDocType,
      daily: {
        docTypeOpts: core.synth.config.docTypeOpts,
        dailyDoctype: (): string | undefined => ((get(settings) as any).dailyNote?.doctype),
        resolveUri: resolveName,
      },
    }),
  };

  // route documents.saveFile disk writes through the FileOps coordinator: it marks the
  // write (so the watcher skips our own save), auto-stamps `: mtime ::` into the single
  // write, and returns the written content so saveFile can sync the buffer to disk.
  documents.setFileWrite(core.synth.file.update);
  documents.setFileRead((uri: string): Promise<{ content: string }> => core.synth.cmd.read(uri, { as: 'uri' }));
  // the app's own .tendr json lands through synth's raw write: atomic, so a failed write
  // leaves the last good file
  documents.setStateWrite(core.synth.file.write);
  stateFiles.setWrite(core.synth.file.write);

  // one shared confirmation modal (createConfirm + the ConfirmDialog host in layout).
  // each type has a show/hide toggle in settings.confirmPrompts (default = show); "don't
  // show again" flips it off. persisted immediately (best-effort) so it survives a crash,
  // not just a clean close. the name-in-use dialog has its own setting (nameConflictDefault,
  // read by askNameConflict), so neither the master switch nor a toggle silences it, nor the
  // Pick another name prompt (askName) it leads into.
  function persistSettings(): void {
    void settings.persist();
  }
  const confirm: ConfirmController = createConfirm({
    isSilenced: (type: string): boolean => {
      if ((type === 'name-conflict') || (type === 'name-input')) return false;   // its own setting decides
      const s = get(settings) as Settings;
      if (s.confirmsEnabled === false) return true;                         // global master off → all silenced
      if (s.confirmPrompts?.[type] === false) return true;                  // toggled off
      if ((s.confirmChoices ?? {})[type] !== undefined) return true;        // legacy silenced bucket
      return false;
    },
    setSilenced: (type: string, silenced: boolean): void => {
      const s = get(settings) as Settings;
      settings.set({ ...s, confirmPrompts: { ...(s.confirmPrompts ?? {}), [type]: !silenced } });
      persistSettings();
    },
    nameConflictDefault: (): string => (get(settings) as Settings).nameConflictDefault ?? 'ask',
    delDest: (): synthesis.DelDest => delDestOf(get(settings) as Settings),
  });

  // a taken name's Overwrite tells the occupant's open tabs it left, as a delete does, and once
  // the new note lands, its clean tabs show that note
  const markDeleted: (path: string) => void = createMarkDeleted({ documents, multiplex, settings });
  const navigate: Navigate = createNavigate({
    cmd: core.synth.cmd,
    platform,
    caudex: core.synth.caudex,
    documents,
    multiplex,
    settings,
    activeNodeIdWithEditor,
    activeNodeId,
    fileOps: appFileOps,     // .createDoc = the add-command adapter (prefixed zombie links)
    confirm,                 // a taken name → the shared name-conflict dialog
    overwriteOccupant: createOverwrite(core.synth, toasts.fail, (gone: NameConflict): void => markDeleted(gone.existingUri)),
    replaced: createFollowReplaced({ documents, multiplex, activeNodeId, activeNodeIdWithEditor }),
    fail: toasts.fail,       // a failed open or create → the toast stack
  });

  // the one vault switch, for the vault switcher and the vault page: it reloads into the workspace route
  const vaultSwitch: VaultSwitch = createVaultSwitch({
    vaults,
    closeTabs: (): Promise<boolean> => confirmCloseTabs(
      Object.keys(get(documents)),
      closeGuardDocs(documents),
      confirm,
      platform,
      { root: (get(settings) as Settings).path, create: appFileOps.create },
    ),
    flush: (): Promise<void> => documents.flushAll(),
    // documents.json of the open vault, its config folder resolved as the workspace resolves it;
    // the vault page with no vault open (none picked, or lastVault cannot open) has nothing to write
    persistDocuments: async (): Promise<void> => {
      const root: string = (get(settings) as Settings).path;
      if (!root || !(await canOpenVault(root, vaults))) return;
      await documents.persist(await vaultConfigDir(platform, root));
    },
    reload: (): void => { location.replace(resolve(ROUTE_ROOT)); },
    fail: toasts.fail,
  });

  // a config load failure joins the shared toast stack; clicking opens the file it names
  bridgeConfigToast(vaultConfig, toasts, async (file: string): Promise<void> => {
    await navigate.openFilePath(await platform.path.join((get(settings) as Settings).path, file), file);
  });

  // a refused index joins the shared toast stack; clicking opens the file tree's index log
  bridgeIndexToast(caudex.treeRevision, core.synth.caudex, toasts, async (): Promise<void> => {
    revealIndexLog(multiplex, indexLogReveal, sidebars);
  });

  // a failed knowtree build joins the shared toast stack; clicking opens the knowtree's log
  bridgeKnowtreeToast(caudex.treeRevision, core.synth.caudex, toasts, async (): Promise<void> => {
    revealKnowtreeLog(multiplex, knowtreeLogReveal, sidebars);
  });

  // shared link-hover service: one preview/hint mechanism for every wikilink surface.
  // Registered HERE (not +page) so every route gets it — the zen graph mounts
  // Graph.svelte too, and a route without this context crashed its node-hover bridge.
  // It reads its gates from the settings and the tool registry (+layout registers the tools)
  const hover: HoverService = createHoverService({
    caudex: core.synth.caudex,
    settings,
    tool: (id: string): Tool | undefined => core.toolAdapter.get(id),
  });

  // pass everything via Svelte context (why initApp must run during component init)
  setContext(CTX.CONFIRM, confirm);
  setContext(CTX.TOASTS, toasts);
  setContext(CTX.PLATFORM, platform);
  setContext(CTX.CAUDEX_SIGNALS, caudex);
  setContext(CTX.DOCUMENTS, documents);
  setContext(CTX.MULTIPLEX, multiplex);
  setContext(CTX.SETTINGS, settings);
  setContext(CTX.STATE_FILES, stateFiles);
  setContext(CTX.VAULT_CONFIG, vaultConfig);
  setContext(CTX.VAULTS, vaults);
  setContext(CTX.VAULT_SWITCH, vaultSwitch);
  setContext(CTX.FILE_OPS, appFileOps);
  setContext(CTX.SYNTH, core.synth);
  setContext(CTX.TOOL_ADAPTER, core.toolAdapter);
  setContext(CTX.NAVIGATE, navigate);
  setContext(CTX.HOVER, hover);
  setContext(CTX.FOCUS_ITEM, focusItem);
  setContext(CTX.SIDEBARS, sidebars);
  setContext(CTX.INDEX_LOG_REVEAL, indexLogReveal);
  setContext(CTX.KNOWTREE_LOG_REVEAL, knowtreeLogReveal);
  setContext(CTX.FS_CHANGED, fsChanged);
  setContext(CTX.FILE_CONFLICTS, fileConflicts);
  setContext(CTX.SYNC_ERROR, syncError);
  setContext(CTX.FILE_OP_BUSY, fileOpBusy);
  setContext(CTX.THEME, theme);
  setContext(CTX.IS_DARK, isDark);
  setContext(CTX.ACTIVE_NODE_ID, activeNodeId);
  setContext(CTX.ACTIVE_NODE_ID_WITH_EDITOR, activeNodeIdWithEditor);
  setContext(CTX.SEARCH_FOCUS_REQ, searchFocusReq);
  setContext(CTX.EDITOR_SEARCH_HIGHLIGHTS, editorSearchHighlights);
  setContext(CTX.EDITOR_STATUS, editorStatus);
  setContext(CTX.GLOBAL_EDITOR_MODE, globalEditorMode);
  setContext(CTX.DRAG_DROP_INDICATOR, dragDropIndicator);
  setContext(CTX.OPEN_VIEW_MENU, openViewMenu);
  setContext(CTX.CUSTOM_VIEW_ACTIONS, customViewActions);
  setContext(CTX.CONSOLE_OPEN, consoleOpen);
  setContext(CTX.SETTINGS_OPEN_REQ, settingsOpenReq);

  return { caudex, documents, multiplex, settings, stateFiles, vaultConfig, vaults, vaultSwitch, core, appFileOps, confirm, toasts, navigate, hover, focusItem, sidebars, indexLogReveal, knowtreeLogReveal, fsChanged, fileConflicts, syncError, fileOpBusy, theme, isDark, activeNodeId, activeNodeIdWithEditor, searchFocusReq, editorSearchHighlights, editorStatus, globalEditorMode, dragDropIndicator, openViewMenu, customViewActions, consoleOpen, settingsOpenReq };
}
