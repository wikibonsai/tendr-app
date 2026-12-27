<script lang="ts">
  import { getCurrentWindow } from '@tauri-apps/api/window';
  import { LogicalSize } from '@tauri-apps/api/dpi';
  const appWindow = getCurrentWindow();
import { onMount, onDestroy } from 'svelte';
import type { Component } from 'svelte';
import { get } from 'svelte/store';
import type { Readable, Writable } from 'svelte/store';
import { Splitpanes, Pane } from 'svelte-splitpanes';
import type { IPaneSizingEvent } from 'svelte-splitpanes';

import palette from '@wikibonsai/hue-styles/palette.json';
import { almanac, trug } from '@wikibonsai/synth-core';

import ActivityBar from '$lib/gui/components/widget/ActivityBar.svelte';
import { DEFAULT_RAILS, orderActivityRails } from '$lib/gui/components/widget/activity-bar';
import type { ActivityRails } from '$lib/gui/components/widget/activity-bar';
import { resolveStartupTheme } from '$lib/gui/state/theme-resolve';
import { paintTheme } from '$lib/gui/state/theme-paint';
import { createConfigWatcher, type ConfigWatcher } from '$lib/gui/state/config-watcher';
import { createWindowStatePersistence } from '$lib/gui/state/window-state';
import { canOpenVault, vaultConfigDir } from '$lib/gui/state/vaults';
import { createSession } from '$lib/gui/state/session';
import type { Session } from '$lib/gui/state/session';
import { createFocusSync } from '$lib/gui/state/focus-sync';
import type { SidebarState } from '$lib/gui/state/sidebar-layout';
import { resolveActiveNode, persistActiveNode, ACTIVE_NODE_KEY } from '$lib/gui/state/active-node';
import { hotkeys, handleGlobalKeydown, isRecording } from '$lib/gui/interact/hotkeys';
import { registerAppHotkeys } from '$lib/gui/interact/hotkeys/app-hotkeys';
import { serializeViewStates, deserializeViewStates, onViewStatePersistRequest } from '$lib/gui/tools/tool-state';
import { createWorkspacePersistence, createFsStorage } from '$lib/gui/workspace/workspace';
import { goto } from '$app/navigation';
import { resolve } from '$app/paths';
import { getDocuments, getMultiplex, getSettings, getStateFiles, getPlatform, getNavigate, getToolAdapter, getFileOps, getConfirm, getSynth, getToasts, getVaults, getFocusItem, getSidebars, getFsChanged, getSyncError, getTheme, getIsDark, getActiveNodeId, getActiveNodeIdWithEditor, getSearchFocusReq, getDragDropIndicator, getConsoleOpen } from '$lib/gui/context';
import { onBeforeClose } from '$lib/gui/close-save';
import { applyAccent } from '$lib/gui/accent';
import { applyLook, resolveLook, type LookResolution } from '$lib/gui/state/look';
import { closeGuardDocs, confirmCloseTabs, saveTab } from '$lib/gui/close-tab';
import type { DragDropIndicator, Sidebars } from '$lib/gui/state';
import DevPanel from '$lib/gui/components/widget/DevPanel.svelte';
import { consoleEnabled } from '$lib/gui/interact/console-shortcut';
import { showAppWindow } from '$lib/host/boot-show';
import { ROUTE_ROOT, ROUTE_VAULT, ROUTE_ZEN } from '$lib/const';
import { openDaily, type DailyOpenDeps } from '$lib/gui/tools/daily/daily';
import DailyNoteIcon from '$lib/gui/components/icons/DailyNoteIcon.svelte';
import JotIcon from '$lib/gui/components/icons/JotIcon.svelte';
import AbtModal from '$lib/gui/components/widget/AbtModal.svelte';
import InfoIcon from '$lib/gui/components/icons/InfoIcon.svelte';
import LeftSideBarIcon from '$lib/gui/components/icons/LeftSideBarIcon.svelte';
import LeftSideBarFilledIcon from '$lib/gui/components/icons/LeftSideBarFilledIcon.svelte';
import Main from '$lib/gui/multiplex/Main.svelte';
import SettingsModal from '$lib/gui/components/widget/settings/SettingsModal.svelte';
import SettingsIcon from '$lib/gui/components/icons/SettingsIcon.svelte';
import SideBar from '$lib/gui/multiplex/SideBar.svelte';
import RightSideBarIcon from '$lib/gui/components/icons/RightSideBarIcon.svelte';
import RightSideBarFilledIcon from '$lib/gui/components/icons/RightSideBarFilledIcon.svelte';
import WandIcon from '$lib/gui/components/icons/WandIcon.svelte';
import WindowCLIIcon from '$lib/gui/components/icons/WindowCLIIcon.svelte';
import { pickAdjacentPane, type PaneRect } from '$lib/gui/multiplex/view-nav';
import { splitAndFocus } from '$lib/gui/multiplex/split-action';
import GraphIcon from '$lib/gui/components/icons/GraphIcon.svelte';
import Wizard from '$lib/gui/wizard/Wizard.svelte';
import WindowStatusBar from '$lib/gui/components/widget/WindowStatusBar.svelte';
import ZenIcon from '$lib/gui/components/icons/ZenIcon.svelte';
import { initZoom, zoomIn, zoomOut, zoomReset } from '$lib/gui/interact/zoom';
import { log } from '$lib/system/logger';

