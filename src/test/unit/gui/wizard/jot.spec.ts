/**
 * wizard `jot <text>`: the palette's line grammar. The capture itself is `cmd.jot`
 * (feat/jot.spec.ts drives it end to end)
 */
import { describe, it, expect } from 'vitest';
import { jotArgs, namedJotTarget, parseJot, showJotEntry } from '$lib/gui/wizard/jot';
import type { JotArgDeps } from '$lib/gui/wizard/jot';

describe('parseJot', () => {

  it('returns the note after `jot` (optional `>` prefix, trims)', () => {
    expect(parseJot('jot buy milk')).toBe('buy milk');
    expect(parseJot('>jot buy milk')).toBe('buy milk');
    expect(parseJot('> jot buy milk')).toBe('buy milk');   // the seeded form
    expect(parseJot('   jot   buy milk  ')).toBe('buy milk');
    expect(parseJot('jot foo')).toBe('foo'); // single token is a valid note now
  });

  it('is null for empty / non-jot input', () => {
    expect(parseJot('jot')).toBeNull();
    expect(parseJot('jot   ')).toBeNull();
    expect(parseJot('journal entry')).toBeNull();
    expect(parseJot('find x')).toBeNull();
  });

});

describe('showJotEntry', () => {

  it('shows on empty palette and while typing a jot line; hidden otherwise', () => {
    expect(showJotEntry('')).toBe(true);
    expect(showJotEntry('jot foo')).toBe(true);
    expect(showJotEntry('save')).toBe(false);
  });

});

function argDeps(over: Partial<JotArgDeps> = {}): JotArgDeps {
  return {
    exists: (): boolean => false,
    target: (): string => 'inbox',
    dailyTarget: (): { doctype?: string; name?: string } => ({ doctype: 'daily-note', name: '2026-11-06' }),
    ...over,
  };
}

describe('namedJotTarget', () => {

  it('takes the first token when it resolves', () => {
    expect(namedJotTarget('todos buy milk', () => true)).toEqual({ name: 'todos', text: 'buy milk' });
  });

  it('is null when the first token does not resolve, or there is only one word', () => {
    expect(namedJotTarget('todos buy milk', () => false)).toBeNull();
    expect(namedJotTarget('todos', () => true)).toBeNull();
  });

});

describe('jotArgs', () => {

  it('a resolving first word is the filename', () => {
    expect(jotArgs(argDeps({ exists: () => true }), 'todos buy milk')).toEqual(['buy milk', { name: 'todos' }]);
  });

  it('the inbox target leaves the note to the command', () => {
    expect(jotArgs(argDeps(), 'a thought')).toEqual(['a thought']);
  });

  it('the daily-note target takes the daily note', () => {
    expect(jotArgs(argDeps({ target: () => 'daily-note' }), 'a thought'))
      .toEqual(['a thought', { doctype: 'daily-note', name: '2026-11-06' }]);
  });

  it('failure: a daily misconfig rejects, the line never falls to the inbox', () => {
    const dailyTarget = (): never => { throw new Error('daily-note: doctype "x" not found'); };
    expect(() => jotArgs(argDeps({ target: () => 'daily-note', dailyTarget }), 'a thought')).toThrow('not found');
  });

});
