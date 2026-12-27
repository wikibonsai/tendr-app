/**
 * tests the TOML StreamLanguage tokenizer (lang/toml.ts) — resolve.spec.ts only
 * checks that `.toml` routes to this language; here we exercise the tokenizer
 * itself by parsing docs and reading the token nodes out of the syntax tree
 * (stream tokens surface as tree nodes named by their token string).
 *
 * toml.ts has no throw/catch branches — its failure tier is malformed input:
 * the tokenizer must degrade predictably and never crash
 */
import { describe, it, expect } from 'vitest';
import { EditorState } from '@codemirror/state';
import { ensureSyntaxTree } from '@codemirror/language';
import { tomlLanguage } from '$lib/gui/tools/editor/codemirror/lang/toml';

interface Token { name: string; text: string; }

/** parse and return [name, text] tokens; retry-loudly, same as resolve.spec.ts */
function tokensFor(doc: string): Token[] {
  const s: EditorState = EditorState.create({ doc, extensions: [tomlLanguage] });
  let parsed = false;
  for (let i = 0; i < 20; i++) {
    if (ensureSyntaxTree(s, s.doc.length, 5000) !== null) { parsed = true; break; }
  }
  if (!parsed) throw new Error('toml parse did not complete — cannot test tokenizer');
  const out: Token[] = [];
  ensureSyntaxTree(s, s.doc.length, 5000)!.iterate({
    enter: (n) => {
      if (n.name === 'Document') return;
      out.push({ name: n.name, text: s.doc.sliceString(n.from, n.to) });
    },
  });
  return out;
}

const pairs = (doc: string): [string, string][] => tokensFor(doc).map(t => [t.name, t.text]);

// success paths

describe('toml tokenizer (success)', () => {

  it('key = "string" → propertyName / operator / string', () => {
    expect(pairs('key = "value"')).toEqual([
      ['propertyName', 'key'],
      ['operator', '='],
      ['string', '"value"'],
    ]);
  });

  it('[table] and [[array-of-tables]] → heading', () => {
    expect(pairs('[table]')).toEqual([['heading', '[table]']]);
    expect(pairs('[[products]]')).toEqual([['heading', '[[products]]']]);
  });

  it('# comments, full-line and trailing', () => {
    expect(pairs('# a note')).toEqual([['comment', '# a note']]);
    expect(pairs('k = 1 # trailing')).toEqual([
      ['propertyName', 'k'],
      ['operator', '='],
      ['number', '1'],
      ['comment', '# trailing'],
    ]);
  });

  it('booleans', () => {
    expect(pairs(
      'a = true\n'
    + 'b = false',
    ).filter(([n]) => n === 'bool')).toEqual([
      ['bool', 'true'],
      ['bool', 'false'],
    ]);
  });

  it('every number form: int, float, exponent, underscores, hex, oct, bin, inf, nan', () => {
    const doc = [
      'a = 42', 'b = -17', 'c = 3.14', 'd = 6.02e-23', 'e = 1_000_000',
      'f = 0xDEADbeef', 'g = 0o755', 'h = 0b1010', 'i = +inf', 'j = nan',
    ].join('\n');
    expect(pairs(doc).filter(([n]) => n === 'number').map(([, t]) => t)).toEqual([
      '42', '-17', '3.14', '6.02e-23', '1_000_000', '0xDEADbeef', '0o755', '0b1010', '+inf', 'nan',
    ]);
  });

  it('ISO 8601 dates and datetimes tokenize as number', () => {
    const doc = 'a = 2024-01-15\n'
              + 'b = 2024-01-15T10:30:00Z\n'
              + 'c = 2024-01-15 10:30:00.123+02:00';
    expect(pairs(doc).filter(([n]) => n === 'number').map(([, t]) => t)).toEqual([
      '2024-01-15',
      '2024-01-15T10:30:00Z',
      '2024-01-15 10:30:00.123+02:00',
    ]);
  });

  it("'literal strings'", () => {
    expect(pairs("k = 'literal'")).toEqual([
      ['propertyName', 'k'],
      ['operator', '='],
      ['string', "'literal'"],
    ]);
  });

  it('dotted keys: both segments are propertyName, dot is punctuation', () => {
    expect(pairs('a.b = 1')).toEqual([
      ['propertyName', 'a'],
      ['punctuation', '.'],
      ['propertyName', 'b'],
      ['operator', '='],
      ['number', '1'],
    ]);
  });

  it('inline tables: braces and commas are punctuation, inner keys are propertyName', () => {
    expect(pairs('t = {a = 1, b = 2}')).toEqual([
      ['propertyName', 't'],
      ['operator', '='],
      ['punctuation', '{'],
      ['propertyName', 'a'],
      ['operator', '='],
      ['number', '1'],
      ['punctuation', ','],
      ['propertyName', 'b'],
      ['operator', '='],
      ['number', '2'],
      ['punctuation', '}'],
    ]);
  });

  it('multi-line """basic""" strings span lines and release state after the close', () => {
    const toks = pairs(
      'k = """line one\n'
    + 'line two"""\n'
    + 'n = 1',
    );
    expect(toks.filter(([n]) => n === 'string').map(([, t]) => t)).toEqual(['"""line one', 'line two"""']);
    expect(toks).toContainEqual(['number', '1']); // tokenizer state reset after close
  });

  it("multi-line '''literal''' strings behave the same", () => {
    const toks = pairs(
      "k = '''raw\n"
    + "still raw'''\n"
    + 'n = 2',
    );
    expect(toks.filter(([n]) => n === 'string').map(([, t]) => t)).toEqual(["'''raw", "still raw'''"]);
    expect(toks).toContainEqual(['number', '2']);
  });

  it('declares # line comments via languageData (feeds the toggleComment keymap)', () => {
    const s = EditorState.create({ doc: 'k = 1', extensions: [tomlLanguage] });
    expect(s.languageDataAt('commentTokens', 0)).toEqual([{ line: '#' }]);
  });

});

