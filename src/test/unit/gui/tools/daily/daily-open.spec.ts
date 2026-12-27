/**
 * the calendar button's action: open today's note (creating it first if needed) by filename;
 * a failure tells the user through `fail` (the toast stack) instead of only logging
 */
import { describe, it, expect, vi } from 'vitest';
import type { Mock } from 'vitest';
import type { kernel } from '@wikibonsai/synth-core';

import { openDaily } from '$lib/gui/tools/daily/daily';
import type { DailyOpenDeps } from '$lib/gui/tools/daily/daily';

interface Rig {
  deps: DailyOpenDeps;
  add: Mock<kernel.Cmds['add']>;
  open: Mock<(filename: string) => Promise<void>>;
  fail: Mock<(title: string, error: unknown) => void>;
}

function rig(
  add: Mock<kernel.Cmds['add']>,
  over: { existing?: string[]; configured?: string; vaultPath?: string } = {},
): Rig {
  const open: Mock<(filename: string) => Promise<void>> = vi.fn(async (): Promise<void> => {});
  const fail: Mock<(title: string, error: unknown) => void> = vi.fn();
  const deps: DailyOpenDeps = {
    note: {
      config: { docTypeOpts: (): Record<string, unknown> => ({ 'daily-note': { path: '/log/' } }) },
      cmd: { add },
      platform: { path: { join: async (...parts: string[]): Promise<string> => parts.join('/') } },
      vaultPath: (): string => over.vaultPath ?? '/vault',
      resolveUri: (filename: string): string | null => ((over.existing ?? []).includes(filename) ? `/vault/log/${filename}.md` : null),
      dailyDoctype: (): string | undefined => over.configured,
    },
    open,
    fail,
  };
  return { deps, add, open, fail };
}

/** 2026-08-10 in LOCAL time (month is 0-indexed) */
const TODAY: Date = new Date(2026, 7, 10);

/** an add that creates the note under the daily doctype */
function created(): Mock<kernel.Cmds['add']> {
  return vi.fn(async (name: string): Promise<kernel.CmdReturns<'add'>> => ({ name, uri: `/vault/log/${name}.md`, status: 'created' }));
}

describe('openDaily', () => {

  it('happy path: today\'s note is created and opened by filename', async () => {
    const r: Rig = rig(created());
    await openDaily(r.deps, TODAY);
    expect(r.add).toHaveBeenCalledWith('2026-08-10', { doctype: 'daily-note' });
    expect(r.open).toHaveBeenCalledWith('2026-08-10');
    expect(r.fail).not.toHaveBeenCalled();
  });

  it('edge case: an existing note opens without a create', async () => {
    const r: Rig = rig(created(), { existing: ['2026-08-10'] });
    await openDaily(r.deps, TODAY);
    expect(r.add).not.toHaveBeenCalled();
    expect(r.open).toHaveBeenCalledWith('2026-08-10');
    expect(r.fail).not.toHaveBeenCalled();
  });

  it('error: a rejected create tells the user with the original error and opens nothing', async () => {
    const error: Error = new Error('EACCES: permission denied');
    const r: Rig = rig(vi.fn(async (): Promise<kernel.CmdReturns<'add'>> => { throw error; }));
    await openDaily(r.deps, TODAY);
    expect(r.fail).toHaveBeenCalledWith('Could not open the daily note', error);
    expect(r.open).not.toHaveBeenCalled();
  });

  it('error: no open vault tells the user', async () => {
    const r: Rig = rig(created(), { vaultPath: '' });
    await openDaily(r.deps, TODAY);
    expect(r.fail).toHaveBeenCalledWith('Could not open the daily note', new Error('daily-note: no vault open'));
    expect(r.open).not.toHaveBeenCalled();
  });

  it('error: a configured doctype missing from t.doc.toml tells the user', async () => {
    const r: Rig = rig(created(), { configured: 'log' });
    await openDaily(r.deps, TODAY);
    expect(r.fail).toHaveBeenCalledWith('Could not open the daily note', new Error('daily-note: doctype "log" not found in t.doc.toml'));
    expect(r.add).not.toHaveBeenCalled();
    expect(r.open).not.toHaveBeenCalled();
  });

});
