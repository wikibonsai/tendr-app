import { describe, it, expect, vi } from 'vitest';
import { confirmCloseDeleted, saveTab, type CloseGuardDoc, type CloseGuardDocs, type CloseGuardPlatform, type CloseGuardConfirm, type CloseGuardVault } from '$lib/gui/close-tab';
import { logged } from '../fixtures/logged';

function makePlatform(over: { exists?: boolean; existsRejects?: Error; save?: string | null } = {}): CloseGuardPlatform {
  return {
    fs: {
      exists: vi.fn(async () => {
        if (over.existsRejects) throw over.existsRejects;
        return over.exists ?? true;
      }),
      writeTextFile: vi.fn(async () => {}),
    },
    dialog: {
      save: vi.fn(async () => (over.save === undefined ? null : over.save)),
    },
  };
}

/** the open vault at /v ('' = none open); create can refuse */
function makeVault(over: { root?: string; createRejects?: Error } = {}): CloseGuardVault {
  return {
    root: over.root ?? '/v',
    create: vi.fn(async () => {
      if (over.createRejects) throw over.createRejects;
    }),
  };
}

/** confirm mock that always answers `choice` (default 'close') */
function makeConfirm(choice: string = 'close'): CloseGuardConfirm {
  return { ask: vi.fn(async () => choice) };
}

/** the documents store as the guards read it: `doc` behind every tab, save and discard spied */
function makeDocs(doc: CloseGuardDoc | undefined): CloseGuardDocs {
  return {
    doc: (): CloseGuardDoc | undefined => doc,
    autoSave: (): boolean => false,
    save: vi.fn(async (): Promise<void> => {}),
    discard: vi.fn(),
    copySaved: vi.fn(),
  };
}

