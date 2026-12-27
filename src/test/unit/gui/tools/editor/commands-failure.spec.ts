/**
 * editor command surface — failure tier (commands.spec.ts covers the success
 * mapping). Locks that a failing command REJECTS through to the caller with
 * its original message (fail-fast: no swallowing at this seam) and that an
 * unknown rename-modal discriminant throws the exhaustiveness error
 */
import { describe, it, expect, beforeEach, vi, type Mock } from 'vitest';
import { AttrExistsError } from '@wikibonsai/synth-core';
import {
  createEditorCommands,
  type EditorCommands,
  type EditorCommandCmd,
  type EditorCommandConfirm,
  type RenameKind,
} from '$lib/gui/tools/editor/commands';

function rejectingCmd(): EditorCommandCmd & Record<string, ReturnType<typeof vi.fn>> {
  return {
    rename: vi.fn(async (): Promise<{ changed: string[] }> => { throw new Error('rename failed: disk full'); }),
    rehead: vi.fn(async (): Promise<{ changed: string[] }> => { throw new Error('rehead failed: parse error'); }),
    retype: vi.fn(async (): Promise<{ changed: string[] }> => { throw new Error('retyperef failed: readonly vault'); }),
  };
}

/** a confirm dialog that answers 'merge', unless a test makes it reject */
function mergingConfirm(): EditorCommandConfirm & Record<string, ReturnType<typeof vi.fn>> {
  return { ask: vi.fn(async (): Promise<string> => 'merge') };
}

describe('editor commands — failure tier', () => {

  let cmd: ReturnType<typeof rejectingCmd>;
  let confirm: ReturnType<typeof mergingConfirm>;
  let fail: Mock<(title: string, error: unknown) => void>;
  let cmds: EditorCommands;

  beforeEach(() => {
    cmd = rejectingCmd();
    confirm = mergingConfirm();
    fail = vi.fn<(title: string, error: unknown) => void>();
    cmds = createEditorCommands({ cmd, confirm, fail });
  });

  it('rename rejection surfaces with the original message', async () => {
    await expect(cmds.rename('a', 'b')).rejects.toThrow('rename failed: disk full');
  });

  it('rehead rejection surfaces with the original message', async () => {
    await expect(cmds.rehead('H1', 'H2', 'note.md')).rejects.toThrow('rehead failed: parse error');
  });

  it('retyperef rejection surfaces with the original message', async () => {
    await expect(cmds.retyperef('k1', 'k2')).rejects.toThrow('retyperef failed: readonly vault');
  });

  it('a retype failure that is not AttrExistsError never asks: it rejects untouched', async () => {
    await expect(cmds.retyperef('k1', 'k2')).rejects.toThrow('retyperef failed: readonly vault');
    expect(confirm.ask).not.toHaveBeenCalled();
    expect(cmd.retype).toHaveBeenCalledTimes(1);
  });

  describe('retyperef when the new key already exists (AttrExistsError)', () => {

    const exists: AttrExistsError = new AttrExistsError('k1', 'k2', ['/vault/a.md']);

    it('a failing merge retype rejects with its original message', async () => {
      vi.mocked(cmd.retype)
        .mockRejectedValueOnce(exists)
        .mockRejectedValueOnce(new Error('retype merge failed: readonly vault'));
      await expect(cmds.retyperef('k1', 'k2')).rejects.toThrow('retype merge failed: readonly vault');
      expect(cmd.retype).toHaveBeenCalledTimes(2);
    });

    it('a failing confirm dialog rejects with its original message and never retypes again', async () => {
      vi.mocked(cmd.retype).mockRejectedValueOnce(exists);
      vi.mocked(confirm.ask).mockRejectedValueOnce(new Error('confirm host unmounted'));
      await expect(cmds.retyperef('k1', 'k2')).rejects.toThrow('confirm host unmounted');
      expect(cmd.retype).toHaveBeenCalledTimes(1);
    });

  });

  it('applyRename passes each command failure through untouched', async () => {
    await expect(cmds.applyRename('rename-file', 'a', 'b')).rejects.toThrow('rename failed: disk full');
    await expect(cmds.applyRename('rename-header', 'H1', 'H2', { headerFilename: 'n.md' })).rejects.toThrow('rehead failed: parse error');
    await expect(cmds.applyRename('rename-attr', 'k1', 'k2')).rejects.toThrow('retyperef failed: readonly vault');
  });

  it('applyRename with no filename REJECTS before calling the command (rehead requires the doc)', async () => {
    await expect(cmds.applyRename('rename-header', 'H1', 'H2')).rejects.toThrow(/needs the doc/);
    expect(cmd.rehead).not.toHaveBeenCalled();
  });

  it('an unknown rename kind throws SYNCHRONOUSLY (exhaustiveness guard, pinned)', () => {
    // pins current behavior: the default branch throws before any promise exists,
    // so callers see a sync throw, not a rejection.
    expect(() => cmds.applyRename('rename-bogus' as RenameKind, 'a', 'b'))
      .toThrow('unknown rename kind: rename-bogus');
  });

  // the rename modal's onconfirm has no caller to reject to: confirmRename tells the user
  // instead, so a failed rename is a toast, not an unhandled rejection in the console
  describe('confirmRename — a failing rename reaches the user', () => {

    /** confirmRename resolves, and the user hears once: the old value, then the original error */
    const testToldOnce = (
      kind: RenameKind,
      oldValue: string,
      message: string | RegExp,
      opts?: { headerFilename?: string },
    ) => async (): Promise<void> => {
      await expect(cmds.confirmRename(kind, oldValue, 'new', opts)).resolves.toBeUndefined();
      expect(fail).toHaveBeenCalledTimes(1);
      const [title, error]: [string, Error] = fail.mock.calls[0] as [string, Error];
      expect(title).toBe(`Could not rename "${oldValue}"`);
      expect(error.message).toMatch(message);
    };

    it('a failing file rename', testToldOnce('rename-file', 'a', 'rename failed: disk full'));

    it('a failing header rename', testToldOnce('rename-header', 'H1', 'rehead failed: parse error', { headerFilename: 'n.md' }));

    it('a failing attr rename', testToldOnce('rename-attr', 'k1', 'retyperef failed: readonly vault'));

    it('a header rename with no filename', testToldOnce('rename-header', 'H1', /needs the doc/));

    it('an unknown rename kind (its sync throw is told, not thrown)', testToldOnce('rename-bogus' as RenameKind, 'a', 'unknown rename kind: rename-bogus'));

    it('a failing merge confirm', async () => {
      vi.mocked(cmd.retype).mockRejectedValueOnce(new AttrExistsError('k1', 'k2', ['/vault/a.md']));
      vi.mocked(confirm.ask).mockRejectedValueOnce(new Error('confirm host unmounted'));
      await testToldOnce('rename-attr', 'k1', 'confirm host unmounted')();
      expect(cmd.retype).toHaveBeenCalledTimes(1);
    });

  });

});
