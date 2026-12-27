/**
 * the Tauri watch fulfillment (watch/tauri-watch.ts) against the IPC counter: starting
 * a watch counts its Rust command and its listener, every fs-change batch Rust delivers
 * counts as one watch:event, and the stop counts its Rust command. A listener left
 * running from an earlier vault shows up as extra deliveries per batch
 */
import { describe, it, expect, vi } from 'vitest';

import type * as synthesis from '@wikibonsai/synth-core';
import type { Event, EventCallback, UnlistenFn } from '@tauri-apps/api/event';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(async (): Promise<undefined> => undefined) }));
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn() }));

import * as core from '@tauri-apps/api/core';
import * as event from '@tauri-apps/api/event';

import { IPC_WATCH_EVENT, ipcCounts, ipcCountsSince } from '$lib/host/ipc-count';
import type { IpcCounts } from '$lib/host/ipc-count';
import { tauriWatch } from '$lib/watch/tauri-watch';

type FsChange = { type: string; path: string }[];

/** the Rust side as a spec drives it: the registered handler, and the unlisten it hands back */
interface RustWatcher {
  deliver: (payload: FsChange) => void;
  unlisten: ReturnType<typeof vi.fn>;
}

function mockRustWatcher(): RustWatcher {
  const unlisten = vi.fn();
  let handler: EventCallback<FsChange> | undefined;
  vi.mocked(event.listen).mockImplementationOnce(
    async (_name: string, cb: EventCallback<unknown>): Promise<UnlistenFn> => {
      handler = cb as EventCallback<FsChange>;
      return unlisten as UnlistenFn;
    },
  );
  return {
    deliver: (payload: FsChange): void => {
      if (!handler) throw new Error('no fs-change listener registered');
      handler({ event: 'fs-change', id: 1, payload } as Event<FsChange>);
    },
    unlisten,
  };
}

describe('watch/tauri-watch counts at its Tauri bindings', () => {

  it('watch counts watch_dir and listen, each delivery counts one watch:event, stop counts unwatch_dir', async () => {
    const rust: RustWatcher = mockRustWatcher();
    const seen: synthesis.WatchEvent[][] = [];
    const before: IpcCounts = ipcCounts();
    const stop: () => void = await tauriWatch.watch('/vault', (events: synthesis.WatchEvent[]): void => { seen.push(events); });
    expect(core.invoke).toHaveBeenCalledWith('watch_dir', { path: '/vault' });
    expect(ipcCountsSince(before)).toEqual({ watch_dir: 1, listen: 1 });

    rust.deliver([{ type: 'modify', path: '/vault/a.md' }, { type: 'create', path: '/vault/b.md' }]);
    rust.deliver([{ type: 'remove', path: '/vault/a.md' }]);
    expect(ipcCountsSince(before)).toEqual({ watch_dir: 1, listen: 1, [IPC_WATCH_EVENT]: 2 });

    await stop();
    expect(rust.unlisten).toHaveBeenCalledOnce();
    expect(core.invoke).toHaveBeenCalledWith('unwatch_dir');
    expect(ipcCountsSince(before)).toEqual({ watch_dir: 1, listen: 1, [IPC_WATCH_EVENT]: 2, unwatch_dir: 1 });
  });

  it('a delivery reaches the callback as watch events, one per path in the batch', async () => {
    const rust: RustWatcher = mockRustWatcher();
    const seen: synthesis.WatchEvent[][] = [];
    await tauriWatch.watch('/vault', (events: synthesis.WatchEvent[]): void => { seen.push(events); });
    rust.deliver([{ type: 'modify', path: '/vault/a.md' }, { type: 'create', path: '/vault/b.md' }]);
    expect(seen).toEqual([[
      { type: 'modify', path: '/vault/a.md' },
      { type: 'create', path: '/vault/b.md' },
    ]]);
  });

});