describe('confirmCloseDeleted', () => {

  it('proceeds without prompting when there is no doc', async () => {
    const confirm = makeConfirm();
    expect(await confirmCloseDeleted(undefined, confirm, makePlatform(), makeVault())).toBe(true);
    expect(confirm.ask).not.toHaveBeenCalled();
  });

  it('proceeds without prompting when the file still exists on disk', async () => {
    const confirm = makeConfirm();
    expect(await confirmCloseDeleted({ filename: 'a', path: '/v/a.md' }, confirm, makePlatform({ exists: true }), makeVault())).toBe(true);
    expect(confirm.ask).not.toHaveBeenCalled();
  });

  it('asks via the in-app confirm (type deleted-close) when the doc is flagged deleted', async () => {
    const confirm = makeConfirm('close');
    await confirmCloseDeleted({ filename: 'a', path: '/v/a.md', isDeleted: true }, confirm, makePlatform(), makeVault());
    expect(confirm.ask).toHaveBeenCalledOnce();
    expect((confirm.ask as ReturnType<typeof vi.fn>).mock.calls[0][0].type).toBe('deleted-close');
  });

  it('asks when the path no longer exists on disk (even if not flagged)', async () => {
    const confirm = makeConfirm('close');
    await confirmCloseDeleted({ filename: 'a', path: '/v/a.md' }, confirm, makePlatform({ exists: false }), makeVault());
    expect(confirm.ask).toHaveBeenCalledOnce();
  });

  it('failure: a rejected exists() is reported and treated as gone (asks)', async () => {
    const confirm = makeConfirm('close');
    const platform = makePlatform({ existsRejects: new Error('EACCES') });
    expect(await confirmCloseDeleted({ filename: 'a', path: '/v/a.md' }, confirm, platform, makeVault())).toBe(true);
    expect(confirm.ask).toHaveBeenCalledOnce();
    expect(logged('warn')).toContainEqual(expect.objectContaining({
      tag: '[close]', args: [expect.stringContaining("exists check failed for '/v/a.md'"), expect.any(Error)],
    }));
  });

  it('writes the copy when the user picks Save-As and a path outside the vault', async () => {
    const confirm = makeConfirm('save');
    const platform = makePlatform({ save: '/elsewhere/copy.md' });
    const vault = makeVault();
    const ok = await confirmCloseDeleted({ filename: 'a', isDeleted: true, mkdn: 'body' }, confirm, platform, vault);
    expect(ok).toBe(true);
    expect(platform.fs.writeTextFile).toHaveBeenCalledWith('/elsewhere/copy.md', 'body');
    expect(vault.create).not.toHaveBeenCalled();
  });

  it('creates a copy inside the vault through file ops, never a plain write', async () => {
    const confirm = makeConfirm('save');
    const platform = makePlatform({ save: '/v/copy.md' });
    const vault = makeVault();
    const ok = await confirmCloseDeleted({ filename: 'a', isDeleted: true, mkdn: 'body' }, confirm, platform, vault);
    expect(ok).toBe(true);
    expect(vault.create).toHaveBeenCalledWith('/v/copy.md', { content: 'body' });
    expect(platform.fs.writeTextFile).not.toHaveBeenCalled();
  });

  it('edge: with no vault open, a copy is a plain write', async () => {
    const confirm = makeConfirm('save');
    const platform = makePlatform({ save: '/v/copy.md' });
    const vault = makeVault({ root: '' });
    await confirmCloseDeleted({ filename: 'a', isDeleted: true, mkdn: 'body' }, confirm, platform, vault);
    expect(platform.fs.writeTextFile).toHaveBeenCalledWith('/v/copy.md', 'body');
    expect(vault.create).not.toHaveBeenCalled();
  });

  it('failure: a refused create rejects with its message, and nothing is written plain', async () => {
    const confirm = makeConfirm('save');
    const platform = makePlatform({ save: '/v/taken.md' });
    const vault = makeVault({ createRejects: new Error('"taken" already exists') });
    await expect(confirmCloseDeleted({ filename: 'a', isDeleted: true, mkdn: 'body' }, confirm, platform, vault))
      .rejects.toThrow('already exists');
    expect(platform.fs.writeTextFile).not.toHaveBeenCalled();
  });

  it('aborts the close when the user picks Save-As then cancels the picker', async () => {
    const confirm = makeConfirm('save');
    const platform = makePlatform({ save: null });
    const ok = await confirmCloseDeleted({ filename: 'a', isDeleted: true }, confirm, platform, makeVault());
    expect(ok).toBe(false);
    expect(platform.fs.writeTextFile).not.toHaveBeenCalled();
  });

  it('closes (no save) when the user picks Close', async () => {
    const confirm = makeConfirm('close');
    const platform = makePlatform();
    const ok = await confirmCloseDeleted({ filename: 'a', isDeleted: true }, confirm, platform, makeVault());
    expect(ok).toBe(true);
    expect(platform.dialog.save).not.toHaveBeenCalled();
  });

  it('a tab flagged deleted whose text is saved in a copy closes without asking', async () => {
    const confirm = makeConfirm('cancel');
    const platform = makePlatform();
    const ok = await confirmCloseDeleted({ filename: 'a', path: '/v/a.md', isDeleted: true, isCopied: true, mkdn: 'body' }, confirm, platform, makeVault());
    expect(ok).toBe(true);
    expect(confirm.ask).not.toHaveBeenCalled();
    expect(platform.dialog.save).not.toHaveBeenCalled();
  });

  it('a clean tab flagged deleted with no copy still asks: it may hold the only copy of the file', async () => {
    const confirm = makeConfirm('close');
    await confirmCloseDeleted({ filename: 'a', path: '/v/a.md', isDeleted: true, isDirty: false, mkdn: 'body' }, confirm, makePlatform(), makeVault());
    expect(confirm.ask).toHaveBeenCalledOnce();
  });

  it('a tab flagged deleted and typed in since its copy asks again', async () => {
    const confirm = makeConfirm('cancel');
    const ok = await confirmCloseDeleted({ filename: 'a', path: '/v/a.md', isDeleted: true, isDirty: true, isCopied: false, mkdn: 'body more' }, confirm, makePlatform(), makeVault());
    expect(ok).toBe(false);
    expect(confirm.ask).toHaveBeenCalledOnce();
  });

  it('aborts (keeps the tab, no save) when the user picks Cancel', async () => {
    const confirm = makeConfirm('cancel');
    const platform = makePlatform();
    const ok = await confirmCloseDeleted({ filename: 'a', isDeleted: true }, confirm, platform, makeVault());
    expect(ok).toBe(false);
    expect(platform.dialog.save).not.toHaveBeenCalled();
  });

});

