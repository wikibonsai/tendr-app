import { describe, it, expect } from 'vitest';

import { twine } from '@wikibonsai/synth-core';

import { parseKeys } from '$lib/gui/tools/outline/parse-keys';

describe('keyLangFor', () => {

  it('maps toml / yaml / yml; markdown → null', () => {
    expect(twine.keyLangFor('config.toml')).toBe('toml');
    expect(twine.keyLangFor('a.yaml')).toBe('yaml');
    expect(twine.keyLangFor('a.yml')).toBe('yaml');
    expect(twine.keyLangFor('note.md')).toBeNull();
  });

});

describe('parseKeys — toml', () => {

  const toml = [
    '# comment',
    'title = "x"',          // 0: root key
    '[doc]',                // 1: table
    '  path = "/"',         // 2: key under [doc]
    '[doc.kind]',           // 3: table (depth 2)
    '  color = "red"',      // 4: key under [doc.kind]
    '[[items]]',            // 5: array table
  ].join('\n');

  it('nests tables by dotted depth with keys beneath', () => {
    const tree = parseKeys(toml, 'toml');
    // roots: `title` (level 1) + `doc` (level 1) + `items` (level 1)
    expect(tree.map((n) => n.text)).toEqual(['title', 'doc', 'items']);
    const doc = tree[1];
    expect(doc.children.map((n) => n.text)).toEqual(['path', 'kind']);   // key + nested table
    expect(doc.children[1].children.map((n) => n.text)).toEqual(['color']);
  });

  it('records line numbers for jump-to-line', () => {
    const tree = parseKeys(toml, 'toml');
    expect(tree[1].line).toBe(2);           // [doc] on line index 2
  });

});

describe('parseKeys — yaml', () => {

  const yaml = [
    'title: x',             // 0
    'doc:',                 // 1
    '  kind:',              // 2
    '    color: red',       // 3
    '  path: /',            // 4
    'items:',               // 5
    '  - one',              // 6  (list item — skipped)
  ].join('\n');

  it('nests mapping keys by indentation, skipping list items', () => {
    const tree = parseKeys(yaml, 'yaml');
    expect(tree.map((n) => n.text)).toEqual(['title', 'doc', 'items']);
    const doc = tree[1];
    expect(doc.children.map((n) => n.text)).toEqual(['kind', 'path']);
    expect(doc.children[0].children.map((n) => n.text)).toEqual(['color']);
    expect(tree[2].children).toEqual([]);   // items: the `- one` list entry is not a key
  });

});
