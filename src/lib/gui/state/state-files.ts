/**
 * the `.tendr/` state files the app writes (settings.json, multiplex.json): one keeper of
 * what the app last read from or wrote to each, so a save can tell an outside edit from the
 * app's own last write before it overwrites the file.
 *
 * A save reads the disk first. When the disk still holds what the app last saw, the write
 * goes through and the written text becomes what the app knows. When it does not (the user
 * edited or removed the file while the app ran), the save is a CONFLICT: nothing is written,
 * the disk's text becomes what the app knows, and the caller gets that text to load in place
 * of its own state. The compare is by content, never mtime, so the app's own writes never
 * look like outside edits. A save of a file the app never read is a conflict when the file is
 * already on disk: the file wins over a blind write. So is a save of a file whose text the app
 * read but could not load: the caller forgets it, and every save is a conflict until a read
 * loads what is on disk.
 *
 * Reads and saves of one path run one at a time, so a save never reads a sibling save's
 * write as an outside edit. The fs ops are injected (the platform's exists + readTextFile,
 * synth's raw write), so the semantics stay unit-testable without a disk
 */

export interface StateFilesDeps {
  /** does the file at `path` exist */
  exists: (path: string) => Promise<boolean>;
  /** the file's text; rejects when it cannot be read */
  readTextFile: (path: string) => Promise<string>;
}

/** synth's raw write: a temp file renamed over, so a failed write leaves the last good file */
export type StateWrite = (files: { path: string; content: string }[]) => Promise<void>;

/** a save's outcome: written, or a conflict because the disk moved off what the app last saw */
export type StateFileSave =
  | { conflict: false }
  | { conflict: true; disk: string | null };

export interface StateFiles {
  /** the file's text, or null when there is none; either becomes what the app knows of the file */
  read(path: string): Promise<string | null>;
  /** write `content`, unless the disk moved off what the app knows: then write nothing and return the disk's text */
  save(path: string, content: string): Promise<StateFileSave>;
  /**
   * drop what the app knows of `path`: for text the app read but could not load, so the next
   * save is a conflict and the file wins over a write that does not come from it
   */
  forget(path: string): void;
  /** bind the raw write; synth, which owns it, is built after the stores that save through here */
  setWrite(fn: StateWrite): void;
}

export function createStateFiles(deps: StateFilesDeps): StateFiles {
  // what the app last read from or wrote to each path: its text, or null for no file
  const known: Map<string, string | null> = new Map();
  // the op in flight per path: the next one starts when it settles, whichever way
  const inFlight: Map<string, Promise<unknown>> = new Map();
  let write: StateWrite | null = null;

  function setWrite(fn: StateWrite): void {
    write = fn;
  }

  function serial<T>(path: string, op: () => Promise<T>): Promise<T> {
    const prev: Promise<unknown> = inFlight.get(path) ?? Promise.resolve();
    const run: Promise<T> = prev.then(op, op);
    inFlight.set(path, run);
    return run.finally((): void => {
      if (inFlight.get(path) === run) inFlight.delete(path);
    });
  }

  async function onDisk(path: string): Promise<string | null> {
    if (!(await deps.exists(path))) return null;
    return deps.readTextFile(path);
  }

  function read(path: string): Promise<string | null> {
    return serial(path, async (): Promise<string | null> => {
      const disk: string | null = await onDisk(path);
      known.set(path, disk);
      return disk;
    });
  }

  async function save(path: string, content: string): Promise<StateFileSave> {
    if (!write) throw new Error('state files: write not wired (call setWrite)');
    const bound: StateWrite = write;
    return serial(path, async (): Promise<StateFileSave> => {
      const disk: string | null = await onDisk(path);
      const last: string | null = known.get(path) ?? null;
      if (disk !== last) {
        known.set(path, disk);
        return { conflict: true, disk };
      }
      await bound([{ path, content }]);
      known.set(path, content);
      return { conflict: false };
    });
  }

  function forget(path: string): void {
    known.delete(path);
  }

  return { read, save, forget, setWrite };
}
