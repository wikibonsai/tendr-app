/**
 * a save carries the bytes its buffer was based on. If the disk moved off them, FileOps refuses,
 * and the doc stays unsaved until the user picks a side, so autosave can't land on an edit it hasn't seen
 */
import { describe, it, expect, vi } from 'vitest';
import { get } from 'svelte/store';
import * as synthesis from '@wikibonsai/synth-core';

import { createDocumentsStore } from '$lib/gui/state/documents';

type Write = (path: string, content: string, opts?: { base?: string }) => Promise<string>;

const PATH: string = '/v/a.md';

function setup(write: Write = async (_p, content) => content, disk: string = 'disk') {
  const platform = {
    fs: {
      readTextFile: vi.fn(async (): Promise<string> => disk),
      stat: vi.fn(async () => ({ mtime: 1 })),
      writeTextFile: vi.fn(async () => {}),
    },
    path: { join: async (...p: string[]): Promise<string> => p.join('/') },
  };
  const docs = createDocumentsStore(platform as unknown as Parameters<typeof createDocumentsStore>[0], vi.fn());
  const fileWrite = vi.fn(write);
  docs.setFileWrite(fileWrite);
  docs.setFileRead(async () => ({ content: await platform.fs.readTextFile() }));
  const id: string = docs.openMkdn({ path: PATH, filename: 'a.md', mkdn: 'disk', isDirty: false, lastModified: 0, lastSaved: 0 });
  return { docs, id, fileWrite, doc: () => get(docs)[id], platform };
}

const refused: Write = async () => { throw new synthesis.FileChangedError(PATH); };

describe('documents — saves carry a base', () => {

  it('passes the bytes the buffer opened from', async () => {
    const { docs, id, fileWrite } = setup();
    docs.updateMkdn(id, 'typed');
    await docs.save(id);
    expect(fileWrite).toHaveBeenCalledWith(PATH, 'typed', { base: 'disk' });
  });

  it('the next save is based on what the last one wrote, stamp included', async () => {
    const { docs, id, fileWrite } = setup(async (_p, content) => `${content}+stamp`);
    docs.updateMkdn(id, 'one');
    await docs.save(id);
    docs.updateMkdn(id, 'two');
    await docs.save(id);
    expect(fileWrite).toHaveBeenLastCalledWith(PATH, 'two', { base: 'one+stamp' });
  });

  it('keeps the new base when typing outran the save', async () => {
    let finish: (s: string) => void = () => {};
    const { docs, id, doc } = setup(() => new Promise<string>((r) => { finish = r; }));
    docs.updateMkdn(id, 'one');
    const saving: Promise<void> = docs.save(id);
    await Promise.resolve();
    docs.updateMkdn(id, 'one more');
    finish('one');
    await saving;
    expect(doc().mkdn).toBe('one more');
    expect(doc().base).toBe('one');
  });

  it('a second save waits for the first, so it reads the first one\'s base', async () => {
    const finishes: ((s: string) => void)[] = [];
    const { docs, id, fileWrite } = setup(() => new Promise<string>((r) => { finishes.push(r); }));
    docs.updateMkdn(id, 'one');
    const first: Promise<void> = docs.save(id);
    docs.updateMkdn(id, 'two');
    const second: Promise<void> = docs.save(id);
    await vi.waitFor(() => expect(fileWrite).toHaveBeenCalledTimes(1));
    finishes[0]('one');
    await first;
    await vi.waitFor(() => expect(fileWrite).toHaveBeenCalledTimes(2));
    finishes[1]('two');
    await second;
    expect(fileWrite.mock.calls[1][2]).toEqual({ base: 'one' });
  });

  it('a failed save does not stop the next one', async () => {
    const write = vi.fn<Write>().mockRejectedValueOnce(new Error('EIO')).mockResolvedValue('two');
    const { docs, id, fileWrite } = setup(write);
    docs.updateMkdn(id, 'one');
    await docs.save(id);
    docs.updateMkdn(id, 'two');
    await docs.save(id);
    expect(fileWrite).toHaveBeenCalledTimes(2);
    expect(fileWrite.mock.calls[1][2]).toEqual({ base: 'disk' });
  });

  it('a doc with no known base saves without one', async () => {
    const { docs, fileWrite } = setup();
    const id: string = docs.openMkdn({ path: PATH, filename: 'a.md', mkdn: 'typed', isDirty: true, lastModified: 0, lastSaved: 0 });
    await docs.save(id);
    expect(fileWrite).toHaveBeenCalledWith(PATH, 'typed', undefined);
  });

});

describe('documents — a refused save is a conflict', () => {

  it('keeps the buffer dirty and stops autosave retrying', async () => {
    const { docs, id, fileWrite, doc } = setup(refused);
    docs.updateMkdn(id, 'typed');
    await docs.save(id);
    await docs.save(id);
    expect(fileWrite).toHaveBeenCalledTimes(1);
    expect(doc().isDirty).toBe(true);
    expect(doc().mkdn).toBe('typed');
  });

  it('reloading from disk clears the conflict and takes the new base', async () => {
    const { docs, id, fileWrite, doc } = setup(refused);
    docs.updateMkdn(id, 'typed');
    await docs.save(id);
    docs.syncFromDisk(id, 'theirs', 2, PATH);
    fileWrite.mockImplementation(async (_p, content) => content);
    docs.updateMkdn(id, 'new');
    await docs.save(id);
    expect(doc().isConflicted).toBeFalsy();
    expect(fileWrite).toHaveBeenLastCalledWith(PATH, 'new', { base: 'theirs' });
  });

  it('keeping yours rebases on the disk, so the save lands', async () => {
    const { docs, id, fileWrite } = setup(refused);
    docs.updateMkdn(id, 'typed');
    await docs.save(id);
    fileWrite.mockImplementation(async (_p, content) => content);
    docs.rebase(id, 'theirs');
    await docs.flush(id);
    expect(fileWrite).toHaveBeenLastCalledWith(PATH, 'typed', { base: 'theirs' });
  });

  it('another failure is not a conflict', async () => {
    const { docs, id, doc } = setup(async () => { throw new Error('EIO'); });
    docs.updateMkdn(id, 'typed');
    await docs.save(id);
    expect(doc().isConflicted).toBeFalsy();
  });

});

describe('documents — hydrate', () => {

  function persisted(doc: Partial<MkdnDoc>) {
    return JSON.stringify({ x: { path: PATH, filename: 'a.md', mkdn: 'disk', isDirty: false, lastModified: 0, lastSaved: 0, ...doc } });
  }

  it('a doc matching the disk gets its base', async () => {
    const { docs, platform } = setup();
    platform.fs.readTextFile.mockResolvedValueOnce(persisted({})).mockResolvedValue('disk');
    await docs.hydrate('/cfg');
    expect(get(docs).x.base).toBe('disk');
  });

  it('a conflict does not survive a restart: the banner it needs is gone', async () => {
    const { docs, platform } = setup();
    platform.fs.readTextFile.mockResolvedValueOnce(persisted({ isConflicted: true })).mockResolvedValue('disk');
    await docs.hydrate('/cfg');
    expect(get(docs).x.isConflicted).toBeFalsy();
  });

});
