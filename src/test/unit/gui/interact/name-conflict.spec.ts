import { describe, it, expect, vi } from 'vitest';
import type { Mock } from 'vitest';
import {
  askNameConflict, createOverwrite, NAME_CONFLICT_DEFAULTS, resolveRenameConflict,
} from '$lib/gui/interact/name-conflict';
import type { ConflictConfirm, NameConflict } from '$lib/gui/interact/name-conflict';

const NOTE: NameConflict = { filename: 'keeper', existingUri: '/vault/dir/keeper.md' };
const CONFIG: NameConflict = { filename: 'a.toml', existingUri: '/vault/dir/a.toml' };
const MEDIA: NameConflict = { filename: 'pic.png', existingUri: '/vault/dir/pic.png' };
const FOLDER: NameConflict = { filename: 'archive', existingUri: '/vault/dir/archive', folder: true };

function asking(choice: string): { ask: Mock<ConflictConfirm['ask']> } {
  return { ask: vi.fn<ConflictConfirm['ask']>(async (): Promise<string> => choice) };
}

describe('askNameConflict', () => {

  it('offers the same four options, in order, whichever site asks', async () => {
    const confirm = asking('abort');
    await askNameConflict(confirm, NOTE);
    const req = confirm.ask.mock.calls[0][0];
    expect(req.actions.map((a: { label: string }): string => a.label))
      .toEqual(['Open existing', 'Pick another name', 'Overwrite', 'Abort']);
  });

  it('Pick another name is primary, Open existing is plain, Overwrite is red, a dismiss aborts', async () => {
    const confirm = asking('abort');
    await askNameConflict(confirm, NOTE);
    const req = confirm.ask.mock.calls[0][0];
    expect(req.actions[0].variant).toBeUndefined();
    expect(req.actions[1].variant).toBe('primary');
    expect(req.actions[2].variant).toBe('danger');
    expect(req.dismiss).toBe('abort');
  });

  it('never offers "don\'t ask again", and names the file Overwrite would remove', async () => {
    const confirm = asking('abort');
    await askNameConflict(confirm, NOTE);
    const req = confirm.ask.mock.calls[0][0];
    expect(req.remember).toBe(false);
    expect(req.message).toContain('/vault/dir/keeper.md');
  });

  it('answers the choice', async () => {
    expect(await askNameConflict(asking('overwrite'), NOTE)).toBe('overwrite');
  });

  it('failure: an unknown answer aborts, so nothing destructive can run', async () => {
    expect(await askNameConflict(asking(''), NOTE)).toBe('abort');
  });

  it('happy path: a folder conflict offers Pick another name, Overwrite and Abort, with Pick another name primary', async () => {
    const confirm = asking('abort');
    await askNameConflict(confirm, FOLDER);
    const req = confirm.ask.mock.calls[0][0];
    expect(req.actions.map((a: { label: string }): string => a.label)).toEqual(['Pick another name', 'Overwrite', 'Abort']);
    expect(req.actions[0].variant).toBe('primary');
    expect(req.actions[1].variant).toBe('danger');
    expect(req.dismiss).toBe('abort');
  });

  it('happy path: a folder conflict names a folder, and says Overwrite trashes everything in it', async () => {
    const confirm = asking('abort');
    await askNameConflict(confirm, FOLDER);
    expect(confirm.ask.mock.calls[0][0].message)
      .toBe('A folder named "archive" already exists at /vault/dir/archive. Overwrite moves that folder and everything in it to the trash.');
  });

  it('error: an Open existing answer to a folder conflict aborts, since the dialog never offered it', async () => {
    expect(await askNameConflict(asking('open'), FOLDER)).toBe('abort');
  });

});

