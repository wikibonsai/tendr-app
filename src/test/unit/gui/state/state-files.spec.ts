/**
 * createStateFiles — the keeper of the `.tendr/` state files the app writes (settings.json,
 * multiplex.json). A save compares the disk against what the app last read from or wrote to
 * the file: an outside edit is a conflict and wins, while the app's own writes never look
 * like one. Driven here against a fake disk whose reads and writes can fail
 */
import { describe, it, expect, vi, type Mock } from 'vitest';
import { createStateFiles, type StateFiles } from '$lib/gui/state/state-files';

interface FakeDisk {
  disk: Map<string, string>;
  exists: Mock<(path: string) => Promise<boolean>>;
  readTextFile: Mock<(path: string) => Promise<string>>;
  write: Mock<(files: { path: string; content: string }[]) => Promise<void>>;
  files: StateFiles;
}

/** a disk as a map of path to text; each op is a vi.fn a test can make reject */
function fakeDisk(initial: Record<string, string> = {}): FakeDisk {
  const disk: Map<string, string> = new Map(Object.entries(initial));
  const exists = vi.fn(async (path: string): Promise<boolean> => disk.has(path));
  const readTextFile = vi.fn(async (path: string): Promise<string> => {
    const text: string | undefined = disk.get(path);
    if (text === undefined) throw new Error(`ENOENT: ${path}`);
    return text;
  });
  const write = vi.fn(async (files: { path: string; content: string }[]): Promise<void> => {
    for (const file of files) disk.set(file.path, file.content);
  });
  const files: StateFiles = createStateFiles({ exists, readTextFile });
  files.setWrite(write);
  return { disk, exists, readTextFile, write, files };
}

const PATH: string = '/vault/.tendr/settings.json';
const OTHER: string = '/vault/.tendr/multiplex.json';

describe('createStateFiles — read', () => {

  it('returns the file text', async () => {
    const { files } = fakeDisk({ [PATH]: '{"theme":"dark"}' });
    await expect(files.read(PATH)).resolves.toBe('{"theme":"dark"}');
  });

  it('returns null when there is no file (first open), without trying to read it', async () => {
    const { files, readTextFile } = fakeDisk();
    await expect(files.read(PATH)).resolves.toBeNull();
    expect(readTextFile).not.toHaveBeenCalled();
  });

  it('FAILURE: rejects with the fs error when the file is there but cannot be read', async () => {
    const { files, readTextFile } = fakeDisk({ [PATH]: '{}' });
    readTextFile.mockRejectedValueOnce(new Error('EACCES: settings.json'));
    await expect(files.read(PATH)).rejects.toThrow('EACCES: settings.json');
  });

  it('FAILURE: rejects when the existence check itself fails', async () => {
    const { files, exists } = fakeDisk({ [PATH]: '{}' });
    exists.mockRejectedValueOnce(new Error('EIO: .tendr'));
    await expect(files.read(PATH)).rejects.toThrow('EIO: .tendr');
  });

});

