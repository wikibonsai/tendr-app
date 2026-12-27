/**
 * session coordinator: the vault open (`load`) / close (`save`) sequence and the debounced
 * snapshot saves between them, lifted out of +page.svelte. It owns the ordering, the guards,
 * the error funnel and the save timing; every concrete step (settings, subsystem restore,
 * documents, workspace, active-node, theme, scan) is injected, so the critical ordering and
 * the timing are unit-testable without the app. A reorder here has broken vault-open before,
 * hence the locked sequence + tests. A save reads the stores and writes files: it never
 * writes into a store, or the store change would schedule the next save
 *
 * The `+page` component binds the deps to its stores/adapters, watches the stores from its
 * init until it goes, and calls load()/save() from onMount / onDestroy / window close. A layout
 * change no store carries (window size, a view state, the activity bar order) reports through
 * layoutChanged(). Steps stay in the component (they touch DOM, runes, timers); this is just
 * the conductor
 */
import type { Readable, Unsubscriber } from 'svelte/store';

import { createDebounced } from '$lib/gui/reactive/debounced';
import type { Debounced } from '$lib/gui/reactive/debounced';

// auto-save layout on changes (debounced)
export const LAYOUT_SAVE_DELAY_MS: number = 3000;
// documents.json carries unsaved edits through a quit the close guard never sees (Dock Quit,
// logout, a crash): one second folds a typing burst into one write and bounds the loss to it
export const DOCUMENTS_SAVE_DELAY_MS: number = 1000;

export interface SessionDeps {
  /** current vault config dir — load passes it through as-is; save no-ops without it */
  getConfigPath: () => string | undefined;

  /** ── the stores watch() follows ── */
  /** the layout: a change schedules the layout save */
  multiplex: Readable<unknown>;
  /** the settings: a change schedules the layout save */
  settings: Readable<unknown>;
  /** a change schedules the documents save */
  documents: Readable<unknown>;

  /** ── load sequence ── */
  loadSettings: (configPath: string | undefined) => Promise<void>;
  /** restore hotkeys + tool-enabled states from the just-loaded settings */
  restoreSubsystems: () => void;
  hydrateDocuments: (configPath: string | undefined) => Promise<void>;
  /** ensureWorkspace()?.load() — restore the multiplex layout + view states */
  loadWorkspace: () => Promise<void>;
  loadActive: () => void;
  applyTheme: () => void;
  /** deferred vault scan (its own timer + path guard live in the impl) */
  indexVault: () => void;

  // ── save sequence ──
  saveSettings: (configPath: string) => Promise<void>;
  persistDocuments: (configPath: string) => Promise<void>;
  saveWorkspace: () => Promise<void>;
  saveActive: () => void;

  onError: (phase: 'load' | 'save', error: unknown) => void;
}

export interface Session {
  load(): Promise<void>;
  /** the whole snapshot, now; a pending debounced save is dropped, as this writes what it would */
  save(): Promise<void>;
  /** follow the stores until the returned stop: once the config path is known, each change schedules its save */
  watch(): () => void;
  /** a layout change outside the stores (a view state, the window size): settings.json and multiplex.json follow within LAYOUT_SAVE_DELAY_MS */
  layoutChanged(): void;
}

export function createSession(deps: SessionDeps): Session {
  const layoutSave: Debounced = createDebounced(LAYOUT_SAVE_DELAY_MS);
  const documentsSave: Debounced = createDebounced(DOCUMENTS_SAVE_DELAY_MS);

  async function load(): Promise<void> {
    try {
      const configPath = deps.getConfigPath();
      await deps.loadSettings(configPath);
      deps.restoreSubsystems();
      await deps.hydrateDocuments(configPath);
      await deps.loadWorkspace();
      deps.loadActive();
      deps.applyTheme();
      deps.indexVault();
    } catch (error) {
      deps.onError('load', error);
    }
  }

  // every save runs under the config path guard and the error funnel, so none rejects
  async function runSave(steps: (configPath: string) => Promise<void>): Promise<void> {
    const configPath: string | undefined = deps.getConfigPath();
    if (!configPath) return;
    try {
      await steps(configPath);
    } catch (error) {
      deps.onError('save', error);
    }
  }

  async function saveLayout(configPath: string): Promise<void> {
    await deps.saveSettings(configPath);
    await deps.saveWorkspace();
    deps.saveActive();
  }

  async function save(): Promise<void> {
    layoutSave.cancel();
    documentsSave.cancel();
    await runSave(async (configPath: string): Promise<void> => {
      await deps.saveSettings(configPath);
      await deps.persistDocuments(configPath);
      await deps.saveWorkspace();
      deps.saveActive();
    });
  }

  function documentsChanged(): void {
    documentsSave.schedule((): void => {
      void runSave((configPath: string): Promise<void> => deps.persistDocuments(configPath));
    });
  }

  function layoutChanged(): void {
    layoutSave.schedule((): void => {
      void runSave(saveLayout);
    });
  }

  // a store change before the vault's config path is known schedules nothing
  function watch(): () => void {
    const onLayout = (): void => { if (deps.getConfigPath()) layoutChanged(); };
    const onDocuments = (): void => { if (deps.getConfigPath()) documentsChanged(); };
    const stops: Unsubscriber[] = [
      deps.multiplex.subscribe(onLayout),
      deps.settings.subscribe(onLayout),
      deps.documents.subscribe(onDocuments),
    ];
    return (): void => { for (const stop of stops) stop(); };
  }

  return { load, save, watch, layoutChanged };
}