describe('askNameConflict — the delete setting says what Overwrite does', () => {

  it('happy path: the trash setting says Overwrite moves the file to the trash', async () => {
    const confirm = { ...asking('abort'), delDest: (): 'trash' | 'rm' => 'trash' };
    await askNameConflict(confirm, NOTE);
    expect(confirm.ask.mock.calls[0][0].message)
      .toBe('A file named "keeper" already exists at /vault/dir/keeper.md. Overwrite moves that file to the trash.');
  });

  it('warning: the permanent setting says Overwrite deletes the file for good', async () => {
    const confirm = { ...asking('abort'), delDest: (): 'trash' | 'rm' => 'rm' };
    await askNameConflict(confirm, NOTE);
    expect(confirm.ask.mock.calls[0][0].message)
      .toBe('A file named "keeper" already exists at /vault/dir/keeper.md. Overwrite deletes that file permanently. This cannot be undone.');
  });

  it('warning: the permanent setting says Overwrite deletes a folder and everything in it for good', async () => {
    const confirm = { ...asking('abort'), delDest: (): 'trash' | 'rm' => 'rm' };
    await askNameConflict(confirm, FOLDER);
    expect(confirm.ask.mock.calls[0][0].message)
      .toBe('A folder named "archive" already exists at /vault/dir/archive. Overwrite deletes that folder and everything in it permanently. This cannot be undone.');
  });

  it('edge case: the setting is read at each ask, so a change applies at once', async () => {
    let dest: 'trash' | 'rm' = 'trash';
    const confirm = { ...asking('abort'), delDest: (): 'trash' | 'rm' => dest };
    await askNameConflict(confirm, NOTE);
    dest = 'rm';
    await askNameConflict(confirm, NOTE);
    expect(confirm.ask.mock.calls[0][0].message).toContain('to the trash.');
    expect(confirm.ask.mock.calls[1][0].message).toContain('permanently.');
  });

});

describe('askNameConflict — a default chosen in settings', () => {

  it.each(['open', 'alter', 'overwrite', 'abort'] as const)('"%s" answers without asking', async (choice) => {
    const confirm = { ...asking('abort'), nameConflictDefault: (): string => choice };
    expect(await askNameConflict(confirm, NOTE)).toBe(choice);
    expect(confirm.ask).not.toHaveBeenCalled();
  });

  it('edge case: the "open" default asks for a folder conflict, since a folder cannot open in the editor', async () => {
    const confirm = { ...asking('abort'), nameConflictDefault: (): string => 'open' };
    expect(await askNameConflict(confirm, FOLDER)).toBe('abort');
    expect(confirm.ask).toHaveBeenCalledOnce();
  });

  it('happy path: the "alter" default answers a folder conflict without asking', async () => {
    const confirm = { ...asking('abort'), nameConflictDefault: (): string => 'alter' };
    expect(await askNameConflict(confirm, FOLDER)).toBe('alter');
    expect(confirm.ask).not.toHaveBeenCalled();
  });

  it('"ask" asks', async () => {
    const confirm = { ...asking('open'), nameConflictDefault: (): string => 'ask' };
    expect(await askNameConflict(confirm, NOTE)).toBe('open');
    expect(confirm.ask).toHaveBeenCalledOnce();
  });

  it('failure: an unknown stored value asks, so a bad setting can never overwrite', async () => {
    const confirm = { ...asking('abort'), nameConflictDefault: (): string => 'nonsense' };
    expect(await askNameConflict(confirm, NOTE)).toBe('abort');
    expect(confirm.ask).toHaveBeenCalledOnce();
  });

  it('the settings list offers asking first, then the four options', () => {
    expect(NAME_CONFLICT_DEFAULTS.map((d: { value: string }): string => d.value))
      .toEqual(['ask', 'open', 'alter', 'overwrite', 'abort']);
  });

});