describe('saveTab', () => {

  it('a live doc saves through the store and opens no picker', async () => {
    const docs = makeDocs({ filename: 'a', path: '/v/a.md', isDirty: true, mkdn: 'body' });
    const platform = makePlatform();
    await saveTab('tab', docs, platform, makeVault());
    expect(docs.save).toHaveBeenCalledWith('tab');
    expect(platform.dialog.save).not.toHaveBeenCalled();
    expect(platform.fs.writeTextFile).not.toHaveBeenCalled();
  });

  it('a doc flagged deleted asks for a save location and writes the buffer there', async () => {
    const docs = makeDocs({ filename: 'a', path: '/v/a.md', isDeleted: true, mkdn: 'body' });
    const platform = makePlatform({ save: '/elsewhere/copy.md' });
    await saveTab('tab', docs, platform, makeVault());
    expect(platform.dialog.save).toHaveBeenCalledWith({ defaultPath: '/v/a' });
    expect(platform.fs.writeTextFile).toHaveBeenCalledWith('/elsewhere/copy.md', 'body');
    expect(docs.save).not.toHaveBeenCalled();
  });

  it('the picker opens in the doc\'s own folder, the filename prefilled', async () => {
    const docs = makeDocs({ filename: 'a.md', path: '/v/notes/a.md', isDeleted: true, mkdn: 'body' });
    const platform = makePlatform({ save: null });
    await saveTab('tab', docs, platform, makeVault());
    expect(platform.fs.exists).toHaveBeenCalledWith('/v/notes');
    expect(platform.dialog.save).toHaveBeenCalledWith({ defaultPath: '/v/notes/a.md' });
  });

  it('the picker opens at the vault root when the doc\'s folder is gone', async () => {
    const docs = makeDocs({ filename: 'a.md', path: '/v/notes/a.md', isDeleted: true, mkdn: 'body' });
    const platform = makePlatform({ exists: false, save: null });
    await saveTab('tab', docs, platform, makeVault());
    expect(platform.dialog.save).toHaveBeenCalledWith({ defaultPath: '/v/a.md' });
  });

  it('edge: a doc with no path and no vault open prefills the filename alone', async () => {
    const docs = makeDocs({ filename: 'a.md', isDeleted: true, mkdn: 'body' });
    const platform = makePlatform({ save: null });
    await saveTab('tab', docs, platform, makeVault({ root: '' }));
    expect(platform.fs.exists).not.toHaveBeenCalled();
    expect(platform.dialog.save).toHaveBeenCalledWith({ defaultPath: 'a.md' });
  });

  it('failure: a rejected check on the doc\'s folder is reported, and the picker opens at the vault root', async () => {
    const docs = makeDocs({ filename: 'a.md', path: '/v/notes/a.md', isDeleted: true, mkdn: 'body' });
    const platform = makePlatform({ existsRejects: new Error('EACCES'), save: null });
    await saveTab('tab', docs, platform, makeVault());
    expect(platform.dialog.save).toHaveBeenCalledWith({ defaultPath: '/v/a.md' });
    expect(logged('warn')).toContainEqual(expect.objectContaining({
      tag: '[close]', args: [expect.stringContaining("exists check failed for '/v/notes'"), expect.any(Error)],
    }));
  });

  it('a copy inside the vault lands through file ops, never a plain write', async () => {
    const docs = makeDocs({ filename: 'a', path: '/v/a.md', isDeleted: true, mkdn: 'body' });
    const platform = makePlatform({ save: '/v/copy.md' });
    const vault = makeVault();
    await saveTab('tab', docs, platform, vault);
    expect(vault.create).toHaveBeenCalledWith('/v/copy.md', { content: 'body' });
    expect(platform.fs.writeTextFile).not.toHaveBeenCalled();
  });

  it('the tab keeps its doc after the copy: nothing is discarded or saved in place', async () => {
    const docs = makeDocs({ filename: 'a', path: '/v/a.md', isDeleted: true, mkdn: 'body' });
    await saveTab('tab', docs, makePlatform({ save: '/v/copy.md' }), makeVault());
    expect(docs.discard).not.toHaveBeenCalled();
    expect(docs.save).not.toHaveBeenCalled();
  });

  it('a cancelled picker writes nothing and changes nothing', async () => {
    const docs = makeDocs({ filename: 'a', path: '/v/a.md', isDeleted: true, mkdn: 'body' });
    const platform = makePlatform({ save: null });
    const vault = makeVault();
    await saveTab('tab', docs, platform, vault);
    expect(platform.fs.writeTextFile).not.toHaveBeenCalled();
    expect(vault.create).not.toHaveBeenCalled();
    expect(docs.save).not.toHaveBeenCalled();
    expect(docs.discard).not.toHaveBeenCalled();
  });

  it('failure: a refused create rejects with its message, and nothing is written plain', async () => {
    const docs = makeDocs({ filename: 'a', path: '/v/a.md', isDeleted: true, mkdn: 'body' });
    const platform = makePlatform({ save: '/v/taken.md' });
    const vault = makeVault({ createRejects: new Error('"taken" already exists') });
    await expect(saveTab('tab', docs, platform, vault)).rejects.toThrow('already exists');
    expect(platform.fs.writeTextFile).not.toHaveBeenCalled();
  });

  it('edge: a tab with no doc saves through the store, which no-ops on it', async () => {
    const docs = makeDocs(undefined);
    const platform = makePlatform();
    await saveTab('graph-tab', docs, platform, makeVault());
    expect(docs.save).toHaveBeenCalledWith('graph-tab');
    expect(platform.dialog.save).not.toHaveBeenCalled();
  });

  it('after the copy lands, the doc is based on the copied text', async () => {
    const docs = makeDocs({ filename: 'a', path: '/v/a.md', isDeleted: true, isDirty: true, mkdn: 'body' });
    await saveTab('tab', docs, makePlatform({ save: '/v/copy.md' }), makeVault());
    expect(docs.copySaved).toHaveBeenCalledExactlyOnceWith('tab', 'body', '/v/copy.md');
  });

  it('a copy inside the vault is the tab\'s file from here on: copySaved carries where it landed', async () => {
    const docs = makeDocs({ filename: 'a.md', path: '/v/a.md', isDeleted: true, mkdn: 'body' });
    await saveTab('tab', docs, makePlatform({ save: '/v/notes/copy.md' }), makeVault());
    expect(docs.copySaved).toHaveBeenCalledExactlyOnceWith('tab', 'body', '/v/notes/copy.md');
  });

  it('a copy outside the vault leaves the tab on the gone file: copySaved carries no landing', async () => {
    const docs = makeDocs({ filename: 'a.md', path: '/v/a.md', isDeleted: true, mkdn: 'body' });
    await saveTab('tab', docs, makePlatform({ save: '/elsewhere/copy.md' }), makeVault());
    expect(docs.copySaved).toHaveBeenCalledExactlyOnceWith('tab', 'body');
  });

  it('a live doc is based on nothing new: the store\'s save keeps its base', async () => {
    const docs = makeDocs({ filename: 'a', path: '/v/a.md', isDirty: true, mkdn: 'body' });
    await saveTab('tab', docs, makePlatform(), makeVault());
    expect(docs.copySaved).not.toHaveBeenCalled();
  });

  it('a cancelled picker bases the doc on nothing: it stays as it was', async () => {
    const docs = makeDocs({ filename: 'a', path: '/v/a.md', isDeleted: true, isDirty: true, mkdn: 'body' });
    await saveTab('tab', docs, makePlatform({ save: null }), makeVault());
    expect(docs.copySaved).not.toHaveBeenCalled();
  });

  it('failure: a refused create bases the doc on nothing: it stays dirty', async () => {
    const docs = makeDocs({ filename: 'a', path: '/v/a.md', isDeleted: true, isDirty: true, mkdn: 'body' });
    const vault = makeVault({ createRejects: new Error('"taken" already exists') });
    await expect(saveTab('tab', docs, makePlatform({ save: '/v/taken.md' }), vault)).rejects.toThrow('already exists');
    expect(docs.copySaved).not.toHaveBeenCalled();
  });

});