const alog = log.scope('app');

  const platform = getPlatform();
  const toasts = getToasts();
  const confirm = getConfirm();
  const synth = getSynth();
  const documents = getDocuments();
  const multiplex = getMultiplex();
  const settings = getSettings();
  const stateFiles = getStateFiles();
  const vaults = getVaults();
  const { focusItemId } = getFocusItem();
  const sidebars: Sidebars = getSidebars();
  const fsChanged: Writable<number> = getFsChanged();
  const syncError: Writable<string | null> = getSyncError();
  const theme: Writable<string> = getTheme();
  const isDark: Readable<boolean> = getIsDark();
  const activeNodeId: Writable<string> = getActiveNodeId();
  const activeNodeIdWithEditor: Writable<string> = getActiveNodeIdWithEditor();
  const searchFocusReq: Writable<number> = getSearchFocusReq();
  const dragDropIndicator: Writable<DragDropIndicator> = getDragDropIndicator();
  const consoleOpen: Writable<boolean> = getConsoleOpen();

  // the Appearance accent — recolors the default-green highlight family (see
  // gui/accent.ts). Reactive on the setting AND the dark flag (the override
  // family differs per mode); no accent set → no overrides, theme defaults apply.
  $effect(() => {
    applyAccent(($settings as Settings).accent, $isDark);
  });

  // the Appearance window look (classic | islands; see gui/state/look.ts). A bad
  // saved value falls back to islands and warns once per distinct value.
  let lastLookError: string = '';
  $effect(() => {
    const res: LookResolution = resolveLook(($settings as Settings).look);
    if (res.error && res.error !== lastLookError) alog.warn(`settings: ${res.error}`);
    lastLookError = res.error ?? '';
    applyLook(document.documentElement, res.look);
  });
  const navigate = getNavigate();
  const toolAdapter = getToolAdapter();
  const fileOps = getFileOps();

  // NB: the composition root is +layout.svelte — it creates the complete core (with
  // docs/getVaultPath) and provides fileOps via CTX. This page must NOT create
  // its own core: a partial one here shadowed the layout's for the whole page subtree,
  // which no-op'd the rename command's wikilink ripple.

  let configPath: string | undefined;

  // workspace layout persistence (multiplex.json): assembles the multiplex model +
  // view-state registry + window state behind a swappable storage port. Created
  // lazily once configPath is known (bound per vault).
  let workspace: ReturnType<typeof createWorkspacePersistence> | null = null;
  function ensureWorkspace() {
    if (!workspace && configPath) {
      workspace = createWorkspacePersistence({
        storage: createFsStorage(
          platform, configPath, toasts.standing('layout-save', 'Could not save the window layout'), stateFiles,
        ),
        model: multiplex,
        viewStates: { dump: serializeViewStates, restore: deserializeViewStates },
        report: toasts.notify,
      });
    }
    return workspace;
  }

  let unlistenFocus: (() => void) | null = null;
  let unwatchDir: (() => void) | null = null;
  let configWatcher: ConfigWatcher | null = null;

  // per-vault window size + fullscreen restore/persist (see state/window-state.ts) —
  // the component adapts Tauri's appWindow/LogicalSize; multiplex owns the saved state.
  const windowState = createWindowStatePersistence({
    window: {
      setFullscreen: (on: boolean): Promise<void> => appWindow.setFullscreen(on),
      setSize: (w: number, h: number): Promise<void> => appWindow.setSize(new LogicalSize(w, h)),
      isFullscreen: (): Promise<boolean> => appWindow.isFullscreen(),
      scaleFactor: (): Promise<number> => appWindow.scaleFactor(),
      onResized: (handler): Promise<() => void> => appWindow.onResized(({ payload }) => handler(payload)),
    },
    getSavedSize: (): { w: number; h: number } | null => multiplex.getWindowSize(),
    getSavedFullscreen: (): boolean => multiplex.getWindowFullscreen(),
    setSavedSize: (w: number, h: number): void => { multiplex.setWindowSize(w, h); },
    setSavedFullscreen: (fs: boolean): void => { multiplex.setWindowFullscreen(fs); },
    onPersist: (): void => { session.layoutChanged(); },
  });

  let isAbtMdlOpen: boolean = $state(false);
  let isSettingsOpen: boolean = $state(false);
  let isWizardOpen: boolean = $state(false);
  let wizardSeed: string = $state('');   // the query the wizard opens with (jot button seeds '> jot ')

  // the console dock's share of the Main column (%), kept across toggles this session
  let consoleSize: number = $state(30);

  // active-node persistence: initApp builds the stores, the page passes in its localStorage;
  // the resolution and the write live in state/active-node.ts
  function loadActive(): void {
    const firstNodeWithEditor: MultiplexNode | null = multiplex.findFirstNodeWithViewType('Editor');
    const id: string | null = resolveActiveNode(localStorage.getItem(ACTIVE_NODE_KEY), firstNodeWithEditor?.id ?? null);
    // a restored layout may have no editor pane (e.g. only a graph/tree open) —
    // don't crash the whole load; leave the active-node pointers as-is.
    if (id === null) return;
    activeNodeId.set(id);
    activeNodeIdWithEditor.set(id);
    persistActiveNode(localStorage, id, id);
  }

  function saveActive(): void {
    persistActiveNode(localStorage, get(activeNodeId), get(activeNodeIdWithEditor));
  }

  // view (pane) navigation — focus the geometrically-nearest pane in a direction
  function focusViewInDirection(dir: 'up' | 'down' | 'left' | 'right'): void {
    const panes: PaneRect[] = Array.from(document.querySelectorAll<HTMLElement>('.view-container[data-node-id]'))
      .map(el => {
        const r = el.getBoundingClientRect();
        return { id: el.getAttribute('data-node-id') || '', left: r.left, top: r.top, width: r.width, height: r.height };
      })
      .filter(p => p.id && p.width > 0 && p.height > 0);
    const target = pickAdjacentPane($activeNodeId, panes, dir);
    if (target) focusPane(target);
  }

  function focusPane(nodeId: string): void {
    $activeNodeId = nodeId;
    const node = multiplex.findNode(nodeId);
    const itemId = node?.activeItemId;
    if (itemId && multiplex.getItemType(itemId) === 'Editor') {
      $activeNodeIdWithEditor = nodeId;
      // land the caret on the NEXT frame — after the pane-activation reactivity (and the
      // Cmd+Alt+Shift+Arrow keydown's own default handling) settles. A same-tick request
      // was being dropped, so focus-moving TO the editor left the cursor off.
      // kind 'replace' = caret only: the pane-activation runner (View) is the one
      // uniform focus animation; the editor runner is for open/refocus events.
      requestAnimationFrame(() => navigate.requestEditorFocus(itemId, 'replace'));
    } else {
      // non-editor pane (graph, tree, …) → focus the tool's own keyboard surface
      // if it has one (the tree wrappers own arrow-nav via their onkeydown), else the
      // container. Focusing the container alone leaves arrows firing above the tree's
      // handler (events bubble up, not down), so cell-nav wouldn't work until a click.
      const container = document.querySelector<HTMLElement>(`.view-container[data-node-id="${nodeId}"]`);
      const treeSurface = container?.querySelector<HTMLElement>('.knowtree-view, .file-tree-wrapper');
      (treeSurface || container)?.focus();
    }
  }

  // all global keybinding actions — the id→action wiring + the self-contained
  // multiplex logic (close-tab, circular tab nav) live in state-free app-hotkeys.ts;
  // the DOM/component-coupled bits below are handed in as callbacks.
  registerAppHotkeys({
    hotkeys, navigate, multiplex, tools: toolAdapter.getAll(),
    // ⌘S: a tab flagged deleted saves a copy (close-tab.ts saveTab); a copy that cannot land is told to the user
    documents: {
      save: (itemId: string): Promise<void> =>
        saveTab(itemId, closeGuardDocs(documents), platform, { root: $settings.path, create: fileOps.create })
          .catch((error: unknown): void => { toasts.fail('Could not save the copy', error); }),
    },
    getActiveNodeId: (): string => $activeNodeId,
    getFocusItemId: (): string => $focusItemId,
    // a copy that cannot land is told to the user, and the tab stays
    confirmCloseTab: (itemId: string): Promise<boolean> =>
      confirmCloseTabs([itemId], closeGuardDocs(documents), confirm, platform, { root: $settings.path, create: fileOps.create })
        .catch((error: unknown): boolean => { toasts.fail('Could not save the copy', error); return false; }),
    bumpSearchFocus: (): void => { searchFocusReq.update((n) => n + 1); },
    toZen: (): void => { goto(resolve(ROUTE_ZEN)); },
    toMultiplex: (): void => { goto(resolve(ROUTE_ROOT)); },
    toggleWizard: (): void => { isWizardOpen = !isWizardOpen; },
    toggleSettings: (): void => { isSettingsOpen = !isSettingsOpen; },
    focusView: focusViewInDirection,
    splitActive: (dir: 'horizontal' | 'vertical'): void => { if ($activeNodeId) splitAndFocus(multiplex, activeNodeId, $activeNodeId, dir); },
    toggleSidebar: (side: 'left' | 'right'): void => { sidebars.toggle(side); },
    zoomIn, zoomOut, zoomReset,
  });

  onMount(async () => {
    // restore the saved view zoom (independent of any vault being open)
    initZoom();
    // if no vault is selected, go to vaults page
    if (!$settings.path || $settings.path === '') {
      goto(resolve(ROUTE_VAULT));
    } else if (!(await canOpenVault($settings.path, vaults))) {
      // so does a vault the host does not list, or cannot open this session
      goto(resolve(ROUTE_VAULT));
    } else {
      // ensure configs dir (.tendr/) exists
      try {
        configPath = await vaultConfigDir(platform, $settings.path);
      } catch (error) {
        // configPath stays unset, so the close-path save never writes into the missing vault
        toasts.fail('Cannot open the vault', error);
        goto(resolve(ROUTE_VAULT));
        return;
      }
      try {
        await load();
        await windowState.start();
        // boot-flicker gate: reveal only once settings/theme are applied, the window
        // size is restored, AND the vault config's colors are in — the first visible
        // frame is the finished app (the safety net still covers a wedged boot)
        await vaultConfigReady;
        showAppWindow();
      } catch (error) {
        alog.error('failed to initialize config dir:', error);
        showAppWindow();   // an error state must still be visible
      }
      // view-state writes (scroll/collapse) schedule a dump themselves — they
      // touch none of the stores the session watches, so without this
      // they'd only reach disk when OTHER activity happened to trigger a save
      onViewStatePersistRequest(session.layoutChanged);
      // init widths
      sidebars.load(($multiplex.children as FixedNode[]).map((child: FixedNode): number => child.flexRatio));

      // start file watcher for live external change detection
      if (platform.watch) {
        try {
          // Rust (notify-debouncer-full) now debounces + batches + correlates renames,
          // so the frontend just forwards each ready batch to the index — no JS batcher.
          unwatchDir = await platform.watch.watch($settings.path, (events) => {
            // detached by the watch callback; a config-reload rejection inside the batch
            // surfaces via vaultConfig.error — this catch just keeps it reported
            fileOps.handleExternalChanges(events)
              .catch((error: unknown) => alog.error('external change handling failed:', error));
          });

          // config live-reload — independent of the notify watcher (which some setups
          // don't deliver reliably). Poll the vault config files' mtimes; on any
          // change, reload the config so doctype/reltype colors + resolution update
          // everywhere (see state/config-watcher.ts).
          configWatcher = createConfigWatcher({
            files: [...trug.CONFIG_FILES, ...almanac.CONST.FILES.DOCTYPE, ...almanac.CONST.FILES.ATTRTYPE].map((file: trug.ConfigFile): string => file.name),
            getVault: (): string => $settings.path,
            join: (vault: string, name: string): Promise<string> => platform.path.join(vault, name),
            exists: (p: string): Promise<boolean> => platform.fs.exists(p),
            stat: (p: string): Promise<{ mtime: number }> => platform.fs.stat(p),
            onChange: (): Promise<void> => synth.reload(),
          });
          await configWatcher.start();
        } catch (e) {
          alog.warn('file watcher unavailable:', e);
        }
      }

      // fallback: sync on window focus for platforms without watch adapter
      unlistenFocus = await appWindow.onFocusChanged(({ payload: focused }) => {
        if (focused) handleWindowFocus().catch((error: unknown) => alog.error('focus sync failed:', error));
      });
    }
  });

  // register the multiplex snapshot (settings / workspace / documents.json) with the
  // app-close contract owned by +layout. The buffer flush (documents.flushAll) is
  // always-on there; this is the layout-specific saver, run only while multiplex is
  // mounted (in zen it isn't → zen quit flushes buffers, skips the snapshot).
  const offClose: () => void = onBeforeClose(async (): Promise<void> => {
    await save();
  });

  // reconcile buffers + index against disk on window focus (cooldown + error posture
  // live in the conductor, tested in state/focus-sync.spec). A failed pass surfaces
  // in the status bar via syncError; the next clean pass clears it.
  const focusSync = createFocusSync({
    hasVault: (): boolean => !!$settings.path,
    now: (): number => Date.now(),
    syncDocuments: (): Promise<number> => documents.syncExternal(),
    syncIndex: (): Promise<number> => fileOps.syncExternal(),
    onChanged: (): void => { fsChanged.update(n => n + 1); },
    onError: (error: unknown): void => {
      alog.error('focus sync failed:', error);
      syncError.set(error instanceof Error ? error.message : String(error));
    },
    onRecovered: (): void => { syncError.set(null); },
  });
  const handleWindowFocus = (): Promise<void> => focusSync.onFocus();

  onDestroy(() => {
    unwatchDir?.();
    configWatcher?.stop();
    unlistenFocus?.();
    windowState.stop();
    offClose();   // deregister the multiplex snapshot saver (zen won't re-add it)
    unwatchStores();
    onViewStatePersistRequest(null);
    save();
  });

  // data

  // vault open/close orchestration — the ORDER + guards live in state/session.ts (tested);
  // these injected closures are the concrete steps (they touch runes/DOM/timers, so they
  // stay in the component). load()/save() are called from onMount / onDestroy / focus below.
  // resolves once the vault config (doctype/reftype colors etc.) is loaded —
  // the boot reveal below awaits it so the first paint is fully colored
  let vaultConfigReady: Promise<void> = Promise.resolve();

  const session: Session = createSession({
    getConfigPath: (): string | undefined => configPath,
    multiplex,
    settings,
    documents,
    loadSettings: (cp: string | undefined): Promise<void> => settings.load(cp!),
    restoreSubsystems: (): void => {
      // restore custom hotkeys + tool enabled/disabled states from the loaded settings
      if ($settings.hotkeys) hotkeys.deserialize($settings.hotkeys);
      if ($settings.tools) {
        for (const [id, enabled] of Object.entries($settings.tools as Record<string, boolean>)) {
          toolAdapter.setEnabled(id, enabled);
        }
      }
    },
    hydrateDocuments: (cp: string | undefined): Promise<void> => documents.hydrate(cp!),
    loadWorkspace: (): Promise<void> => ensureWorkspace()?.load() ?? Promise.resolve(),
    loadActive,
    applyTheme: (): void => {
      // apply saved theme (already-applied <html> data-theme → settings → localStorage → OS).
      // themes come from the palette registry (@wikibonsai/hue-styles/palette.json).
      // NB: this runs on every mount of this route (incl. returning from zen). settings.load()
      // above clobbers $settings.theme when it isn't persisted, so prefer the data-theme already
      // on <html> (it survives route nav) — otherwise the theme re-derives to OS pref and flips.
      const themeReg = palette.themes as Record<string, { dark: boolean }>;
      const themeName: string = resolveStartupTheme({
        settingsTheme: $settings.theme,
        legacyIsDark: ($settings as Settings).isDark,   // pre-theme-string settings.json migration
        appliedTheme: document.documentElement.getAttribute('data-theme'),
        storedIsDark: localStorage.getItem('is-dark'),
        prefersDark: window.matchMedia('(prefers-color-scheme: dark)').matches,
        isValidTheme: (t: string): boolean => !!themeReg[t],
        defaultTheme: palette.default as string,
      });
      paintTheme(document.documentElement, themeName);
      $settings.theme = themeName;
      // the live-theme signal the Theme control follows (it no longer writes on mount)
      theme.set(themeName);
    },
    indexVault: (): void => {
      // config (trug + almanac) loads IMMEDIATELY — it is cheap (a few toml reads) and
      // the boot reveal awaits it, so the first visible frame already wears the doctype/
      // reftype colors (no green-wikiref blip). Only the HEAVY vault scan stays deferred
      // so the revealed UI is interactive before the index builds.
      if ($settings.path) {
        vaultConfigReady = synth.load();
        vaultConfigReady.then(() => {
          setTimeout(() => {
            // deferred past the session try/catch, so the scan carries its own
            // reporting catch: an unreadable vault root now REJECTS (rust-side
            // fail-fast) instead of scanning as an empty vault
            synth.build()
              .catch((error: unknown) => alog.error('vault scan failed:', error));
          }, 1500);
        }).catch((error: unknown) => alog.error('vault config load failed:', error));
      }
    },
    saveSettings: (cp: string): Promise<void> => settings.persistTo(cp),
    persistDocuments: (cp: string): Promise<void> => documents.persist(cp),
    saveWorkspace: (): Promise<void> => ensureWorkspace()?.save() ?? Promise.resolve(),
    saveActive,
    onError: (phase: 'load' | 'save', error: unknown): void => alog.error(`failed to ${phase}:`, error),
  });
  const { load, save } = session;

  // activity-bar actions: the drag-reorderable top group renders these; ActivityBar.svelte
  // owns ordering/drag/persistence. the `run` closures need app context, so they're built
  // here and handed in as a prop. The bottom group (info, settings) stays fixed below.
  const ACTIVITY_ACTIONS: Record<string, { title: string; icon: Component; run: () => void }> = {
    zen: { title: 'Zen mode', icon: ZenIcon, run: () => goto(resolve(ROUTE_ZEN)) },
    graph: { title: 'Graph', icon: GraphIcon, run: () => navigate.openViewInMain('Graph') },
    daily: { title: 'Daily note', icon: DailyNoteIcon, run: () => openDaily(dailyDeps) },
    jot: { title: 'Jot', icon: JotIcon, run: () => openJot() },
    wizard: { title: 'Wizard', icon: WandIcon, run: () => { isWizardOpen = true; } },
  };

  // which actions sit on which rail (drag an icon between rails to move it)
  const activityRails: ActivityRails = $derived(
    orderActivityRails(($settings as Settings).activityBar, Object.keys(ACTIVITY_ACTIONS), DEFAULT_RAILS),
  );

  // jot — the sidebar button: open the wizard seeded with the `> jot ` command, cursor ready
  // for the note. settings (target / inbox / prefix / bullet / pad) live in the Jot tool tab.
  function openJot(): void {
    wizardSeed = '> jot ';
    isWizardOpen = true;
  }

  // trigger auto-save when multiplex, documents, or settings change
  const unwatchStores: () => void = session.watch();

  // vtime — update `: vtime ::` attribute when a file becomes the active editor tab

  async function updateVtime(docId: string): Promise<void> {
    const doc: MkdnDoc | undefined = $documents[docId];
    if (!doc?.mkdn || !doc.path?.endsWith('.md')) return;
    // templates are "mention, not use" — never stamp computed attrs on them. The create/save
    // paths gate on isTemplate already; this visit-time path was the leak (vtime on focus).
    if (almanac.isTemplate(doc.path, synth.config.templateDir(), synth.config.templatePrefix())) return;
    // a visit is not an edit and not a save: skip a DIRTY buffer, so the vtime write can
    // never persist unsaved edits or pre-empt the mtime stamp the pending autosave folds in
    // (change-only stamping picks the visit up on a later focus).
    if (doc.isDirty) return;

    // the thin FileOps call: gate + stamp the rows bound to `viewed` + persist through the
    // RAW write, so a focus never bumps mtime. null = gated out / undeclared / unchanged.
    const before: string = doc.mkdn;
    const stamped: string | null = await fileOps.stampComputedAttr(doc.path, before, 'viewed');
    if (stamped === null) return;
    // reflect the stamp in the buffer as already-persisted content (clean, not a save
    // trigger), but ONLY if the buffer did not move during the await; otherwise keep the
    // newer keystrokes (the 2026-08-29 clobber class) and let the next save reconcile.
    const cur: MkdnDoc | undefined = $documents[docId];
    if (cur && cur.path === doc.path && cur.mkdn === before) {
      documents.syncFromDisk(docId, stamped, Date.now(), doc.path);
    } else if (cur && cur.path === doc.path) {
      // the disk still holds the stamp the newer keystrokes are based on
      documents.rebase(docId, stamped);
    }
  }

  // daily note — the calendar button: open today's note, creating it first if needed
  // (doctype from settings.dailyNote.doctype, default 'daily-note'; see gui/daily.ts)
  const dailyDeps: DailyOpenDeps = {
    note: {
      config: synth.config,
      cmd: synth.cmd,
      platform,
      vaultPath: () => ($settings.path as string) || '',
      resolveUri: (name: string) => synth.caudex.describeRef(name).uri,
      dailyDoctype: () => ($settings.dailyNote as DailyNoteSettings | undefined)?.doctype,
    },
    open: (filename: string): Promise<void> => navigate.openByFilename(filename),
    fail: toasts.fail,
  };

  let prevFocusItemId: string = '';
  let vtimeEnabled: boolean = false;
  // delay vtime tracking until after initial UI render
  setTimeout(() => { vtimeEnabled = true; }, 3000);

  $effect(() => {
    const itemId: string = $focusItemId;
    if (vtimeEnabled && itemId && itemId !== prevFocusItemId) {
      prevFocusItemId = itemId;
      // defer vtime update to avoid interfering with tab switch rendering (detached on
      // purpose; a failed stamp reports, it never blocks the tab switch)
      setTimeout(() => { updateVtime(itemId).catch((e: unknown) => alog.error('vtime stamp failed:', e)); }, 100);
    }
  });

  // gui

  function checks(event: MouseEvent): void {
    // reset drag drop indicator
    const hasClickedTab: boolean = ($dragDropIndicator.draggedData.length !== 1);
    if ((hasClickedTab) && !event.metaKey && !event.ctrlKey && !event.shiftKey) {
      // todo: move to store function resetDragDropIndicator()
      dragDropIndicator.update(state => ({
        ...state,
        visible: false,
        draggedData: [],
        closestNodeId: '',
        position: 0,
        dropDirection: null,
      }));
    }
  }

  // called whenever sidebars are moved -- including on toggle
  // the sidebars store applies the resize (state/sidebars.ts)
  function handleResize(event: CustomEvent<IPaneSizingEvent[]>): void {
    const sizes: number[] = event.detail.map((data: IPaneSizingEvent): number => data.size);
    const next: SidebarState | null = sidebars.resize(sizes);
    if (!next) return;
    // mirror the widths onto the root node's flexRatios (store side-effect)
    const rootNode = multiplex.getRootNode();
    rootNode.children.forEach((child, index) => { child.flexRatio = next.widths[index]; });
  }

  function toggleAbtMdl(): void {
    isAbtMdlOpen = !isAbtMdlOpen;
  }
