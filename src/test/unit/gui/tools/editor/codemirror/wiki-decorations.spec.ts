/**
 * guards the semantic DOM classes the editor applies to wikiref / caml syntax
 * nodes.
 *
 * The click / hover / context-menu handlers in CodeMirrorEditor.svelte detect
 * elements via `target.closest('.<class>')`. Those classes only exist in the DOM
 * if the wikibonsai() decoration plugin applies them (styleTags only assign
 * highlight *tags* / colors, not classes). This test locks the two together: a
 * handler querying a class nothing produces leaves click-to-follow / hover /
 * context-menu silently doing nothing
 */
import { describe, it, expect } from 'vitest';
import { WIKI_NODE_CLASS } from '$lib/gui/tools/editor/codemirror/lang';

describe('wiki editor decoration classes', () => {

  const emitted = new Set(Object.values(WIKI_NODE_CLASS));

  // must match the `.closest('.cm-…')` selectors in CodeMirrorEditor.svelte
  const queriedByHandlers = [
    'cm-wikilink-target',
    'cm-wikilink-header',
    'cm-wikilink-label',
    'cm-wikiembed',
    'cm-caml-key',
  ];

  it('emits every class the editor handlers query', () => {
    for (const cls of queriedByHandlers) {
      expect(emitted.has(cls)).toBe(true);
    }
  });

  it('maps both live and zombie link targets to the clickable target class', () => {
    expect(WIKI_NODE_CLASS['WikiLinkTarget']).toBe('cm-wikilink-target');
    expect(WIKI_NODE_CLASS['WikiLinkTargetZombie']).toBe('cm-wikilink-target');
  });

  it('maps the wikilink header to the header class', () => {
    expect(WIKI_NODE_CLASS['WikiLinkHeader']).toBe('cm-wikilink-header');
  });

  it('maps the label to its own class (live-edit conceal shows ONLY the label — it must stay clickable)', () => {
    expect(WIKI_NODE_CLASS['WikiLinkLabel']).toBe('cm-wikilink-label');
  });

  it('maps the embed wrapper to the embed class', () => {
    expect(WIKI_NODE_CLASS['WikiEmbed']).toBe('cm-wikiembed');
  });

  it('maps both caml keys and wikiattr types to the caml-key class', () => {
    expect(WIKI_NODE_CLASS['CamlKey']).toBe('cm-caml-key');
    expect(WIKI_NODE_CLASS['WikiAttrType']).toBe('cm-caml-key');
  });

});

// the type-token class contract (reftype__<slug> / key__<slug>) now lives with
// the decoration primitives it is applied by: see codemirror-wikirefs's
// live.spec (`reftype__genus`) + codemirror-caml's live.spec (`key__…`).
