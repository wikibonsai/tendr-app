import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import { get } from 'svelte/store';

import {
  createNameHints,
  renameNote,
  settleCreateConflict,
  settleRenameOutcome,
  type NameHints,
} from '$lib/gui/tools/tree/taken-name';
import { NAME_TAKEN_HINT, NOT_CREATED_HINT, NOT_RENAMED_HINT } from '$lib/gui/interact/name-conflict';
import type { ConflictConfirm, NameConflict } from '$lib/gui/interact/name-conflict';

// The shared half of a taken name: the pills and what each dialog answer does. Both trees
// settle a DuplicateFilenameError through these; the dialog itself is name-conflict.spec.

type AsyncStep = (conflict?: NameConflict) => Promise<void>;

const CONFLICT: NameConflict = { filename: 'dup', existingUri: '/vault/dup.md' };
const RECT: DOMRect = { left: 1, top: 2, bottom: 3 } as DOMRect;

function confirmWith(choice: string, preset: string = 'ask'): { confirm: ConflictConfirm; ask: ReturnType<typeof vi.fn> } {
  const ask = vi.fn().mockResolvedValue(choice);
  return { confirm: { ask, nameConflictDefault: (): string => preset }, ask };
}

describe('createNameHints', () => {

  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('flashNameHint shows, then clears itself', () => {
    const hints: NameHints = createNameHints();
    hints.flashNameHint('taken');
    expect(get(hints.nameHint)).toBe('taken');
    vi.advanceTimersByTime(2500);
    expect(get(hints.nameHint)).toBeNull();
  });

  it('a second flash restarts the clock', () => {
    const hints: NameHints = createNameHints();
    hints.flashNameHint('first');
    vi.advanceTimersByTime(2000);
    hints.flashNameHint('second');
    vi.advanceTimersByTime(2000);
    expect(get(hints.nameHint)).toBe('second');
  });

  it('flashRefusedHint takes a position, for a refusal with no input', () => {
    const hints: NameHints = createNameHints();
    hints.noteInputRect(RECT);
    const row: DOMRect = { left: 9, top: 9, bottom: 9 } as DOMRect;
    hints.flashRefusedHint('no', row);
    expect(get(hints.refusedHint)).toEqual({ text: 'no', rect: row });
  });

  it('flashRefusedHint carries the last input position, then clears itself', () => {
    const hints: NameHints = createNameHints();
    hints.noteInputRect(RECT);
    hints.flashRefusedHint('taken');
    expect(get(hints.refusedHint)).toEqual({ text: 'taken', rect: RECT });
    vi.advanceTimersByTime(2500);
    expect(get(hints.refusedHint)).toBeNull();
  });

  it('edge: a refused hint before any input opened still shows, with no position', () => {
    const hints: NameHints = createNameHints();
    hints.flashRefusedHint('taken');
    expect(get(hints.refusedHint)).toEqual({ text: 'taken', rect: null });
  });

  it('instances are isolated (one per tree pane)', () => {
    const a: NameHints = createNameHints();
    const b: NameHints = createNameHints();
    a.flashNameHint('taken');
    expect(get(b.nameHint)).toBeNull();
  });

});

interface CreateHarness {
  hints: NameHints;
  openExisting: Mock<AsyncStep>;
  overwrite: Mock<(conflict: NameConflict) => Promise<boolean>>;
  create: Mock<AsyncStep>;
  reopen: Mock<() => void>;
  calls: string[];
}

function createHarness(): CreateHarness {
  const calls: string[] = [];
  const spy = (label: string): Mock<AsyncStep> => vi.fn<AsyncStep>(async (): Promise<void> => { calls.push(label); });
  return {
    hints: createNameHints(),
    openExisting: spy('open'),
    overwrite: vi.fn(async (): Promise<boolean> => { calls.push('overwrite'); return true; }),
    create: spy('create'),
    reopen: vi.fn<() => void>((): void => { calls.push('reopen'); }),
    calls,
  };
}