describe('createStateFiles — save', () => {

  it('writes when the disk still holds what was last read', async () => {
    const { files, disk, write } = fakeDisk({ [PATH]: '{"theme":"dark"}' });
    await files.read(PATH);
    await expect(files.save(PATH, '{"theme":"light"}')).resolves.toEqual({ conflict: false });
    expect(write).toHaveBeenCalledWith([{ path: PATH, content: '{"theme":"light"}' }]);
    expect(disk.get(PATH)).toBe('{"theme":"light"}');
  });

  it('writes again after its own write: an own write is never an outside edit', async () => {
    const { files, disk } = fakeDisk({ [PATH]: '{"a":1}' });
    await files.read(PATH);
    await files.save(PATH, '{"a":2}');
    await expect(files.save(PATH, '{"a":3}')).resolves.toEqual({ conflict: false });
    expect(disk.get(PATH)).toBe('{"a":3}');
  });

  it('writes a file it never read when there is none on disk (first open)', async () => {
    const { files, disk } = fakeDisk();
    await expect(files.save(PATH, '{"a":1}')).resolves.toEqual({ conflict: false });
    expect(disk.get(PATH)).toBe('{"a":1}');
  });

  it('a conflict when the disk moved off what was last read: nothing written, the disk text returned', async () => {
    const { files, disk, write } = fakeDisk({ [PATH]: '{"type":"SemTree"}' });
    await files.read(PATH);
    disk.set(PATH, '{"type":"Knowtree"}');
    await expect(files.save(PATH, '{"type":"SemTree"}')).resolves.toEqual({ conflict: true, disk: '{"type":"Knowtree"}' });
    expect(write).not.toHaveBeenCalled();
    expect(disk.get(PATH)).toBe('{"type":"Knowtree"}');
  });

  it('a conflict when the file was removed outside the app', async () => {
    const { files, disk, write } = fakeDisk({ [PATH]: '{"a":1}' });
    await files.read(PATH);
    disk.delete(PATH);
    await expect(files.save(PATH, '{"a":2}')).resolves.toEqual({ conflict: true, disk: null });
    expect(write).not.toHaveBeenCalled();
  });

  it('a conflict for a file it never read that is already on disk: the file wins over a blind write', async () => {
    const { files, write } = fakeDisk({ [PATH]: '{"a":1}' });
    await expect(files.save(PATH, '{"a":2}')).resolves.toEqual({ conflict: true, disk: '{"a":1}' });
    expect(write).not.toHaveBeenCalled();
  });

  it('after a conflict the disk text is what the app knows, so the next save writes', async () => {
    const { files, disk } = fakeDisk({ [PATH]: '{"a":1}' });
    await files.read(PATH);
    disk.set(PATH, '{"a":"outside"}');
    await files.save(PATH, '{"a":2}');
    await expect(files.save(PATH, '{"a":3}')).resolves.toEqual({ conflict: false });
    expect(disk.get(PATH)).toBe('{"a":3}');
  });

  it('after a conflict on a removed file, the next save recreates it', async () => {
    const { files, disk } = fakeDisk({ [PATH]: '{"a":1}' });
    await files.read(PATH);
    disk.delete(PATH);
    await files.save(PATH, '{"a":2}');
    await expect(files.save(PATH, '{"a":3}')).resolves.toEqual({ conflict: false });
    expect(disk.get(PATH)).toBe('{"a":3}');
  });

  it('tracks each path on its own', async () => {
    const { files, disk } = fakeDisk({ [PATH]: '{"a":1}', [OTHER]: '{"b":1}' });
    await files.read(PATH);
    await files.read(OTHER);
    disk.set(OTHER, '{"b":"outside"}');
    await expect(files.save(PATH, '{"a":2}')).resolves.toEqual({ conflict: false });
    await expect(files.save(OTHER, '{"b":2}')).resolves.toEqual({ conflict: true, disk: '{"b":"outside"}' });
  });

  it('EDGE: saves of one path run one after another, so a save never reads a sibling save as an outside edit', async () => {
    const { files, disk, exists, write } = fakeDisk({ [PATH]: '{"a":1}' });
    await files.read(PATH);
    let release: () => void = (): void => {};
    write.mockImplementationOnce(async (batch: { path: string; content: string }[]): Promise<void> => {
      await new Promise<void>((resolve: () => void): void => { release = resolve; });
      for (const file of batch) disk.set(file.path, file.content);
    });
    const first: Promise<unknown> = files.save(PATH, '{"a":2}');
    const second: Promise<unknown> = files.save(PATH, '{"a":3}');
    await vi.waitFor((): void => { expect(write).toHaveBeenCalledTimes(1); });
    // the read and the first save checked the disk; the second save is waiting its turn
    expect(exists).toHaveBeenCalledTimes(2);
    release();
    await expect(first).resolves.toEqual({ conflict: false });
    await expect(second).resolves.toEqual({ conflict: false });
    expect(disk.get(PATH)).toBe('{"a":3}');
  });

  it('FAILURE: a read error during the check rejects with the fs error and writes nothing', async () => {
    const { files, readTextFile, write } = fakeDisk({ [PATH]: '{"a":1}' });
    await files.read(PATH);
    readTextFile.mockRejectedValueOnce(new Error('EACCES: settings.json'));
    await expect(files.save(PATH, '{"a":2}')).rejects.toThrow('EACCES: settings.json');
    expect(write).not.toHaveBeenCalled();
    // the app still knows the text on disk, so a save that can read again writes
    await expect(files.save(PATH, '{"a":2}')).resolves.toEqual({ conflict: false });
  });

  it('FAILURE: an existence check that fails during the check rejects and writes nothing', async () => {
    const { files, exists, write } = fakeDisk({ [PATH]: '{"a":1}' });
    await files.read(PATH);
    exists.mockRejectedValueOnce(new Error('EIO: .tendr'));
    await expect(files.save(PATH, '{"a":2}')).rejects.toThrow('EIO: .tendr');
    expect(write).not.toHaveBeenCalled();
  });

  it('FAILURE: a failed write rejects with its error, and the app still knows the text on disk', async () => {
    const { files, disk, write } = fakeDisk({ [PATH]: '{"a":1}' });
    await files.read(PATH);
    write.mockRejectedValueOnce(new Error('ENOSPC: no space left on device'));
    await expect(files.save(PATH, '{"a":2}')).rejects.toThrow('ENOSPC: no space left on device');
    expect(disk.get(PATH)).toBe('{"a":1}');
    await expect(files.save(PATH, '{"a":2}')).resolves.toEqual({ conflict: false });
  });

  it('FAILURE: a save before the write is bound rejects, naming the binding, and reads nothing', async () => {
    const exists = vi.fn(async (): Promise<boolean> => false);
    const files: StateFiles = createStateFiles({ exists, readTextFile: vi.fn() });
    await expect(files.save(PATH, '{}')).rejects.toThrow('state files: write not wired (call setWrite)');
    expect(exists).not.toHaveBeenCalled();
  });

});