describe('createOverwrite', () => {

  type Delete = (target: string, opts: { expectUri?: string; as?: 'uri' }) => Promise<void>;
  type Fail = (title: string, error: unknown) => void;
  type Gone = (conflict: NameConflict) => void;

  function synth(): { cmd: { delete: Mock<Delete> } } {
    return { cmd: { delete: vi.fn<Delete>(async (): Promise<void> => undefined) } };
  }

  it('a note goes through the delete command, by name, only if the name is that file', async () => {
    const s = synth();
    expect(await createOverwrite(s, vi.fn<Fail>(), vi.fn<Gone>())(NOTE)).toBe(true);
    expect(s.cmd.delete.mock.calls).toEqual([['keeper', { expectUri: '/vault/dir/keeper.md' }]]);
  });

  it('media goes through the delete command, by name, only if the name is that file', async () => {
    const s = synth();
    expect(await createOverwrite(s, vi.fn<Fail>(), vi.fn<Gone>())(MEDIA)).toBe(true);
    expect(s.cmd.delete.mock.calls).toEqual([['pic.png', { expectUri: '/vault/dir/pic.png' }]]);
  });

  it('happy path: a note the caller addresses by uri goes through the delete command at that uri, whatever the name resolves to', async () => {
    const s = synth();
    expect(await createOverwrite(s, vi.fn<Fail>(), vi.fn<Gone>())(NOTE, { as: 'uri' })).toBe(true);
    expect(s.cmd.delete.mock.calls).toEqual([['/vault/dir/keeper.md', { as: 'uri' }]]);
  });

  it('happy path: media the caller addresses by uri goes through the delete command at that uri', async () => {
    const s = synth();
    expect(await createOverwrite(s, vi.fn<Fail>(), vi.fn<Gone>())(MEDIA, { as: 'uri' })).toBe(true);
    expect(s.cmd.delete.mock.calls).toEqual([['/vault/dir/pic.png', { as: 'uri' }]]);
  });

  it('happy path: a folder the caller addresses by uri still goes with everything in it', async () => {
    const s = synth();
    expect(await createOverwrite(s, vi.fn<Fail>(), vi.fn<Gone>())(FOLDER, { as: 'uri' })).toBe(true);
    expect(s.cmd.delete.mock.calls).toEqual([['/vault/dir/archive', { as: 'uri', recursive: true }]]);
  });

  it('a file with no name in the index goes through the delete command by its uri', async () => {
    const s = synth();
    expect(await createOverwrite(s, vi.fn<Fail>(), vi.fn<Gone>())(CONFIG)).toBe(true);
    expect(s.cmd.delete.mock.calls).toEqual([['/vault/dir/a.toml', { as: 'uri' }]]);
  });

  it('happy path: a folder goes through the delete command by its uri, with everything in it', async () => {
    const s = synth();
    expect(await createOverwrite(s, vi.fn<Fail>(), vi.fn<Gone>())(FOLDER)).toBe(true);
    expect(s.cmd.delete.mock.calls).toEqual([['/vault/dir/archive', { as: 'uri', recursive: true }]]);
  });

  // the occupant left the disk: its open tabs learn it the way a delete tells them
  it('happy path: a done overwrite reports the occupant gone, after the delete', async () => {
    const s = synth();
    const gone = vi.fn<Gone>((): void => { expect(s.cmd.delete).toHaveBeenCalledOnce(); });
    expect(await createOverwrite(s, vi.fn<Fail>(), gone)(NOTE, { as: 'uri' })).toBe(true);
    expect(gone.mock.calls).toEqual([[NOTE]]);
  });

  it('happy path: a done folder overwrite reports the folder gone', async () => {
    const gone = vi.fn<Gone>();
    expect(await createOverwrite(synth(), vi.fn<Fail>(), gone)(FOLDER, { as: 'uri' })).toBe(true);
    expect(gone.mock.calls).toEqual([[FOLDER]]);
  });

  it('failure: a failed overwrite reports nothing gone', async () => {
    const s = synth();
    const gone = vi.fn<Gone>();
    s.cmd.delete.mockRejectedValueOnce(new Error('no trash'));
    expect(await createOverwrite(s, vi.fn<Fail>(), gone)(NOTE, { as: 'uri' })).toBe(false);
    expect(gone).not.toHaveBeenCalled();
  });

  it('success tells the user nothing', async () => {
    const fail = vi.fn<Fail>();
    await createOverwrite(synth(), fail, vi.fn<Gone>())(NOTE);
    expect(fail).not.toHaveBeenCalled();
  });

  // every failure answers false AND reaches the user with the original message.
  it.each([
    ['the name resolving to another file', NOTE, 'delete: "keeper" resolves to /vault/keeper.md, not /vault/dir/keeper.md'],
    ['a failed delete', NOTE, 'no trash'],
    ['a failed media delete', MEDIA, 'EBUSY: resource busy'],
    ['a failed delete by uri', CONFIG, 'delete: no file at /vault/dir/a.toml'],
  ])('failure: %s answers false and tells the user why', async (_label: string, conflict: NameConflict, message: string) => {
    const s = synth();
    const fail = vi.fn<Fail>();
    s.cmd.delete.mockRejectedValueOnce(new Error(message));
    expect(await createOverwrite(s, fail, vi.fn<Gone>())(conflict)).toBe(false);
    expect(s.cmd.delete).toHaveBeenCalledTimes(1);
    expect(fail).toHaveBeenCalledOnce();
    expect(fail).toHaveBeenCalledWith(`Could not delete the existing "${conflict.filename}"`, expect.objectContaining({ message }));
  });

});

