/**
 * tests for the daily-note seam (the calendar button's open-or-create flow):
 * resolve the configured doctype (default 'daily-note') → today's YYYY-MM-DD is
 * the base name (doctype affixes decorate it) → open if the note exists, else
 * create via the add command at the doctype's path
 */
import { describe, it, expect, vi } from 'vitest';
import { dailyNoteName, openDailyNote, dailyBeforeCreate, dailyJotTarget, dailyCandidateNames, DEFAULT_DAILY_DOCTYPE, type DailyNoteDeps, type DailyRuleDeps } from '$lib/gui/tools/daily/daily';
import { myco, ripple } from '@wikibonsai/synth-core';
import type { almanac, kernel } from '@wikibonsai/synth-core';

function makeDeps(
  doctypes: Record<string, almanac.DocOpts>,
  opts: { existing?: string[]; configured?: string } = {},
) {
  const create = vi.fn(async (_path: string, _content: string) => {});
  const config = {
    docTypeOpts: () => doctypes,
  };
  const platform = {
    path: { join: async (...parts: string[]) => parts.join('/') },
  };
  // mirror the real cmd.add: PLAN via the pure ripple-sync planner, then EXECUTE
  // the plan through create() — keeps daily's create-path assertions (path + scaffold content).
  const add = vi.fn(async (name: string, o?: { doctype?: string }): Promise<kernel.CmdReturns<'add'>> => {
    // a no-doctype name gets the command's default root scaffold
    // (content unasserted here — the command's own specs cover it)
    if (!o?.doctype) {
      return { name, uri: `/vault/${name}.md`, status: 'created' };
    }
    const planCfg: ripple.DocTypeConfig = {
      docTypeOpts: doctypes,
      templateDir: '/template/',
      templatePrefix: 't.',
      resolveDocType: () => 'default',
    };
    const createDeps: ripple.CreateDeps = {
      vaultPath: '/vault',
      now: new Date(),
      joinPath: (...parts: string[]): string => parts.join('/'),
      readTemplate: async (): Promise<string | undefined> => undefined,
    };
    const plan: ripple.CreatePlan = await ripple.createFromDocType({ doctype: o.doctype, name }, planCfg, createDeps);
    // no beforeCreate hook here, so the planner only creates (as in cmd.add)
    if (plan.op === ripple.DIVERT) throw new Error(`unexpected plan op '${plan.op}'`);
    // the doc's text as the add command writes it
    await create(plan.uri, myco.mkdn.write([plan], {}).created[plan.uri]);
    return { name: plan.name, uri: plan.uri, status: 'created' };
  });
  const deps: DailyNoteDeps = {
    config,
    cmd: { add },
    platform,
    vaultPath: () => '/vault',
    resolveUri: (filename: string) =>
      (opts.existing ?? []).includes(filename) ? `/vault/${filename}.md` : null,
    dailyDoctype: () => opts.configured,
  };
  return { deps, create, add };
}

/** 2026-08-10 in LOCAL time (month is 0-indexed) */
const TODAY: Date = new Date(2026, 7, 10);

describe('dailyNoteName', () => {

  it('formats the local date as YYYY-MM-DD (zero-padded)', () => {
    expect(dailyNoteName(new Date(2026, 7, 10))).toBe('2026-08-10');
    expect(dailyNoteName(new Date(2026, 0, 5))).toBe('2026-01-05');
  });

});

