/**
 * editor command surface — unit tests for the rename family behind
 * Editor.svelte. Locks the mapping from the rename-modal discriminant to the
 * catalog write commands (rename / rehead / retyperef) and that every mutation
 * routes through the injected cmd contract (never core internals)
 */
import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest';
import { kernel, AttrExistsError } from '@wikibonsai/synth-core';
import {
  createEditorCommands,
  type EditorCommands,
  type EditorCommandCmd,
  type EditorCommandConfirm,
} from '$lib/gui/tools/editor/commands';
import type { ConfirmAction, ConfirmRequest } from '$lib/gui/interact/confirm';

function mockCmd() {
  return {
    rename: vi.fn(async (_o: string, _n: string): Promise<{ changed: string[] }> => ({ changed: ['a.md', 'b.md'] })),
    rehead: vi.fn(async (_f: string, _o: string, _n: string): Promise<{ changed: string[] }> => ({ changed: ['c.md'] })),
    retype: vi.fn(async (_o: string, _n: string, _k: 'doc' | 'ref' | 'attr' | 'link', _opts?: { merge?: boolean }): Promise<{ changed: string[] }> => ({ changed: ['d.md', 'e.md'] })),
  } satisfies EditorCommandCmd & Record<string, unknown>;
}

/** the confirm dialog, answering `answer` (the 'merge' button unless a test says otherwise) */
function mockConfirm(answer: string = 'merge') {
  return {
    ask: vi.fn(async (_req: ConfirmRequest): Promise<string> => answer),
  } satisfies EditorCommandConfirm & Record<string, unknown>;
}

