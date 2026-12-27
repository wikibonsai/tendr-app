/**
 * tests for the Wizard's pure selection/navigation semantics (../wizard). Document
 * creation lives in @wikibonsai/ripple-sync (see that package's test/create.spec.ts)
 */
import { describe, it, expect } from 'vitest';
import { navCount, stepIndex, resolveTarget, detectPrefixDoctype, rankFileHits, type FileHit, type WizardNavState } from '$lib/gui/wizard/wizard';

describe('wizard: navigation', () => {

  const fileMode = (fileCount: number): WizardNavState =>
    ({ createPicking: false, mode: 'file', fileCount, doctypeCount: 4, resultCount: 0 });
  const picking = (doctypeCount: number): WizardNavState =>
    ({ createPicking: true, mode: 'file', fileCount: 3, doctypeCount, resultCount: 0 });

  describe('navCount', () => {

    it('file mode adds one slot for the create footer', () => {
      expect(navCount(fileMode(3))).toBe(4);   // 3 files + footer
      expect(navCount(fileMode(0))).toBe(1);   // just the footer, even with no files
    });

    it('picker counts the doctypes', () => {
      expect(navCount(picking(5))).toBe(5);
    });

    it('other modes use resultCount', () => {
      expect(navCount({ createPicking: false, mode: 'command', fileCount: 0, doctypeCount: 4, resultCount: 7 })).toBe(7);
    });

  });

  describe('stepIndex (round-robin)', () => {

    it('wraps up from 0 to the last slot (→ the create footer in file mode)', () => {
      expect(stepIndex(0, navCount(fileMode(3)), -1)).toBe(3); // index 3 == footer (fileCount)
    });

    it('wraps down from the last slot back to 0', () => {
      expect(stepIndex(3, navCount(fileMode(3)), +1)).toBe(0);
    });

    it('steps normally in the middle', () => {
      expect(stepIndex(1, 4, +1)).toBe(2);
      expect(stepIndex(1, 4, -1)).toBe(0);
    });

    it('is a no-op with an empty set', () => {
      expect(stepIndex(0, 0, -1)).toBe(0);
    });

  });

  describe('resolveTarget', () => {

    it('the terminal slot in file mode is the create footer', () => {
      expect(resolveTarget(fileMode(3), 3)).toEqual({ kind: 'create-footer' });
    });

    it('a file index resolves to that file', () => {
      expect(resolveTarget(fileMode(3), 1)).toEqual({ kind: 'file', index: 1 });
    });

    it('in the picker, an index resolves to that doctype', () => {
      expect(resolveTarget(picking(4), 2)).toEqual({ kind: 'doctype', index: 2 });
      expect(resolveTarget(picking(4), 4)).toBeNull(); // out of range
    });

    it('non-file modes resolve to a plain result', () => {
      const s: WizardNavState = { createPicking: false, mode: 'content', fileCount: 0, doctypeCount: 4, resultCount: 5 };
      expect(resolveTarget(s, 2)).toEqual({ kind: 'result', index: 2 });
      expect(resolveTarget(s, 5)).toBeNull();
    });

  });

});

describe('wizard: detectPrefixDoctype (typed-name auto-detect)', () => {

  const DOCTYPES: Record<string, { path: string; prefix?: string }> = {
    doc: { path: '/' },
    index: { path: '/tree/index/', prefix: 'i.' },
    book: { path: '/books/', prefix: 'bk.' },
  };

  it('detects the doctype + prefix from a prefixed name', () => {
    expect(detectPrefixDoctype('i.foo', DOCTYPES)).toEqual({ doctype: 'index', prefix: 'i.' });
    expect(detectPrefixDoctype('bk.dune', DOCTYPES)).toEqual({ doctype: 'book', prefix: 'bk.' });
  });

  it('returns null for a name with no doctype prefix (→ the wizard opens the picker)', () => {
    expect(detectPrefixDoctype('my-note', DOCTYPES)).toBeNull();
    expect(detectPrefixDoctype('', DOCTYPES)).toBeNull();
  });

  it('longest matching prefix wins', () => {
    const nested = { idx: { prefix: 'i.' }, sub: { prefix: 'i.sub.' } };
    expect(detectPrefixDoctype('i.sub.thing', nested)).toEqual({ doctype: 'sub', prefix: 'i.sub.' });
  });

});