</script>

<svelte:window onclick={checks} onkeydowncapture={(e) => {
  // a simple modal owns the keyboard — do NOT run global hotkeys, and swallow Escape's
  // default so it only closes the modal (via the modal's own handler), never leaks to a
  // global shortcut or the window (which was closing/minimizing the app). Typing still
  // works — we just skip the global dispatch. Wizard is excluded (it owns Cmd+K/Esc itself).
  if (isSettingsOpen || isAbtMdlOpen) {
    // capture phase fires before any focused input (e.g. the settings filter) can swallow
    // Escape, so close the modal here. while recording a hotkey, let it bubble so the
    // Hotkeys panel cancels the recording instead of closing.
    if (e.key === 'Escape') {
      e.preventDefault();
      if (!get(isRecording)) { isSettingsOpen = false; isAbtMdlOpen = false; }
    }
    return;
  }
  // prevent Cmd+arrows from triggering Tauri's back/forward navigation
  // but allow text navigation in inputs, textareas, and the editor
  const target = e.target as HTMLElement;
  const inEditor: boolean = !!(target.closest('.cm-content') || target.tagName === 'INPUT' || target.tagName === 'TEXTAREA');
  if ((e.metaKey || e.ctrlKey) && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !inEditor) {
    e.preventDefault();
  }
  handleGlobalKeydown(e);
}} />