describe('editor commands — rename family', () => {

  let cmd: ReturnType<typeof mockCmd>;
  let confirm: ReturnType<typeof mockConfirm>;
  let fail: Mock<(title: string, error: unknown) => void>;
  let cmds: EditorCommands;

  beforeEach(() => {
    cmd = mockCmd();
    confirm = mockConfirm();
    fail = vi.fn<(title: string, error: unknown) => void>();
    cmds = createEditorCommands({ cmd, confirm, fail });
  });

  it('rename → cmd.rename, returns affected files', async () => {
    const changed = await cmds.rename('old', 'new');
    expect(cmd.rename).toHaveBeenCalledWith('old', 'new');
    expect(changed).toEqual(['a.md', 'b.md']);
  });

  it('rehead → cmd.rehead (the command wants the doc FIRST), unwraps changed', async () => {
    const changed = await cmds.rehead('Old H', 'New H', 'note.md');
    expect(cmd.rehead).toHaveBeenCalledWith('note.md', 'Old H', 'New H');
    expect(changed).toEqual(['c.md']);
  });

  it("retyperef → cmd.retype with the 'attr' kind (editor renames caml keys)", async () => {
    const changed = await cmds.retyperef('based-on', 'based-off');
    expect(cmd.retype).toHaveBeenCalledWith('based-on', 'based-off', kernel.TERM.MODEL.REF.ATTR);
    expect(changed).toEqual(['d.md', 'e.md']);
    expect(confirm.ask).not.toHaveBeenCalled();
  });

  describe('retyperef when the new key already exists (AttrExistsError)', () => {

    const exists: AttrExistsError = new AttrExistsError('based-on', 'based-off', ['/vault/a.md', '/vault/sub/b.md']);

    beforeEach(() => {
      cmd.retype.mockRejectedValueOnce(exists);
    });

    it('asks through the confirm dialog, naming each doc where the key exists by its basename', async () => {
      await cmds.retyperef('based-on', 'based-off');
      expect(confirm.ask).toHaveBeenCalledTimes(1);
      const req: ConfirmRequest = confirm.ask.mock.calls[0][0];
      expect(req.message).toBe(
        "attr 'based-off' already exists in the following docs:\n"
        + '- a.md\n'
        + '- b.md\n'
        + 'continue with rename anyway?',
      );
      expect(req.actions.map((a: ConfirmAction): string => a.value)).toEqual(['merge', 'cancel']);
    });

    it("never offers 'don't show again': a merge is a per-rename decision", async () => {
      await cmds.retyperef('based-on', 'based-off');
      const req: ConfirmRequest = confirm.ask.mock.calls[0][0];
      expect(req.remember).toBe(false);
      expect(req.dismiss).toBe('cancel');
    });

    it("'merge' retypes again with { merge: true } and returns the files that changed", async () => {
      const changed: string[] = await cmds.retyperef('based-on', 'based-off');
      expect(cmd.retype).toHaveBeenCalledTimes(2);
      expect(cmd.retype).toHaveBeenNthCalledWith(2, 'based-on', 'based-off', kernel.TERM.MODEL.REF.ATTR, { merge: true });
      expect(changed).toEqual(['d.md', 'e.md']);
    });

    it("'cancel' changes nothing: no second retype, and no files", async () => {
      confirm.ask.mockResolvedValueOnce('cancel');
      const changed: string[] = await cmds.retyperef('based-on', 'based-off');
      expect(cmd.retype).toHaveBeenCalledTimes(1);
      expect(changed).toEqual([]);
    });

    it("applyRename 'rename-attr' runs the same ask", async () => {
      const changed: string[] = await cmds.applyRename('rename-attr', 'based-on', 'based-off');
      expect(confirm.ask).toHaveBeenCalledTimes(1);
      expect(changed).toEqual(['d.md', 'e.md']);
    });

  });

  describe('applyRename — dispatch the modal discriminant', () => {

    it("'rename-file' → cmd.rename", async () => {
      await cmds.applyRename('rename-file', 'old', 'new');
      expect(cmd.rename).toHaveBeenCalledWith('old', 'new');
    });

    it("'rename-header' → cmd.rehead with the header filename", async () => {
      await cmds.applyRename('rename-header', 'Old', 'New', { headerFilename: 'note.md' });
      expect(cmd.rehead).toHaveBeenCalledWith('note.md', 'Old', 'New');
    });

    it("'rename-header' with NO filename rejects (the command requires the doc)", async () => {
      await expect(cmds.applyRename('rename-header', 'Old', 'New', { headerFilename: '' }))
        .rejects.toThrow(/needs the doc/);
      expect(cmd.rehead).not.toHaveBeenCalled();
    });

    it("'rename-attr' → cmd.retype (attr kind)", async () => {
      await cmds.applyRename('rename-attr', 'based-on', 'based-off');
      expect(cmd.retype).toHaveBeenCalledWith('based-on', 'based-off', kernel.TERM.MODEL.REF.ATTR);
    });

    it('returns the affected-files plan from the dispatched command', async () => {
      const changed = await cmds.applyRename('rename-attr', 'x', 'y');
      expect(changed).toEqual(['d.md', 'e.md']);
    });

  });

  describe('confirmRename — the rename modal\'s confirm', () => {

    it('runs the dispatched rename and tells the user nothing', async () => {
      await expect(cmds.confirmRename('rename-file', 'old', 'new')).resolves.toBeUndefined();
      expect(cmd.rename).toHaveBeenCalledWith('old', 'new');
      expect(fail).not.toHaveBeenCalled();
    });

    it('a cancelled attr merge changes nothing and tells the user nothing', async () => {
      confirm = mockConfirm('cancel');
      cmds = createEditorCommands({ cmd, confirm, fail });
      cmd.retype.mockRejectedValueOnce(new AttrExistsError('based-on', 'based-off', ['/vault/a.md']));
      await expect(cmds.confirmRename('rename-attr', 'based-on', 'based-off')).resolves.toBeUndefined();
      expect(cmd.retype).toHaveBeenCalledTimes(1);
      expect(fail).not.toHaveBeenCalled();
    });

  });

});
