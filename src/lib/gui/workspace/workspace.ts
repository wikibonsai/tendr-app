/**
 * workspace persistence — the assembly layer. Orchestrates load/save by combining
 * the multiplex MODEL (layout + tabs), the view-state registry, and window state
 * into one {@link LayoutCache}, then handing it to a storage adapter.
 *
 * The fs / registry / windowSize concerns live here, so the model's `load()/save()`
 * stay pure.
 *
 * The cache is a **throwaway restore cache** ("reopen my last state"), not a
 * versioned store: no schema version, no migration pipeline. An unreadable cache
 * falls back to defaults (load discards it → the default layout stands). A cache that
 * does not parse falls back to defaults too, and is never written over: the user hears
 * which file, and the layout is not saved until the file parses. If "save/name
 * workspace setups" ever becomes a real, curated artifact, versioning belongs there —
 * not here
 */
import { twine } from '@wikibonsai/synth-core';

import type { StandingFailure } from '$lib/gui/interact/toast';
import type { StateFiles, StateFileSave } from '$lib/gui/state';
import type { PlatformAdapter } from '$lib/system/types';
import { log } from '$lib/system/logger';

const wlog = log.scope('workspace');

// ── storage ─────────────────────────────────────────────────────────────────
// The swappable I/O seam for the cache. `createFsStorage` is the ONLY part that
// touches the filesystem; `createMemoryStorage` is the seam that lets load/save
// be unit-tested with no disk.

/**
 * a storage write: it went through or failed (the storage tells the user about a failure),
 * or it is a conflict because `file` changed outside the app into a layout that loads
 */
export type LayoutWrite =
  | { conflict: false }
  | { conflict: true; file: string };

export interface LayoutStorage {
  read(): Promise<any | null>;
  write(doc: any): Promise<LayoutWrite>;
}

/** in-memory adapter — layout persistence with zero filesystem (tests) */
export function createMemoryStorage(initial: any = null): LayoutStorage & { current: () => any } {
  let store: any = initial;
  return {
    async read() { return store; },
    async write(doc: any): Promise<LayoutWrite> { store = doc; return { conflict: false }; },
    current: () => store,
  };
}

/**
 * filesystem adapter — reads and writes `<configPath>/multiplex.json` through the
 * state-file keeper (gui/state/state-files.ts), which lands writes through synth's raw
 * write and reports a CONFLICT instead of writing when the file changed outside the app
 * since the app last read or wrote it, so the disk's version wins. A file whose text does
 * not parse is never written over: the keeper forgets it so each save is a conflict, nothing
 * loads from it, and the save failure names the file. The adapter stays platform-agnostic (no Tauri import
 * here). This is an app CACHE, not vault content: the raw write skips the watcher /
 * index / `[[wikilink]]` ripple coordination, none of which applies to a JSON blob in
 * `.tendr/`
 */
export function createFsStorage(
  platform: PlatformAdapter,
  configPath: string,
  saveFailure: StandingFailure,
  files: StateFiles,
): LayoutStorage {
  const filePath = () => platform.path.join(configPath, 'multiplex.json');
  // text the app cannot load: the keeper forgets it so the next save is a conflict, and the user hears which file and why
  function refuse(path: string, error: unknown): void {
    files.forget(path);
    saveFailure.fail(new Error(`${path} does not parse (${twine.errMsg(error)}); the layout is not saved until the file parses`));
  }
  return {
    async read() {
      let path: string;
      let content: string | null;
      try {
        path = await filePath();
        content = await files.read(path);
      } catch (error) {
        // unreadable: nothing saved; the file stays unread, so the next save is a conflict
        wlog.warn('failed to read multiplex.json:', error);
        return null;
      }
      // no file yet (first open): nothing saved
      if (content === null) return null;
      try {
        return JSON.parse(content);
      } catch (error) {
        refuse(path, error);
        return null;
      }
    },
    async write(doc: any): Promise<LayoutWrite> {
      try {
        const path: string = await filePath();
        const result: StateFileSave = await files.save(path, JSON.stringify(doc, null, 2));
        if (result.conflict) {
          // the disk's layout replaces the app's only when it loads
          if (result.disk !== null) {
            try {
              JSON.parse(result.disk);
            } catch (error) {
              refuse(path, error);
              return { conflict: false };
            }
          }
          return { conflict: true, file: path };
        }
        saveFailure.clear();
      } catch (error) {
        saveFailure.fail(error);
      }
      return { conflict: false };
    },
  };
}

// ── layout cache ────────────────────────────────────────────────────────────

/** the shape of the on-disk workspace layout cache (`multiplex.json`) */
export interface LayoutCache {
  root: any;
  items: any[];
  viewStates: any;
  windowSize: { w: number; h: number } | null;
  windowFullscreen: boolean;
  contextSplit: boolean;
  contextWebSplit: boolean;
  tagsSeeded: boolean;
}