describe('resolveRenameConflict', () => {

  function ctx(choice: string): Parameters<typeof resolveRenameConflict>[1] {
    return {
      confirm: asking(choice),
      openExisting: vi.fn(async () => undefined),
      overwrite: vi.fn(async (): Promise<boolean> => true),
      applyRename: vi.fn(async () => undefined),
    };
  }

  it('open: opens the other file and cancels the rename', async () => {
    const c = ctx('open');
    expect(await resolveRenameConflict(NOTE, c)).toBe(false);
    expect(c.openExisting).toHaveBeenCalledWith(NOTE);
    expect(c.applyRename).not.toHaveBeenCalled();
  });

  it('alter: asks the caller to reopen the rename input', async () => {
    expect(await resolveRenameConflict(NOTE, ctx('alter'))).toBe('retry');
  });

  it('overwrite: removes the occupant, THEN renames', async () => {
    const c = ctx('overwrite');
    expect(await resolveRenameConflict(NOTE, c)).toBe(true);
    const overwrite = c.overwrite as ReturnType<typeof vi.fn>;
    const apply = c.applyRename as ReturnType<typeof vi.fn>;
    expect(overwrite.mock.invocationCallOrder[0]).toBeLessThan(apply.mock.invocationCallOrder[0]);
  });

  it('abort: touches nothing', async () => {
    const c = ctx('abort');
    expect(await resolveRenameConflict(NOTE, c)).toBe(false);
    expect(c.overwrite).not.toHaveBeenCalled();
    expect(c.applyRename).not.toHaveBeenCalled();
  });

  it('the abort SETTING answers "refused", so the caller can say why', async () => {
    const c = ctx('abort');
    c.confirm = { ...asking('abort'), nameConflictDefault: (): string => 'abort' };
    expect(await resolveRenameConflict(NOTE, c)).toBe('refused');
    expect(c.applyRename).not.toHaveBeenCalled();
  });

  it('failure: an overwrite that failed (and told the user) cancels the rename', async () => {
    const c = ctx('overwrite');
    (c.overwrite as ReturnType<typeof vi.fn>).mockResolvedValueOnce(false);
    expect(await resolveRenameConflict(NOTE, c)).toBe(false);
    expect(c.applyRename).not.toHaveBeenCalled();
  });

  it('failure: a rejecting overwrite rejects and never renames', async () => {
    const c = ctx('overwrite');
    (c.overwrite as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('no trash'));
    await expect(resolveRenameConflict(NOTE, c)).rejects.toThrow(/no trash/);
    expect(c.applyRename).not.toHaveBeenCalled();
  });

});