describe('wizard: rankFileHits (file-mode order)', () => {

  const DOCTYPES: Record<string, { path?: string; prefix?: string }> = {
    doc: { path: '/' },
    index: { path: '/tree/index/', prefix: 'i.' },
  };

  function note(filename: string): FileHit {
    return { filename, uri: `/v/${filename}.md`, zombie: false, file: false };
  }
  function plain(filename: string): FileHit {
    return { filename, uri: `/v/${filename}`, zombie: false, file: true };
  }
  function zombie(filename: string): FileHit {
    return { filename, uri: '', zombie: true, file: false };
  }
  function names(hits: FileHit[]): string[] {
    return hits.map((h: FileHit): string => h.filename);
  }

  it('an exact name ranks first, then the doctype-prefixed exact name', () => {
    const hits: FileHit[] = [note('already'), note('reading-list'), note('spread'), note('i.read'), note('read')];
    expect(names(rankFileHits(hits, 'read', DOCTYPES))).toEqual(['read', 'i.read', 'reading-list', 'spread', 'already']);
  });

  it('a name that starts with the term outranks one that only contains it', () => {
    const hits: FileHit[] = [note('bread'), note('readme')];
    expect(names(rankFileHits(hits, 'read', DOCTYPES))).toEqual(['readme', 'bread']);
  });

  it('a doctype-prefixed name that starts with the term ranks with the plain starts-with tier', () => {
    const hits: FileHit[] = [note('thread'), note('i.reading')];
    expect(names(rankFileHits(hits, 'read', DOCTYPES))).toEqual(['i.reading', 'thread']);
  });

  it('matching ignores case', () => {
    const hits: FileHit[] = [note('already'), note('Read')];
    expect(names(rankFileHits(hits, 'READ', DOCTYPES))).toEqual(['Read', 'already']);
  });

  it('a plain file matches on its stem, so read.pdf is exact', () => {
    const hits: FileHit[] = [note('already'), plain('read.pdf')];
    expect(names(rankFileHits(hits, 'read', DOCTYPES))).toEqual(['read.pdf', 'already']);
  });

  it('within a tier, the shorter name ranks first', () => {
    const hits: FileHit[] = [note('reading-list'), note('readme')];
    expect(names(rankFileHits(hits, 'read', DOCTYPES))).toEqual(['readme', 'reading-list']);
  });

  it('within a tier of equal length, notes come before plain files', () => {
    const hits: FileHit[] = [plain('read.png'), note('read')];
    expect(rankFileHits(hits, 'read', DOCTYPES).map((h: FileHit): boolean => h.file)).toEqual([false, true]);
  });

  it('a zombie with an exact name ranks with the exact matches', () => {
    const hits: FileHit[] = [note('already'), zombie('read')];
    expect(names(rankFileHits(hits, 'read', DOCTYPES))).toEqual(['read', 'already']);
  });

  it('a zombie after a doctype prefix ranks with the exact matches', () => {
    const hits: FileHit[] = [note('reading'), zombie('i.read')];
    expect(names(rankFileHits(hits, 'read', DOCTYPES))).toEqual(['i.read', 'reading']);
  });

  it('a live exact match comes before a zombie exact match', () => {
    const hits: FileHit[] = [zombie('read'), note('read')];
    expect(rankFileHits(hits, 'read', DOCTYPES).map((h: FileHit): boolean => h.zombie)).toEqual([false, true]);
  });

  it('a zombie that is not an exact match stays last', () => {
    const hits: FileHit[] = [zombie('reading'), note('already')];
    expect(names(rankFileHits(hits, 'read', DOCTYPES))).toEqual(['already', 'reading']);
  });

  it('does not mutate its input', () => {
    const hits: FileHit[] = [note('already'), note('read')];
    rankFileHits(hits, 'read', DOCTYPES);
    expect(names(hits)).toEqual(['already', 'read']);
  });

  it('an empty list stays empty', () => {
    expect(rankFileHits([], 'read', DOCTYPES)).toEqual([]);
  });

});