describe('openDailyNote', () => {

  it('exposes daily-note as the default doctype', () => {
    expect(DEFAULT_DAILY_DOCTYPE).toBe('daily-note');
  });

  // B2: the calendar was overriding the doctype's `stem` by passing its own date name.
  // The doctype's stem now has the final say (the calendar just supplies the date).
  it('a doctype `stem` overrides the calendar date name (doctype has final say)', async () => {
    const { deps, create } = makeDeps({ 'daily-note': { path: '/log/', stem: ':year' } });
    const res = await openDailyNote(deps, TODAY);
    expect(res.filename).toMatch(/^\d{4}$/);   // a year via :year, NOT the 2026-08-10 date name
    expect(res.filename).not.toContain('-');
    const [path] = create.mock.calls[0];
    expect(path).toMatch(/^\/vault\/log\/\d{4}\.md$/);
  });

  it('opens an existing daily note without creating', async () => {
    const { deps, create } = makeDeps(
      { 'daily-note': { path: '/log/' } },
      { existing: ['2026-08-10'] },
    );
    const res = await openDailyNote(deps, TODAY);
    expect(res).toEqual({ filename: '2026-08-10', created: false });
    expect(create).not.toHaveBeenCalled();
  });

  it('creates today\'s note via the daily-note doctype (date = base name)', async () => {
    const { deps, create } = makeDeps({
      'daily-note': { path: '/log/', attrs: ['title', 'ctime'] },
    });
    const res = await openDailyNote(deps, TODAY);
    expect(res).toEqual({ filename: '2026-08-10', created: true });
    expect(create).toHaveBeenCalledTimes(1);
    const [path, content] = create.mock.calls[0];
    expect(path).toBe('/vault/log/2026-08-10.md');
    expect(content).toContain(': title :: 2026-08-10');
  });

  it('lets a configured doctype\'s affixes decorate the date', async () => {
    const { deps, create } = makeDeps(
      { log: { path: '/log/', prefix: 'log.' } },
      { configured: 'log' },
    );
    const res = await openDailyNote(deps, TODAY);
    expect(res).toEqual({ filename: 'log.2026-08-10', created: true });
    expect(create.mock.calls[0][0]).toBe('/vault/log/log.2026-08-10.md');
  });

  it('opens an existing BARE-date note even when the doctype decorates (search before create)', async () => {
    // e.g. the note was created earlier via the bare fallback (root 2026-08-10.md),
    // and the vault has since gained a decorating doctype — the button must FIND
    // the existing note, not create a decorated sibling.
    const { deps, create } = makeDeps(
      { log: { path: '/log/', prefix: 'log.' } },
      { configured: 'log', existing: ['2026-08-10'] },
    );
    const res = await openDailyNote(deps, TODAY);
    expect(res).toEqual({ filename: '2026-08-10', created: false });
    expect(create).not.toHaveBeenCalled();
  });

  it('checks existence against the DECORATED filename', async () => {
    const { deps, create } = makeDeps(
      { log: { path: '/log/', prefix: 'log.' } },
      { configured: 'log', existing: ['log.2026-08-10'] },
    );
    const res = await openDailyNote(deps, TODAY);
    expect(res).toEqual({ filename: 'log.2026-08-10', created: false });
    expect(create).not.toHaveBeenCalled();
  });

  it('throws when an EXPLICITLY configured doctype is missing (surface the misconfig)', async () => {
    const { deps } = makeDeps({}, { configured: 'log' });
    await expect(openDailyNote(deps, TODAY)).rejects.toThrow(/log/);
  });

  it('falls back to a bare root note THROUGH the add command when the default doctype is absent', async () => {
    const { deps, create, add } = makeDeps({});
    const res = await openDailyNote(deps, TODAY);
    expect(res).toEqual({ filename: '2026-08-10', created: true });
    // the command plans the scaffold (title + id + birth attrs); never the raw create
    expect(add).toHaveBeenCalledWith('2026-08-10');
    expect(create).not.toHaveBeenCalled();
  });

  it('bare fallback opens an existing note without creating', async () => {
    const { deps, create, add } = makeDeps({}, { existing: ['2026-08-10'] });
    const res = await openDailyNote(deps, TODAY);
    expect(res).toEqual({ filename: '2026-08-10', created: false });
    expect(create).not.toHaveBeenCalled();
    expect(add).not.toHaveBeenCalled();
  });

  it('a taken name on create opens the file holding it (doctype path)', async () => {
    const { deps, add } = makeDeps({ 'daily-note': { path: '/log/' } });
    add.mockResolvedValueOnce({ name: '2026-08-10', uri: '/vault/elsewhere/2026-08-10.md', status: 'exists' });
    const res = await openDailyNote(deps, TODAY);
    expect(res).toEqual({ filename: '2026-08-10', created: false });
  });

  it('a taken name on create opens the file holding it (bare fallback)', async () => {
    const { deps, add } = makeDeps({});
    add.mockResolvedValueOnce({ name: '2026-08-10', uri: '/vault/elsewhere/2026-08-10.md', status: 'exists' });
    const res = await openDailyNote(deps, TODAY);
    expect(res).toEqual({ filename: '2026-08-10', created: false });
  });

  it('any other create failure still rejects', async () => {
    const { deps, add } = makeDeps({ 'daily-note': { path: '/log/' } });
    add.mockRejectedValueOnce(new Error('disk full'));
    await expect(openDailyNote(deps, TODAY)).rejects.toThrow('disk full');
  });

  it('throws when no vault is open', async () => {
    const { deps } = makeDeps({ 'daily-note': { path: '/log/' } });
    deps.vaultPath = () => '';
    await expect(openDailyNote(deps, TODAY)).rejects.toThrow(/vault/);
  });

});