<Wizard bind:isOpen={isWizardOpen} seed={wizardSeed} onclose={() => { wizardSeed = ''; }} />
<SettingsModal bind:isOpen={isSettingsOpen} />
<AbtModal bind:isOpen={isAbtMdlOpen} />

<div class="tend-container" class:rail-right-empty={activityRails.right.length === 0}>
  <!-- the top edge of the frame: zero-height in classic; islands seats the sidebar toggles in it -->
  <div class="topbar"></div>
  <!-- one persistent toggle per side. it never moves or changes glyph: classic
       anchors it in the workspace's top corner (the toolbar underneath pads its
       content aside), islands seats it in the topbar's corner cell, over the rail. -->
  <button class="corner-toggle left" onclick={() => sidebars.toggle('left')} title="Toggle left sidebar" aria-label="Toggle left sidebar">
    {#if $sidebars.leftVisible}<LeftSideBarFilledIcon />{:else}<LeftSideBarIcon />{/if}
  </button>
  <button class="corner-toggle right" onclick={() => sidebars.toggle('right')} title="Toggle right sidebar" aria-label="Toggle right sidebar">
    {#if $sidebars.rightVisible}<RightSideBarFilledIcon />{:else}<RightSideBarIcon />{/if}
  </button>
  <div class="toolbar-side left">
    <ActivityBar side="left" rails={activityRails} actions={ACTIVITY_ACTIONS} onReorderPersist={session.layoutChanged} />
    <div class="tools-group">
      {#if consoleEnabled($settings as Settings)}
        <button class="console-icon" class:on={$consoleOpen} title="Console (⌘/Ctrl+Alt+D)" aria-label="Toggle console" onclick={() => consoleOpen.update((v) => !v)}>
          <WindowCLIIcon />
        </button>
      {/if}
      <button onclick={toggleAbtMdl}>
        <InfoIcon />
      </button>
      <button onclick={() => isSettingsOpen = true}>
        <SettingsIcon />
      </button>
    </div>
  </div>
  <div class="workspace">
      <!-- `frame` marks the window-level splits (sidebars | center, main | console);
           islands turns their splitters into gaps (multiplex.css). -->
      <Splitpanes theme="main-theme" class="frame" on:resized={(event) => handleResize(event)}>
        <Pane bind:size={() => $sidebars.widths[0], (width) => sidebars.setWidth(0, width)} minSize={$sidebars.leftVisible ? 5 : 0}>
          <SideBar node={$multiplex.children[0]} />
        </Pane>
        <Pane bind:size={() => $sidebars.widths[1], (width) => sidebars.setWidth(1, width)}>
          <!-- Main over the console dock, split like the rest of the multiplex (drag the
               border to resize). The dock sits between the sidebars, above the status bar
               (debug on; ⌘/Ctrl+Alt+D). Main's pane stays mounted when
               the dock toggles. -->
          <Splitpanes theme="main-theme" class="frame" horizontal>
            <Pane minSize={20}><div class="island"><Main node={$multiplex.children[1]} /></div></Pane>
            {#if consoleEnabled($settings as Settings) && $consoleOpen}
              <Pane bind:size={consoleSize} minSize={8}>
                <div class="island"><DevPanel onclose={() => consoleOpen.set(false)} /></div>
              </Pane>
            {/if}
          </Splitpanes>
        </Pane>
        <Pane bind:size={() => $sidebars.widths[2], (width) => sidebars.setWidth(2, width)} minSize={$sidebars.rightVisible ? 5 : 0}>
          <SideBar node={$multiplex.children[2]} />
        </Pane>
      </Splitpanes>
  </div>
  <div class="toolbar-side right">
    <ActivityBar side="right" rails={activityRails} actions={ACTIVITY_ACTIONS} onReorderPersist={session.layoutChanged} />
  </div>
  <WindowStatusBar />
</div>

<style>
  /* one grid for both looks; islands only swaps the areas (see the rule below).
     classic: the rails run the full height, the status bar spans the workspace.
     islands: topbar, rails, and status bar form one frame around the workspace. */
  .tend-container {
    --rail-right-width: var(--toolbar-side-width);
    height: 100vh;
    width: 100vw;
    position: relative;
    display: grid;
    grid-template-columns: var(--toolbar-side-width) minmax(0, 1fr) var(--rail-right-width);
    grid-template-rows: var(--chrome-topbar-height) minmax(0, 1fr) auto;
    grid-template-areas:
      "top   top    top"
      "rail  work   rrail"
      "rail  status rrail";
  }

  /* every action moved off the right rail: classic drops the rail, islands keeps it as the frame's right edge */
  .tend-container.rail-right-empty {
    --rail-right-width: var(--chrome-empty-rail-width);
  }

  :global(html[data-look='islands']) .tend-container {
    grid-template-areas:
      "top    top    top"
      "rail   work   rrail"
      "status status status";
  }

  .topbar {
    grid-area: top;
    background-color: var(--chrome-frame);
  }

  .tend-container > :global(.status-bar) {
    grid-area: status;
  }

  .toolbar-side {
    background-color: var(--chrome-frame);
    min-width: 0;
    overflow: hidden;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    align-items: center;
    padding: var(--chrome-rail-pad) 0;
  }

  .toolbar-side.left {
    grid-area: rail;
    border-right: 1px solid var(--chrome-divider);
  }

  .toolbar-side.right {
    grid-area: rrail;
    border-left: 1px solid var(--chrome-divider);
  }

  .rail-right-empty .toolbar-side.right {
    border-left: none;
  }


  .toolbar-side button {
    width: var(--chrome-rail-icon);
    height: var(--chrome-rail-icon);
    display: flex;
    align-items: center;
    justify-content: center;
    background: none;
    border: none;
    border-radius: 4px;
    color: var(--wb-accent-text-color);
    cursor: pointer;
    margin: var(--chrome-rail-icon-margin) 0;
    /* icon glyph size — icons are 1em svgs; keep in sync with the sidebar icon
       rows (ViewToolBarSideBar) so all rails match */
    font-size: var(--chrome-icon-glyph);
    line-height: 0;
  }

  /* block-display kills the inline-baseline gap so glyphs center exactly */
  .toolbar-side button :global(svg) {
    display: block;
    width: var(--chrome-icon-glyph);
    height: var(--chrome-icon-glyph);
  }

  .toolbar-side button:hover {
    background-color: var(--wb-accent-color-light);
    color: var(--wb-text-color);
  }

  .tools-group {
    display: flex;
    flex-direction: column;
    align-items: center;
    /* anchors the reorder drop-indicator */
    position: relative;
  }

  /* console toggle in the bottom group: accent when the dock is open */
  .console-icon.on {
    color: var(--wb-accent-text-color);
  }

  .workspace {
    grid-area: work;
    min-width: 0;
    overflow: hidden;
    background-color: var(--chrome-frame);
  }

  /* persistent sidebar toggle, placed by --chrome-toggle-offset from the rail's
     inner edge. sits at the same spot whether its sidebar is open or collapsed.
     kept short enough that its hover accent stays within its row (see
     --chrome-toggle-top). */
  .corner-toggle {
    position: absolute;
    top: var(--chrome-toggle-top);
    z-index: var(--z-corner);
    /* match the sidebar view-tab icons (.icon-tab): same box + glyph tokens */
    width: var(--chrome-bar-icon);
    height: var(--chrome-bar-icon);
    display: flex;
    align-items: center;
    justify-content: center;
    /* kill inline/baseline spacing so the icon centers in the button rather than
       sitting on the text baseline (bottom corner) */
    line-height: 0;
    background: none;
    border: none;
    border-radius: 4px;
    color: var(--wb-accent-text-color);
    cursor: pointer;
    padding: 0;
    font-size: var(--chrome-icon-glyph);
  }

  /* the icon svg centers as a block inside the button */
  .corner-toggle :global(svg) {
    display: block;
    width: var(--chrome-icon-glyph);
    height: var(--chrome-icon-glyph);
  }

  .corner-toggle:hover {
    background-color: var(--wb-accent-color-light);
    color: var(--wb-text-color);
  }

  .corner-toggle.left {
    left: calc(var(--toolbar-side-width) + var(--chrome-toggle-offset));
  }

  .corner-toggle.right {
    right: calc(var(--rail-right-width) + var(--chrome-toggle-offset));
  }
</style>