// a caller that read a text it could not load forgets it: the file wins over a write that does not come from it

describe('createStateFiles — forget', () => {

  it('after forget, a save is a conflict and returns the disk text, writing nothing', async () => {
    const { files, disk, write } = fakeDisk({ [PATH]: '{"theme": "dark",' });
    await files.read(PATH);
    files.forget(PATH);
    await expect(files.save(PATH, '{"theme":"light"}')).resolves.toEqual({ conflict: true, disk: '{"theme": "dark",' });
    expect(write).not.toHaveBeenCalled();
    expect(disk.get(PATH)).toBe('{"theme": "dark",');
  });

  it('after forget, a read makes the disk text known again, so the next save writes', async () => {
    const { files, disk } = fakeDisk({ [PATH]: '{"theme": "dark",' });
    await files.read(PATH);
    files.forget(PATH);
    disk.set(PATH, '{"theme":"dark"}');
    await files.read(PATH);
    await expect(files.save(PATH, '{"theme":"light"}')).resolves.toEqual({ conflict: false });
    expect(disk.get(PATH)).toBe('{"theme":"light"}');
  });

  it('EDGE: forget of a path with no file on disk changes nothing: the save writes', async () => {
    const { files, disk } = fakeDisk();
    await files.read(PATH);
    files.forget(PATH);
    await expect(files.save(PATH, '{"a":1}')).resolves.toEqual({ conflict: false });
    expect(disk.get(PATH)).toBe('{"a":1}');
  });

  it('EDGE: forget of one path leaves the others known', async () => {
    const { files, disk } = fakeDisk({ [PATH]: '{"a":1}', [OTHER]: '{"b":1}' });
    await files.read(PATH);
    await files.read(OTHER);
    files.forget(PATH);
    await expect(files.save(OTHER, '{"b":2}')).resolves.toEqual({ conflict: false });
    expect(disk.get(OTHER)).toBe('{"b":2}');
  });

});
