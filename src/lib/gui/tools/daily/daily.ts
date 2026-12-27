/**
 * daily note — the seam behind the activity bar's calendar button.
 *
 * Today's date (local YYYY-MM-DD) is the note's BASE NAME; the configured
 * doctype (settings.dailyNote.doctype, default 'daily-note') supplies the home
 * path, affixes, attr schema, and template. So the almanac default 'daily-note'
 * doctype (no affixes) yields `2026-01-01.md`, while a vault pointing at e.g. a
 * `log` doctype with `prefix = "log."` yields `log.2026-01-01.md`.
 *
 * Open-or-create: if the (affixed) filename already resolves in the vault, just
 * report it — the caller opens it; otherwise create via the add command (doctype-aware;
 * stamps the durable id and ctime). A taken name on create opens the file holding it.
 *
 * Pure-ish + fully injectable, same shape as wizard-create
 */
import { almanac } from '@wikibonsai/synth-core';
import type { kernel, ripple } from '@wikibonsai/synth-core';

export const DEFAULT_DAILY_DOCTYPE: string = 'daily-note';

export interface DailyNoteDeps {
  config: {
    docTypeOpts: () => Record<string, unknown>;  // the config core's accessor
  };
  /** the add command: placement + scaffold + id/timestamps; the bare-root fallback rides it too */
  cmd: Pick<kernel.Cmds, 'add'>;
  platform: {
    path: { join: (...parts: string[]) => Promise<string> };
  };
  vaultPath: () => string;
  /** resolve a filename to an existing vault uri (caudex.getUri); null = not in vault */
  resolveUri: (filename: string) => string | null;
  /** the configured daily doctype name (settings.dailyNote.doctype); undefined = default */
  dailyDoctype: () => string | undefined;
}

export interface DailyNoteResult {
  filename: string;  // base name (no .md) — open via navigate.openByFilename
  created: boolean;  // true when the note was just created
}

