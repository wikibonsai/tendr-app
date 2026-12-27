/**
 * system/ — the app-side I/O ports (types.ts: the platform surface host/ implements;
 * env.ts: the core-assembly env injected into synth-core's compose) and
 * cross-platform runtime services (worker/: off-thread parsing). The concrete ADAPTERS +
 * selector live in host/. (File watching lives Rust-side; see src-tauri.)
 */

export type {
  PlatformAdapter,
  DialogAdapter,
  ShellAdapter,
  ConfirmOptions,
  SaveDialogOptions,
  VaultInfo,
  VaultRegistryAdapter,
  // fs / path platform ports + FILE-tier shapes (moved from kernel-contract/ports.ts)
  FsAdapter,
  PathAdapter,
  FileEntry,
  FileStat,
  CreateDirOptions,
  RemoveDirOptions,
  ScanOpts,
  VaultScan,
} from './types';

// core-assembly env the app injects into synth-core's compose
export type {
  ParseBackend,
  IoPlatform,
  CoreEnv,
} from './env';
