import type { StandingFailure } from '$lib/gui/interact/toast';
import type { PlatformAdapter } from '$lib/system/types';
import type { Writable } from 'svelte/store';
import { get, writable } from 'svelte/store';

import { twine } from '@wikibonsai/synth-core';

import { CONFIG_DIR } from '$lib/const';
import type { StateFiles, StateFileSave } from '$lib/gui/state/state-files';
import { readLocalStorage } from '$lib/system/local-storage';
import { log } from '$lib/system/logger';

const setlog = log.scope('settings');


const DEFAULT_SEARCH: SearchSettings = {
  filenameBoost: 3,
  bodyBoost: 2,
  metadataBoost: 0.5,
  fuzzy: 0.2,
  maxResults: 100,
};

/** ensure settings.search exists with defaults for any missing fields */
function withSearchDefaults(state: Settings): Settings {
  return {
    ...state,
    search: { ...DEFAULT_SEARCH, ...state.search },
  };
}

/** one-time migrations for renamed setting keys, applied on load */
function withMigrations(state: Settings): Settings {
  const next = { ...state } as Settings & { tronRunner?: boolean };
  // `tronRunner` → `focusRunner` (renamed): carry a saved preference forward.
  if (next.tronRunner !== undefined && next.focusRunner === undefined) {
    next.focusRunner = next.tronRunner;
    delete next.tronRunner;
  }
  return next;
}

type Shape = 'list' | 'map';

/** the saved settings a reader walks as a list or a map */
const SHAPES: Record<string, Shape> = {
  activityBar: 'list',
  hotkeys: 'map',
  search: 'map',
  wikilinks: 'map',
  webLinks: 'map',
  views: 'map',
  dailyNote: 'map',
  confirmPrompts: 'map',
  confirmChoices: 'map',
};

/** how a saved value reads: a list, a map, null, or its typeof */
function shapeOf(value: unknown): string {
  if (Array.isArray(value)) return 'list';
  if (value === null) return 'null';
  return typeof value === 'object' ? 'map' : typeof value;
}

/**
 * the saved settings less any list or map saved in another shape, as another build of
 * the app can write one, so its reader falls back to the default instead of throwing on
 * every settings change; `dropped` says why each key went
 */
function withReadableShapes(saved: Settings): { kept: Settings; dropped: string[] } {
  const dropped: string[] = [];
  const kept: Settings = Object.fromEntries(Object.entries(saved).filter(([key, value]: [string, unknown]): boolean => {
    const shape: Shape | undefined = SHAPES[key];
    const found: string = shapeOf(value);
    if (shape === undefined || found === shape) return true;
    dropped.push(`"${key}" was saved as ${found === 'null' ? 'null' : `a ${found}`}, not a ${shape}`);
    return false;
  })) as Settings;
  return { kept, dropped };
}

export function createSettingsStore(
  platform: PlatformAdapter,
  saveFailure: StandingFailure,
  /** tell the user a load reset some saved settings, and why */
  reportLoad: (title: string, error: unknown) => void,
  /** tell the user settings.json changed outside the app and its version was loaded: a notice, not a failure */
  notify: (title: string, detail: string) => void,
  /** settings.json reads and writes go through the state-file keeper, so a save reports an outside edit as a conflict instead of overwriting it */
  files: StateFiles,
) {

  // Obsidian-style: reopen the last vault on launch. The chosen vault path is
  // persisted globally (localStorage, written by the vault switch) because
  // settings.json lives *inside* a vault and so can't say which vault to open.
  // Empty when no vault has been opened yet (or during SSR/prerender, where
  // localStorage is unavailable) → the app falls through to the vault manager.
  const initialPath: string = readLocalStorage('lastVault') ?? '';

  // store stuff
  const store: Writable<Settings> = writable<Settings>((initialPath ? { path: initialPath } : {}) as Settings);
  const { subscribe, set, update } = store;

  // json

  // text the app cannot load is never written over: the keeper forgets it so the next save
  // is a conflict, and the error names the file and why, for the user
  function unparsed(settingsFilePath: string, error: unknown): Error {
    files.forget(settingsFilePath);
    return new Error(`${settingsFilePath} does not parse (${twine.errMsg(error)}); settings are not saved until the file parses`);
  }

  /**
   * load <configPath>/settings.json over the runtime state. The runtime state stands when
   * there is no file, when it cannot be read, and when its text does not parse; the last
   * tells the user through the save failure, as the file is not written over until it parses
   */
  async function load(configPath: string): Promise<void> {
    const settingsFilePath: string = await platform.path.join(configPath, 'settings.json');
    let fileContent: string | null;
    try {
      fileContent = await files.read(settingsFilePath);
    } catch (error) {
      setlog.warn('failed to load from file:', error);
      return;
    }
    // no settings.json yet (first open of this vault): the runtime state stands
    if (fileContent === null) return;
    let saved: Settings;
    try {
      saved = JSON.parse(fileContent);
    } catch (error) {
      saveFailure.fail(unparsed(settingsFilePath, error));
      return;
    }
    const { kept, dropped }: { kept: Settings; dropped: string[] } = withReadableShapes(saved);

    // the OPEN vault's path is authoritative at runtime (from the vault picker /
    // localStorage) — keep it if the loaded file doesn't carry one, so a settings.json
    // without a path (or a blank one) can't drop the path and strand the vault load.
    update(state => withSearchDefaults(withMigrations({
      ...kept,
      path: state.path || kept.path,
    })));
    if (dropped.length > 0) {
      reportLoad('Some saved settings were reset', new Error(`${settingsFilePath}: ${dropped.join('; ')}`));
    }
  }

  /**
   * write the current state to <configPath>/settings.json; a failed write rejects. A file
   * that changed outside the app since the app last read or wrote it is loaded in place of
   * the write, and the user is told; one whose text does not parse is a failed write
   */
  async function save(configPath: string): Promise<void> {
    const settingsFilePath: string = await platform.path.join(configPath, 'settings.json');
    const result: StateFileSave = await files.save(settingsFilePath, JSON.stringify(get(store), null, 2));
    if (result.conflict) {
      // the disk's settings replace the app's only when they load
      if (result.disk !== null) {
        try {
          JSON.parse(result.disk);
        } catch (error) {
          throw unparsed(settingsFilePath, error);
        }
      }
      await load(configPath);
      notify('settings.json changed outside the app', `${settingsFilePath}: loaded the file's version; the app's unsaved settings changes were not written`);
    }
  }

  /**
   * write to <configPath>/settings.json; a failure tells the user but never throws, so
   * the close path's other saves still run
   */
  async function persistTo(configPath: string): Promise<void> {
    try {
      await save(configPath);
      saveFailure.clear();
    } catch (e) {
      saveFailure.fail(e);
    }
  }

  /**
   * best-effort crash-survival write to the open vault: the change already applies in
   * memory and the close path saves again, so a failure tells the user but never throws
   */
  async function persist(): Promise<void> {
    const path: string = get(store).path || '';
    if (!path) return;
    await persistTo(await platform.path.join(path, CONFIG_DIR));
  }

  return {
    set,
    subscribe,
    load,
    save,
    persistTo,
    persist,
  };
}

// Instance created by store/index.ts — do not instantiate here