// D1 singleton-per-day rule: a beforeCreate hook the app injects into createDoc, so the
// WIZARD (and any create path) diverts to today's note — not just the calendar button.
describe('dailyBeforeCreate (D1 get-or-create rule)', () => {

  function ruleDeps(doctypes: Record<string, almanac.DocOpts>, existing: string[] = [], configured?: string): DailyRuleDeps {
    return {
      docTypeOpts: () => doctypes,
      dailyDoctype: () => configured,
      resolveUri: (filename: string) => (existing.includes(filename) ? `/vault/${filename}.md` : null),
    };
  }

  it('diverts a daily-doctype create to today’s existing note', () => {
    // the hook computes candidates for "now" (not injectable), so assert vs today's real name
    const today: string = dailyNoteName();
    const hook = dailyBeforeCreate(ruleDeps({ 'daily-note': { path: '/log/' } }, [today]));
    expect(hook('daily-note', '')).toEqual({ divert: { path: `/vault/${today}.md`, filename: today } });
  });

  it('returns null when today’s note does not exist yet (proceed to create)', () => {
    const hook = dailyBeforeCreate(ruleDeps({ 'daily-note': { path: '/log/' } }, []));
    expect(hook('daily-note', '')).toBeNull();
  });

  it('ignores non-daily doctypes (only the daily doctype is singleton-per-day)', () => {
    const hook = dailyBeforeCreate(ruleDeps({ 'daily-note': { path: '/log/' }, entry: { path: '/e/' } }, [dailyNoteName()]));
    expect(hook('entry', 'whatever')).toBeNull();
  });

  it('honors a configured daily doctype name', () => {
    const today: string = dailyNoteName();
    const hook = dailyBeforeCreate(ruleDeps({ log: { path: '/log/' } }, [today], 'log'));
    expect(hook('log', '')).toEqual({ divert: { path: `/vault/${today}.md`, filename: today } });
  });

});

describe('dailyCandidateNames', () => {

  it('a decorating doctype yields the decorated name then the bare date', () => {
    const names = dailyCandidateNames(() => ({ 'daily-note': { path: '/log/', prefix: 'log.' } }), 'daily-note', TODAY);
    expect(names).toEqual(['log.2026-08-10', '2026-08-10']);
  });

  it('a `stem` doctype yields the stem name then the bare date', () => {
    const names = dailyCandidateNames(() => ({ 'daily-note': { path: '/log/', stem: ':year' } }), 'daily-note', TODAY);
    expect(names).toEqual(['2026', '2026-08-10']);
  });

  it('no doctype → the bare date only', () => {
    const names = dailyCandidateNames(() => ({}), 'daily-note', TODAY);
    expect(names).toEqual(['2026-08-10']);
  });

});

describe('dailyJotTarget', () => {

  const DATE: Date = new Date(2026, 10, 6);
  const deps = (types: Record<string, unknown>, known: string[] = [], configured?: string): DailyRuleDeps => ({
    docTypeOpts: () => types,
    dailyDoctype: () => configured,
    resolveUri: (n: string): string | null => (known.includes(n) ? `/v/${n}.md` : null),
  });

  it('a doctype with no stem takes the date as the filename', () => {
    expect(dailyJotTarget(deps({ 'daily-note': { path: '/d/' } }), DATE)).toEqual({ doctype: 'daily-note', name: '2026-11-06' });
  });

  it('a stem leaves the name to the command', () => {
    expect(dailyJotTarget(deps({ 'daily-note': { stem: ':date' } }), DATE)).toEqual({ doctype: 'daily-note' });
  });

  it('an existing note wins, decorated or bare', () => {
    expect(dailyJotTarget(deps({ log: { prefix: 'log.' } }, ['log.2026-11-06'], 'log'), DATE)).toEqual({ name: 'log.2026-11-06' });
    expect(dailyJotTarget(deps({ log: { prefix: 'log.' } }, ['2026-11-06'], 'log'), DATE)).toEqual({ name: '2026-11-06' });
  });

  it('no daily doctype in the vault: a plain note under the date', () => {
    expect(dailyJotTarget(deps({}), DATE)).toEqual({ name: '2026-11-06' });
  });

  it('failure: a configured doctype the vault lacks throws', () => {
    expect(() => dailyJotTarget(deps({}, [], 'nope'), DATE)).toThrow('"nope" not found');
  });

});
