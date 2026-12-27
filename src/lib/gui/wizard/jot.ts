/**
 * wizard `jot <text>`: the palette's line grammar. `jot <name> <text>` targets `<name>` when
 * it resolves to a real file; otherwise the WHOLE note lands in the configured catch-all
 * (`[jot].target`). `cmd.jot` does the capture (format, append or create, buffers flushed
 * before it plans). Pure + injectable so it unit-tests without Svelte
 */
import { twine } from '@wikibonsai/synth-core';
import type { kernel } from '@wikibonsai/synth-core';

/**
 * parse a wizard line `jot <text…>` (an optional leading `>` command prefix is allowed).
 * Returns the note text (everything after `jot `), or null when empty
 */
export function parseJot(input: string): string | null {
  const m: RegExpMatchArray | null = input.trim().replace(/^>\s*/, '').match(/^jot\s+([\s\S]+)$/);
  if (!m) return null;
  const note: string = m[1].trim();
  return note.length > 0 ? note : null;
}

/**
 * whether to surface the synthetic `jot` entry in the `>` command palette: when the
 * palette is empty or the user is typing a `jot …` line. `term` is already trimmed +
 * lower-cased by the caller. (jot takes args, so it isn't a hotkey-bound command.)
 */
export function showJotEntry(term: string): boolean {
  return term === '' || term.startsWith('jot');
}

/**
 * the first token when it names an existing file (+ the rest as the text), else null (the
 * whole note is a catch-all jot, no text lost)
 */
export function namedJotTarget(
  note: string,
  exists: (name: string) => boolean,
): { name: string; text: string } | null {
  const m: RegExpMatchArray | null = note.match(/^(\S+)\s+([\s\S]+)$/);
  return (m && exists(m[1])) ? { name: m[1], text: m[2].trim() } : null;
}

export interface JotArgDeps {
  exists: (name: string) => boolean;
  /** `[jot].target` */
  target: () => string;
  /** the daily catch-all's note (daily.ts dailyJotTarget) */
  dailyTarget: () => { doctype?: string; name?: string };
}

/** the `cmd.jot` arguments for a wizard line */
export function jotArgs(deps: JotArgDeps, note: string): [string, { doctype?: string; name?: string }?] {
  const named: { name: string; text: string } | null = namedJotTarget(note, deps.exists);
  if (named) return [named.text, { name: named.name }];
  return deps.target() === 'daily-note' ? [note, deps.dailyTarget()] : [note];
}

export interface JotRunDeps {
  args: JotArgDeps;
  /** `cmd.jot` does the capture */
  cmd: Pick<kernel.Cmds, 'jot'>;
  /** close the palette */
  close: () => void;
  /** files setting: open the note the jot landed in (default on) */
  autoOpen: () => boolean;
  /** open a vault note by filename (navigate.openByFilename) */
  open: (filename: string) => Promise<void>;
  /** tell the user the jot failed, and why (the toast stack) */
  fail: (title: string, error: unknown) => void;
}

/**
 * run a wizard jot line: capture, close the palette, then open the note when the files
 * setting says so. A failure keeps the palette open and tells the user why
 */
export async function runJot(deps: JotRunDeps, note: string): Promise<void> {
  try {
    const result: kernel.CmdReturns<'jot'> = await deps.cmd.jot(...jotArgs(deps.args, note));
    deps.close();
    if (deps.autoOpen()) await deps.open(twine.filename(result.uri));
  } catch (e) {
    deps.fail('Could not save the jot', e);
  }
}