describe('settleCreateConflict', () => {

  it('open: opens the existing file; nothing is created', async () => {
    const h = createHarness();
    await settleCreateConflict(CONFLICT, { ...h, confirm: confirmWith('open').confirm });
    expect(h.openExisting).toHaveBeenCalledWith(CONFLICT);
    expect(h.calls).toEqual(['open']);
  });

  it('overwrite: removes the occupant, THEN creates again', async () => {
    const h = createHarness();
    await settleCreateConflict(CONFLICT, { ...h, confirm: confirmWith('overwrite').confirm });
    expect(h.calls).toEqual(['overwrite', 'create']);
  });

  it('alter from the dialog: reopens the input, no pill (the dialog already said why)', async () => {
    const h = createHarness();
    await settleCreateConflict(CONFLICT, { ...h, confirm: confirmWith('alter').confirm });
    expect(h.calls).toEqual(['reopen']);
    expect(get(h.hints.nameHint)).toBeNull();
  });

  it('the "pick another name" setting reopens the input and says why beside it', async () => {
    const h = createHarness();
    const { confirm, ask } = confirmWith('abort', 'alter');
    await settleCreateConflict(CONFLICT, { ...h, confirm });
    expect(ask).not.toHaveBeenCalled();
    expect(h.calls).toEqual(['reopen']);
    expect(get(h.hints.nameHint)).toBe(NAME_TAKEN_HINT);
  });

  it('abort from the dialog: touches nothing, no pill', async () => {
    const h = createHarness();
    await settleCreateConflict(CONFLICT, { ...h, confirm: confirmWith('abort').confirm });
    expect(h.calls).toEqual([]);
    expect(get(h.hints.refusedHint)).toBeNull();
  });

  it('the abort setting says why where the input was', async () => {
    const h = createHarness();
    h.hints.noteInputRect(RECT);
    await settleCreateConflict(CONFLICT, { ...h, confirm: confirmWith('open', 'abort').confirm });
    expect(h.calls).toEqual([]);
    expect(get(h.hints.refusedHint)).toEqual({ text: NOT_CREATED_HINT, rect: RECT });
  });

  it('failure: an overwrite that failed (and told the user) never creates, and reopens the input', async () => {
    const h = createHarness();
    h.overwrite.mockImplementationOnce(async (): Promise<boolean> => { h.calls.push('overwrite'); return false; });
    await settleCreateConflict(CONFLICT, { ...h, confirm: confirmWith('overwrite').confirm });
    expect(h.calls).toEqual(['overwrite', 'reopen']);
  });

  it('failure: a rejecting overwrite rejects and never creates', async () => {
    const h = createHarness();
    h.overwrite.mockRejectedValue(new Error('trash failed'));
    await expect(settleCreateConflict(CONFLICT, { ...h, confirm: confirmWith('overwrite').confirm })).rejects.toThrow('trash failed');
    expect(h.create).not.toHaveBeenCalled();
  });

  it('failure: a failed create after the overwrite rejects', async () => {
    const h = createHarness();
    h.create.mockRejectedValue(new Error('write failed'));
    await expect(settleCreateConflict(CONFLICT, { ...h, confirm: confirmWith('overwrite').confirm })).rejects.toThrow('write failed');
  });

});

interface RenameHarness {
  hints: NameHints;
  reopen: Mock<() => void>;
  calls: string[];
}

function renameHarness(): RenameHarness {
  const calls: string[] = [];
  return {
    hints: createNameHints(),
    reopen: vi.fn<() => void>((): void => { calls.push('reopen'); }),
    calls,
  };
}

describe('settleRenameOutcome', () => {

  it('applied (true): nothing to settle', () => {
    const h = renameHarness();
    settleRenameOutcome(true, { ...h, confirm: confirmWith('abort').confirm });
    expect(h.calls).toEqual([]);
  });

  it('declined (false): nothing happens, no reopen, no pill', () => {
    const h = renameHarness();
    settleRenameOutcome(false, { ...h, confirm: confirmWith('abort').confirm });
    expect(h.calls).toEqual([]);
    expect(get(h.hints.nameHint)).toBeNull();
    expect(get(h.hints.refusedHint)).toBeNull();
  });

  it('retry from the dialog: reopens the input, no pill', () => {
    const h = renameHarness();
    settleRenameOutcome('retry', { ...h, confirm: confirmWith('alter').confirm });
    expect(h.calls).toEqual(['reopen']);
    expect(get(h.hints.nameHint)).toBeNull();
  });

  it('retry under the "pick another name" setting says why beside the reopened input', () => {
    const h = renameHarness();
    settleRenameOutcome('retry', { ...h, confirm: confirmWith('alter', 'alter').confirm });
    expect(h.calls).toEqual(['reopen']);
    expect(get(h.hints.nameHint)).toBe(NAME_TAKEN_HINT);
  });

  it('refused: says why where the input was', () => {
    const h = renameHarness();
    h.hints.noteInputRect(RECT);
    settleRenameOutcome('refused', { ...h, confirm: confirmWith('abort', 'abort').confirm });
    expect(h.calls).toEqual([]);
    expect(get(h.hints.refusedHint)).toEqual({ text: NOT_RENAMED_HINT, rect: RECT });
  });

});

// a cell can show a title while rename edits the filename; synth-core's syncedTitle is the rule
describe('renameNote', () => {

  it('says the title stays when it is custom', () => {
    expect(renameNote('Reading List', 'i.read', 'i.books', 'Title Case')).toBe('renaming file, title stays "Reading List"');
  });

  it('says what the title becomes when it follows the filename', () => {
    expect(renameNote('Old Note', 'old note', 'new note', 'Title Case')).toBe('renaming file, title becomes "New Note"');
  });

  it('says the title stays when the vault has no title rule', () => {
    expect(renameNote('Old Note', 'old note', 'new note', 'none')).toBe('renaming file, title stays "Old Note"');
  });

  it('reads the input trimmed', () => {
    expect(renameNote('Old Note', 'old note', '  new note ', 'Title Case')).toBe('renaming file, title becomes "New Note"');
  });

  it('says a following title follows before there is a new name to show', () => {
    expect(renameNote('Old Note', 'old note', 'old note', 'Title Case')).toBe('renaming file, title follows filename');
    expect(renameNote('Old Note', 'old note', '  ', 'Title Case')).toBe('renaming file, title follows filename');
  });

  it('says a following title follows when the new name reads the same', () => {
    expect(renameNote('Old Note', 'old note', 'old-note', 'Title Case')).toBe('renaming file, title follows filename');
  });

  it('says a custom title stays before anything is typed', () => {
    expect(renameNote('Reading List', 'i.read', 'i.read', 'Title Case')).toBe('renaming file, title stays "Reading List"');
  });

  it('says nothing when the cell already shows the filename', () => {
    expect(renameNote('i.read', 'i.read', 'i.books', 'Title Case')).toBeNull();
  });

  it('says nothing for an empty label', () => {
    expect(renameNote('', 'i.read', 'i.books', 'Title Case')).toBeNull();
  });

});
