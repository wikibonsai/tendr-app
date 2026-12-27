/**
 * wizard `jot <text>`: running the line. The capture is `cmd.jot`; a success closes the
 * palette and opens the note when the files setting says so; a failure keeps the palette
 * open and tells the user through `fail` (the toast stack)
 */
import { describe, it, expect, vi } from 'vitest';
import type { Mock } from 'vitest';
import type { kernel } from '@wikibonsai/synth-core';

import { runJot } from '$lib/gui/wizard/jot';
import type { JotRunDeps } from '$lib/gui/wizard/jot';

interface Rig {
  deps: JotRunDeps;
  jot: Mock<kernel.Cmds['jot']>;
  close: Mock<() => void>;
  open: Mock<(filename: string) => Promise<void>>;
  fail: Mock<(title: string, error: unknown) => void>;
}

function rig(
  jot: Mock<kernel.Cmds['jot']>,
  over: { autoOpen?: boolean; dailyTarget?: () => { doctype?: string; name?: string } } = {},
): Rig {
  const close: Mock<() => void> = vi.fn();
  const open: Mock<(filename: string) => Promise<void>> = vi.fn(async (): Promise<void> => {});
  const fail: Mock<(title: string, error: unknown) => void> = vi.fn();
  const deps: JotRunDeps = {
    args: {
      exists: (): boolean => false,
      target: (): string => (over.dailyTarget ? 'daily-note' : 'inbox'),
      dailyTarget: over.dailyTarget ?? ((): { doctype?: string; name?: string } => ({})),
    },
    cmd: { jot },
    close,
    autoOpen: (): boolean => over.autoOpen ?? true,
    open,
    fail,
  };
  return { deps, jot, close, open, fail };
}

/** a capture that lands in the inbox */
function landed(): Mock<kernel.Cmds['jot']> {
  return vi.fn(async (): Promise<kernel.CmdReturns<'jot'>> => ({ uri: '/vault/inbox.md', created: false }));
}

describe('runJot', () => {

  it('happy path: a jot lands, the palette closes and the note opens by filename', async () => {
    const r: Rig = rig(landed());
    await runJot(r.deps, 'buy milk');
    expect(r.jot).toHaveBeenCalledWith('buy milk');
    expect(r.close).toHaveBeenCalledTimes(1);
    expect(r.open).toHaveBeenCalledWith('inbox');
    expect(r.fail).not.toHaveBeenCalled();
  });

  it('edge case: with the auto-open setting off the palette closes and nothing opens', async () => {
    const r: Rig = rig(landed(), { autoOpen: false });
    await runJot(r.deps, 'buy milk');
    expect(r.close).toHaveBeenCalledTimes(1);
    expect(r.open).not.toHaveBeenCalled();
    expect(r.fail).not.toHaveBeenCalled();
  });

  it('error: a rejected capture tells the user with the original error and keeps the palette open', async () => {
    const error: Error = new Error('no doctype "nope"');
    const r: Rig = rig(vi.fn(async (): Promise<kernel.CmdReturns<'jot'>> => { throw error; }));
    await runJot(r.deps, 'buy milk');
    expect(r.fail).toHaveBeenCalledWith('Could not save the jot', error);
    expect(r.close).not.toHaveBeenCalled();
    expect(r.open).not.toHaveBeenCalled();
  });

  it('error: a misconfigured daily catch-all tells the user before any capture runs', async () => {
    const error: Error = new Error('daily-note: doctype "log" not found in t.doc.toml');
    const r: Rig = rig(landed(), { dailyTarget: (): { doctype?: string; name?: string } => { throw error; } });
    await runJot(r.deps, 'buy milk');
    expect(r.fail).toHaveBeenCalledWith('Could not save the jot', error);
    expect(r.jot).not.toHaveBeenCalled();
    expect(r.close).not.toHaveBeenCalled();
  });

});