// edge cases

describe('toml tokenizer (edge)', () => {

  it('escaped quotes stay inside one string token', () => {
    expect(pairs('k = "a\\"b"')).toContainEqual(['string', '"a\\"b"']);
  });

  it('bare words in value position are NOT keys (no token)', () => {
    expect(pairs('k = abc')).toEqual([
      ['propertyName', 'k'],
      ['operator', '='],
    ]);
  });

  it('blank/whitespace-only input yields no tokens', () => {
    expect(pairs('')).toEqual([]);
    expect(pairs(
      '   \n'
    + '\t\n',
    )).toEqual([]);
  });

  // PIN (current behavior, reported): the [table] branch is not line-anchored,
  // so an ARRAY VALUE `[1, 2]` tokenizes as a heading instead of punctuation +
  // numbers. Cosmetic, but it paints array values in the heading color.
  it('arrays in value position currently tokenize as heading (table branch not line-anchored)', () => {
    expect(pairs('arr = [1, 2]')).toEqual([
      ['propertyName', 'arr'],
      ['operator', '='],
      ['heading', '[1, 2]'],
    ]);
  });

});

// failure paths: malformed input degrades, never crashes

describe('toml tokenizer (failure: malformed input)', () => {

  // PIN (current behavior, reported): TOML basic strings are single-line per
  // spec; the tokenizer carries an unterminated quote across lines via
  // state.inString instead of flagging it — permissive, invalid toml paints
  // like a valid string.
  it('an unterminated "string flows across the newline (permissive continuation)', () => {
    expect(pairs(
      'k = "abc\n'
    + 'd" e',
    ).filter(([n]) => n === 'string').map(([, t]) => t))
      .toEqual(['"abc', 'd"']);
  });

  it('continuation lines honor escapes and keep flowing until the real close', () => {
    // line2 escapes a quote then hits eol unclosed; line3 finally closes
    expect(pairs(
      'k = "a\n'
    + 'b\\" q\n'
    + 'c" done',
    ).filter(([n]) => n === 'string').map(([, t]) => t))
      .toEqual(['"a', 'b\\" q', 'c"']);
  });

  it("an unterminated 'literal string stays a string token to end of line", () => {
    expect(pairs("k = 'abc").filter(([n]) => n === 'string').map(([, t]) => t)).toEqual(["'abc"]);
  });

  it('a lone quote at end of input stays a string token (no crash)', () => {
    expect(pairs('k = "')).toContainEqual(['string', '"']);
  });

  it('a dangling escape at end of line does not crash', () => {
    expect(pairs('k = "ab\\').filter(([n]) => n === 'string').map(([, t]) => t)).toEqual(['"ab\\']);
  });

  it('an unclosed [table heading runs to end of line', () => {
    expect(pairs('[no-close')).toEqual([['heading', '[no-close']]);
  });

  it('an unterminated """multi-line string consumes the rest of the doc as string', () => {
    expect(pairs(
      'k = """abc\n'
    + 'more\n',
    ).filter(([n]) => n === 'string').map(([, t]) => t))
      .toEqual(['"""abc', 'more']);
  });

  it('junk characters fall through without tokens or crashes', () => {
    expect(pairs('@@@ %% ;;')).toEqual([]);
  });

});