/**
 * defensively read a parsed `multiplex.json` blob into a LayoutCache. The only real
 * leniency is `contextSplit`: an old cache without it defaults false so the model
 * runs its one-time Context→ContextTree web-sibling fixup. A non-numeric
 * `windowSize` collapses to null (matches the old `typeof windowSize.w === 'number'`
 * guard)
 */
export function readCache(raw: any): LayoutCache {
  const windowSize = raw?.windowSize && typeof raw.windowSize.w === 'number'
                   ? { w: raw.windowSize.w, h: raw.windowSize.h }
                   : null;
  return {
    root: raw?.root ?? null,
    items: Array.isArray(raw?.items) ? raw.items : [],
    viewStates: raw?.viewStates ?? null,
    windowSize,
    windowFullscreen: raw?.windowFullscreen === true,
    contextSplit: raw?.contextSplit === true,
    // same leniency: an old cache without it defaults false so the model runs the
    // one-time ContextWeb -> attrs/fore/back split
    contextWebSplit: raw?.contextWebSplit === true,
    // ditto: absent flag → the model seeds a Tags tab after Outline
    tagsSeeded: raw?.tagsSeeded === true,
  };
}

/** the slice of the multiplex model the assembly needs */
export interface WorkspaceModel {
  snapshotLayout(): { root: any; items: any[]; contextSplit: boolean; contextWebSplit: boolean; tagsSeeded: boolean };
  applyLayout(snap: { root: any; items: any[]; contextSplit: boolean; contextWebSplit?: boolean; tagsSeeded?: boolean }): void;
  resetLayout(): void;
  getWindowSize(): { w: number; h: number } | null;
  setWindowSize(w: number, h: number): void;
  getWindowFullscreen(): boolean;
  setWindowFullscreen(fullscreen: boolean): void;
}

/** the view-state registry, as a seam (dump/restore its serialized blob) */
export interface ViewStatesAccess {
  dump(): any;
  restore(viewStates: any): void;
}

export interface WorkspacePersistence {
  load(): Promise<void>;
  save(): Promise<void>;
}

/** a multiplex item uuid (per-item view-state keys use these) */
const UUID_RE: RegExp = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * drop view states keyed by item uuids that are no longer in the layout — dead
 * ids pile up forever otherwise (boot's default-layout instances, closed tabs —
 * nothing calls removeViewState) plus the `'null'` key a destroy-save produced
 * when it read a live prop post-switch. NON-uuid keys (the editor's
 * `file:<name>` scroll states) are per-FILE, not per-item — they stay
 */
export function pruneOrphanStates(dumped: Record<string, any>, items: any[]): Record<string, any> {
  const live: Set<string> = new Set(items.map((it: any): string => it?.id));
  const pruned: Record<string, any> = {};
  for (const [id, state] of Object.entries(dumped ?? {})) {
    if (!live.has(id) && (UUID_RE.test(id) || id === 'null')) { continue; }
    pruned[id] = state;
  }
  return pruned;
}

export function createWorkspacePersistence(
  opts: {
    storage: LayoutStorage;
    model: WorkspaceModel;
    viewStates: ViewStatesAccess;
    /** tell the user the layout file changed outside the app and its version was loaded (the toast store's notify) */
    report: (title: string, detail: string) => void;
  },
): WorkspacePersistence {
  const { storage, model, viewStates, report } = opts;

  async function load(): Promise<void> {
    try {
      const raw = await storage.read();
      // No saved layout for this vault (new/never-opened vault). Reset to the
      // default layout — do NOT early-return, or the previous vault's tabs +
      // panes leak into this one (caudex re-scans, so graph/knowtree update, but
      // the layout would stay stale otherwise).
      if (!raw) {
        model.resetLayout();
        viewStates.restore({});   // clear per-view state (zoom/scroll) from the prior vault
        return;
      }
      const cache = readCache(raw);
      model.applyLayout({ root: cache.root, items: cache.items, contextSplit: cache.contextSplit, contextWebSplit: cache.contextWebSplit, tagsSeeded: cache.tagsSeeded });
      if (cache.viewStates) viewStates.restore(cache.viewStates);
      if (cache.windowSize) model.setWindowSize(cache.windowSize.w, cache.windowSize.h);
      model.setWindowFullscreen(cache.windowFullscreen);
    } catch (error) {
      wlog.warn('failed to load layout:', error);
    }
  }

  async function save(): Promise<void> {
    const layout = model.snapshotLayout();
    const cache: LayoutCache = {
      root: layout.root,
      items: layout.items,
      viewStates: pruneOrphanStates(viewStates.dump(), layout.items),
      windowSize: model.getWindowSize(),
      windowFullscreen: model.getWindowFullscreen(),
      contextSplit: layout.contextSplit,
      contextWebSplit: layout.contextWebSplit,
      tagsSeeded: layout.tagsSeeded,
    };
    const result: LayoutWrite = await storage.write(cache);
    if (result.conflict) {
      // the file on disk wins: it replaces the layout the app was about to save
      await load();
      report('multiplex.json changed outside the app', `${result.file}: loaded the file's version; the app's unsaved layout changes were not written`);
    }
  }

  return { load, save };
}