/** local date as YYYY-MM-DD — the daily note's base name */
export function dailyNoteName(date: Date = new Date()): string {
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * the filename(s) a daily note for `date` could carry under `doctypeName`, in search order:
 * the doctype-DECORATED name (its `stem`, or the bare date + prefix/suffix affixes) then the
 * bare date — a note may pre-date the vault gaining a decorating doctype. No doctype → the
 * bare date only. This is the "find today's" address set both the calendar seam and the D1
 * singleton rule resolve against (ONE derivation, no drift)
 */
export function dailyCandidateNames(
  docTypeOpts: () => Record<string, unknown>,
  doctypeName: string,
  date: Date = new Date(),
): string[] {
  const name: string = dailyNoteName(date);
  const docOpts: almanac.DocOpts | undefined = docTypeOpts()[doctypeName] as almanac.DocOpts | undefined;
  if (!docOpts) return [name];
  const base: string = docOpts.stem ? almanac.fillPlaceholderData(docOpts.stem, { date }) : name;
  const { filename } = almanac.scaffold({ ...docOpts, attrs: [] }, base, { placeholder: { date } });
  return [...new Set([filename, name])];
}

/** the deps the D1 daily rule needs — a lean slice of DailyNoteDeps (query only, no create) */
export interface DailyRuleDeps {
  docTypeOpts: () => Record<string, unknown>;
  dailyDoctype: () => string | undefined;
  resolveUri: (filename: string) => string | null;
}

/**
 * D1 (design--doctype-rules.md): the daily doctype is singleton-per-day. This is the
 * `beforeCreate` hook the app injects into createDoc — a create of the daily doctype DIVERTS
 * to today's existing note when one already resolves ("creation diverts to open"), so the
 * WIZARD and every other create path enforce one-per-day, not just the calendar button.
 * The tool owns the query; synth-core only calls the hook
 */
export function dailyBeforeCreate(deps: DailyRuleDeps): (doctype: string, name: string) => ripple.BeforeCreateResult {
  return (doctype: string): ripple.BeforeCreateResult => {
    const dailyType: string = deps.dailyDoctype() || DEFAULT_DAILY_DOCTYPE;
    if (doctype !== dailyType) return null;
    for (const candidate of dailyCandidateNames(deps.docTypeOpts, doctype)) {
      const uri: string | null = deps.resolveUri(candidate);
      if (uri) return { divert: { path: uri, filename: candidate } };
    }
    return null;
  };
}

/**
 * where a catch-all jot lands today: an existing note by name, else the doctype that makes
 * one. A stem names the note itself; otherwise the date does. A configured doctype that's
 * missing is a misconfig. Same address set as the D1 rule
 */
export function dailyJotTarget(deps: DailyRuleDeps, date: Date = new Date()): { doctype?: string; name?: string } {
  const configured: string | undefined = deps.dailyDoctype();
  const doctype: string = configured || DEFAULT_DAILY_DOCTYPE;
  const docOpts: almanac.DocOpts | undefined = deps.docTypeOpts()[doctype] as almanac.DocOpts | undefined;
  if (configured && !docOpts) throw new Error(`daily-note: doctype "${configured}" not found in t.doc.toml`);
  const found: string | undefined = dailyCandidateNames(deps.docTypeOpts, doctype, date).find((name: string): boolean => deps.resolveUri(name) !== null);
  if (found) return { name: found };
  if (!docOpts) return { name: dailyNoteName(date) };
  return docOpts.stem ? { doctype } : { doctype, name: dailyNoteName(date) };
}

export async function openDailyNote(
  deps: DailyNoteDeps,
  date: Date = new Date(),
): Promise<DailyNoteResult> {
  if (!deps.vaultPath()) throw new Error('daily-note: no vault open');

  const name: string = dailyNoteName(date);
  const configured: string | undefined = deps.dailyDoctype();
  const doctypeName: string = configured || DEFAULT_DAILY_DOCTYPE;
  const docOpts: almanac.DocOpts | undefined =
    deps.config.docTypeOpts()[doctypeName] as almanac.DocOpts | undefined;

  if (!docOpts) {
    // an EXPLICITLY configured doctype that's missing is a misconfig — surface it
    if (configured) {
      throw new Error(`daily-note: doctype "${configured}" not found in t.doc.toml`);
    }
    // vault ships no daily-note doctype — fall back to a bare YYYY-MM-DD.md through
    // the add COMMAND: the plan carries the scaffold + id + birth attrs in
    // the vault's own caml style — no file-ops-side stamping, no hand-built content
    if (deps.resolveUri(name)) return { filename: name, created: false };
    return createOrOpen(() => deps.cmd.add(name));
  }

  // search FIRST, create only as the fallback: today's note may exist under the decorated
  // name OR the bare date (e.g. created earlier via the root fallback, before the vault
  // gained a decorating doctype) — never create a sibling. Same address set as the D1 rule.
  for (const candidate of dailyCandidateNames(deps.config.docTypeOpts, doctypeName, date)) {
    if (deps.resolveUri(candidate)) return { filename: candidate, created: false };
  }

  // create: with a `stem`, pass NO name so the command generates via the stem (doctype wins);
  // otherwise the date is the name.
  return createOrOpen(() => deps.cmd.add(docOpts.stem ? '' : name, { doctype: doctypeName }));
}

export interface DailyOpenDeps {
  note: DailyNoteDeps;
  /** open a vault note by filename (navigate.openByFilename) */
  open: (filename: string) => Promise<void>;
  /** tell the user the daily note failed, and why (the toast stack) */
  fail: (title: string, error: unknown) => void;
}

/**
 * the calendar button: open today's note, creating it first if needed. A failure tells
 * the user why
 */
export async function openDaily(deps: DailyOpenDeps, date: Date = new Date()): Promise<void> {
  try {
    const { filename } = await openDailyNote(deps.note, date);
    await deps.open(filename);
  } catch (e) {
    deps.fail('Could not open the daily note', e);
  }
}

/** a taken name means today's note already exists somewhere: open the file holding it */
async function createOrOpen(add: () => Promise<kernel.CmdReturns<'add'>>): Promise<DailyNoteResult> {
  const res: kernel.CmdReturns<'add'> = await add();
  return { filename: res.name, created: res.status !== 'exists' };
}
