/**
 * tests for language resolution — `resolveLanguageExtensions(fname)` routes a
 * filename to its CodeMirror language stack by extension:
 *   - .yaml / .yml → yaml
 *   - .toml        → toml (the local StreamLanguage)
 *   - everything else (incl. .md / .mkdn / .markdown / no ext / unknown ext)
 *     → the wiki-markdown stack: yamlFrontmatter-wrapped markdown with GFM + the
 *     wibomd extensions + wikirefs + caml, so `[[links]]`, `: caml ::` attrs, and
 *     a `---` frontmatter block all parse (NOT stock lang-markdown).
 *
 * We assert by installing the returned extensions into an EditorState and reading
 * the resolved language / parsed node names — the same style as cm-fold.spec.ts
 */
import { describe, it, expect } from 'vitest';
import { EditorState } from '@codemirror/state';
import { language, ensureSyntaxTree } from '@codemirror/language';
import { resolveLanguageExtensions } from '$lib/gui/tools/editor/codemirror/lang/resolve';
import { tomlLanguage } from '$lib/gui/tools/editor/codemirror/lang/toml';

/**
 * state with `fname`'s language stack installed and the tree fully parsed. no view
 * in tests, so force the parse the facet/tree reads. ensureSyntaxTree's budget is
 * wall-clock — under full-suite worker contention a single call can return null
 * (an in-suite-only flake); retry until it completes and fail LOUDLY if it never does
 */
function stateFor(fname: string, doc: string): EditorState {
  const s: EditorState = EditorState.create({ doc, extensions: resolveLanguageExtensions(fname) });
  for (let i = 0; i < 20; i++) {
    if (ensureSyntaxTree(s, s.doc.length, 5000) !== null) { return s; }
  }
  throw new Error(`parse did not complete for "${fname}" — cannot test language resolution`);
}

/** the set of syntax-node type names present in `s`'s parsed tree */
function nodeNames(s: EditorState): Set<string> {
  const out = new Set<string>();
  ensureSyntaxTree(s, s.doc.length, 5000)!.iterate({ enter: (n) => { out.add(n.name); } });
  return out;
}

describe('resolveLanguageExtensions', () => {

  it('.yaml / .yml → the yaml language', () => {
    for (const fname of ['config.yaml', 'config.yml']) {
      const s = stateFor(fname, 'foo: bar\n');
      expect(s.facet(language)?.name).toBe('yaml');
    }
  });

  it('.toml → the local toml StreamLanguage', () => {
    const s = stateFor('config.toml', 'foo = "bar"\n');
    // resolve returns [tomlLanguage] directly — identity, not just a name (toml's
    // StreamLanguage carries an empty name).
    expect(s.facet(language)).toBe(tomlLanguage);
  });

  it('.md → the wiki-markdown stack (yamlFrontmatter-wrapped)', () => {
    const s = stateFor('note.md', 'x\n');
    expect(s.facet(language)?.name).toBe('yaml-frontmatter');
  });

  it('markdown aliases (.mkdn / .markdown) and no extension all resolve the same wiki-markdown stack', () => {
    for (const fname of ['note.mkdn', 'note.markdown', 'README', 'note']) {
      const s = stateFor(fname, 'x\n');
      expect(s.facet(language)?.name).toBe('yaml-frontmatter');
    }
  });

  it('an unknown extension falls through to wiki-markdown (not stock markdown)', () => {
    const s = stateFor('note.txt', '[[foo]]\n');
    // the fallthrough must be the WB stack — a bare [[ref]] parses to a WikiLink.
    const names = nodeNames(s);
    expect(names.has('WikiLink')).toBe(true);
    expect(names.has('WikiLinkTarget')).toBe(true);
  });

  it('wiki-markdown parses [[wikilinks]] to WikiLink nodes', () => {
    const names = nodeNames(stateFor('note.md', 'see [[foo]] here\n'));
    expect(names.has('WikiLink')).toBe(true);
    expect(names.has('WikiLinkTarget')).toBe(true);
  });

  it('wiki-markdown parses `: caml ::` attrs to CamlAttribute nodes', () => {
    const names = nodeNames(stateFor('note.md', ': author :: [[me]]\n'));
    expect(names.has('CamlAttribute')).toBe(true);
    expect(names.has('CamlKey')).toBe(true);
  });

  it('wiki-markdown parses a `---` frontmatter block to a Frontmatter node', () => {
    const names = nodeNames(stateFor(
      'note.md',
      '---\n'
    + 'title: x\n'
    + '---\n'
    + '\n'
    + '# H\n',
    ));
    expect(names.has('Frontmatter')).toBe(true);
  });

});

interface TextCase {
  mkdn: string;
  node: string;
}

/**
 * the preview's markdown-it runs html:false, so raw HTML is text there and the
 * wikirefs beside it or inside it render. the editor parses the same way: `mkdn`
 * yields a `node` and no HTML node
 */
const parsesAsText = (testcase: TextCase) => (): void => {
  const names: Set<string> = nodeNames(stateFor('note.md', testcase.mkdn));
  expect(names.has(testcase.node)).toBe(true);
  expect(names.has('HTMLBlock')).toBe(false);
  expect(names.has('HTMLTag')).toBe(false);
};

describe('wiki-markdown reads raw HTML as text, as the preview does', () => {

  it('a tag alone on a line leaves the embed on the next line an embed',
    parsesAsText({
      mkdn: '<img-automatic-association>\n'
          + '![[x.png]]\n',
      node: 'WikiEmbed',
    }));

  it('a wikilink between block tags stays a wikilink',
    parsesAsText({
      mkdn: '<div>\n'
          + '[[x]]\n'
          + '</div>\n',
      node: 'WikiLink',
    }));

  it('a wikilink inside a tag attribute stays a wikilink',
    parsesAsText({
      mkdn: 'a <span title="[[x]]">b</span> c\n',
      node: 'WikiLink',
    }));

});
