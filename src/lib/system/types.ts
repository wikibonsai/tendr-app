/**
 * platform surface — the app-side I/O ports host/ implements. The FILE-tier port
 * shapes (FsAdapter, PathAdapter, FileEntry, FileStat, the options bags) are
 * synth-core's ports (ONE contract; synth-core cores consume them directly) —
 * re-exported here, with the app's one extension (listDirEntries). App-only
 * surfaces (dialogs, shell, the vault registry, the window, watch) compose with them into the full PlatformAdapter.
 * The core-assembly env (IoPlatform, CoreEnv, ParseBackend) is in system/env.ts
 */

import type * as synthesis from '@wikibonsai/synth-core';

import type { WatchBackend } from '$lib/watch';

// ── file / fs / path (the FILE tier: on-disk entity + os metadata — TERMS §File) ──
// the canonical shapes live in synth-core/src/ports.ts; host/ (tauri.ts, test mock)
// implements them.
export type {
  FileEntry,
  FileStat,
  ReadDirOptions,
  CreateDirOptions,
  RemoveDirOptions,
  WriteOpts,
  ScanOpts,
  VaultScan,
  PathAdapter,
} from '@wikibonsai/synth-core';

/**
 * synth-core's fs port + the app's one-IPC recursive walk (plugin-fs readDir is shallow),
 * which builds the file tree without a round-trip per directory
 */
export interface FsAdapter extends synthesis.FsAdapter {
  listDirEntries(rootPath: string): Promise<synthesis.FileEntry[]>;
}

// dialog

export interface ConfirmOptions {
  title?: string;
  type?: 'info' | 'warning' | 'error';
  okLabel?: string;
  cancelLabel?: string;
}

export interface SaveDialogOptions {
  title?: string;
  defaultPath?: string;
}

/** no folder picker: a folder picked in the webview would widen its own fs scope (see VaultRegistryAdapter) */
export interface DialogAdapter {
  confirm(message: string, options?: ConfirmOptions): Promise<boolean>;
  save(options?: SaveDialogOptions): Promise<string | null>;
}

// vault registry

/**
 * a listed vault; `error` says why it cannot open now (not granted this session, or its folder
 * or `.tendr` marker is missing), null when it can
 */
export interface VaultInfo {
  path: string;
  name: string;
  error: string | null;
}

/** what the host finds at a new vault's folder inside the picked location */
export interface VaultTarget {
  exists: boolean;
  nonEmpty: boolean;
  /** the folder holds the .tendr marker */
  isVault: boolean;
}

/**
 * the vault list the host owns. Only a folder picked in the host's own folder dialog
 * joins it, so the webview never names a path to add; the host grants each listed
 * vault to the webview's fs scope, and nothing else
 */
export interface VaultRegistryAdapter {
  /** each listing looks at every vault on disk, so a missing folder or marker shows; it creates nothing */
  list(): Promise<VaultInfo[]>;
  /** the host opens its folder dialog and lists the pick; null when the user cancels */
  pick(): Promise<VaultInfo | null>;
  /** the host opens its folder dialog for a new vault's location; null when the user cancels */
  pickLocation(): Promise<string | null>;
  /** what is at the folder `name` inside the last picked location, which the webview cannot read */
  probeInLocation(name: string): Promise<VaultTarget>;
  /** list the folder `name` inside the last picked location */
  addInLocation(name: string): Promise<VaultInfo>;
  remove(path: string): Promise<void>;
  rename(path: string, name: string): Promise<void>;
}

// shell

/** what openExternal may open beyond its fixed allowlist (the Links settings) */
export interface ExternalLinkPolicy {
  /** refuse plain http links; https and mailto still open */
  httpsOnly: boolean;
}

export interface ShellAdapter {
  /**
   * show a LOCAL path, selected, in the OS file manager (Finder, File Explorer, or the
   * Linux desktop's file manager)
   */
  reveal(path: string): Promise<void>;
  /**
   * open a web or mail link (http, https, mailto) in the OS default handler; any other
   * target rejects, naming it
   */
  openExternal(url: string, policy: ExternalLinkPolicy): Promise<void>;
}

// window

/** the host's close request; preventDefault holds the window open until the handler destroys it */
export interface CloseRequest {
  preventDefault(): void;
}

/** the app window's events and its one command; each subscription resolves to its unlisten */
export interface WindowAdapter {
  /** `focused` is true when the window gains focus and false when it loses it */
  onFocusChanged(handler: (focused: boolean) => void): Promise<() => void>;
  /** the host raises one request before the window closes; the handler can hold it with preventDefault */
  onCloseRequested(handler: (request: CloseRequest) => Promise<void>): Promise<() => void>;
  /** close the window at once, raising no further close request */
  destroy(): Promise<void>;
}

// combined — the full platform surface host/ fulfills. `watch` is the app's
// file-watch subscription port (WatchBackend, $lib/watch); the domain never
// subscribes, it only reacts to the WatchEvents the subscription produces.

export interface PlatformAdapter {
  fs: FsAdapter;
  path: synthesis.PathAdapter;
  dialog: DialogAdapter;
  shell: ShellAdapter;
  vaults: VaultRegistryAdapter;
  window: WindowAdapter;
  watch?: WatchBackend;
}

/**
 * the host's IPC counter as the core reads it: a call marks the start of an op, and the
 * function it returns prints the calls made since then as one perf note
 * (`ipc {write_text_path: 300, rename_path: 1}`). host/ipc-count.ts implements it
 */
export type IpcCountsReader = () => () => string;
