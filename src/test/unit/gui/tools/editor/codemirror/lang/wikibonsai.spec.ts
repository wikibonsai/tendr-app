/**
 * tests the wikibonsai() decoration ViewPlugin from lang/index.ts — the runtime
 * half that wiki-decorations.spec.ts (class-map constants only) never executes.
 *
 * Strategy: parse a real doc with the lezer wikirefs/caml markdown extensions,
 * mount an EditorView, capture the ViewPlugin handle from the returned extension
 * array, and read `view.plugin(handle).decorations` DIRECTLY (no DOM-layout
 * assertions — jsdom has no layout; the plugin value is the contract)
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { EditorState } from '@codemirror/state';
import type { Extension } from '@codemirror/state';
import { EditorView, ViewPlugin } from '@codemirror/view';
import type { DecorationSet } from '@codemirror/view';
import { ensureSyntaxTree } from '@codemirror/language';
import { markdown } from '@codemirror/lang-markdown';
import {
  wikibonsai,
  wikirefs,
  caml,
  caudexChangedEffect,
} from '$lib/gui/tools/editor/codemirror/lang';

// mount helpers

/** same lezer setup as resolveLanguageExtensions (attrs off; caml owns the block) */
const mdLang = (): Extension => markdown({ extensions: [wikirefs({ attrs: { enable: false } }), caml()] });

interface Deco { from: number; to: number; cls: string; text: string; }

interface Mounted { view: EditorView; decos: () => Deco[]; crashed: () => boolean; }

const views: EditorView[] = [];

function mount(doc: string, opts?: Parameters<typeof wikibonsai>[0]): Mounted {
  const ext = wikibonsai(opts) as Extension[];
  // capture the plugin handle: wikibonsai() returns [decorationPlugin, theme]
  const handle = ext[0] as ViewPlugin<{ decorations: DecorationSet }>;
  if (!(handle instanceof ViewPlugin)) throw new Error('wikibonsai()[0] is not the decoration ViewPlugin');
  const state = EditorState.create({ doc, extensions: [mdLang(), ext] });
  // force the parse so the plugin constructor sees a complete tree (no view → no
  // idle parse work; fail loudly rather than asserting against a half-built tree)
  if (ensureSyntaxTree(state, state.doc.length, 5000) === null) {
    throw new Error('parse did not complete — cannot test decorations');
  }
  const parent = document.createElement('div');
  document.body.appendChild(parent);
  const view = new EditorView({ parent, state });
  views.push(view);
  const decos = (): Deco[] => {
    const inst = view.plugin(handle);
    if (!inst) throw new Error('decoration plugin not installed (crashed?)');
    const out: Deco[] = [];
    inst.decorations.between(0, view.state.doc.length, (from: number, to: number, d) => {
      const cls: string = (d.spec as { class: string }).class;
      out.push({ from, to, cls, text: view.state.doc.sliceString(from, to) });
    });
    // between() visits per-chunk, not in global position order — sort for stable asserts
    return out.sort((a, b) => a.from - b.from || a.to - b.to);
  };
  return { view, decos, crashed: () => view.plugin(handle) === null };
}

const byClass = (decos: Deco[], cls: string): Deco[] => decos.filter(d => d.cls === cls);

afterEach(() => {
  for (const v of views.splice(0)) v.destroy();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

// success paths

describe('wikibonsai decoration plugin (success)', () => {

  it('applies cursor + semantic target classes to a wikilink (defaults: no zombie, no doctype)', () => {
    const { decos } = mount('see [[foo]]');
    const d = decos();
    expect(byClass(d, 'cm-wikilink-cursor').map(x => x.text)).toEqual(['[[foo]]']);
    expect(byClass(d, 'cm-wikilink-target').map(x => x.text)).toEqual(['foo']);
    expect(byClass(d, 'cm-wikilink-invalid')).toEqual([]);
    expect(d.some(x => x.cls.startsWith('doctype__'))).toBe(false);
  });

  it('marks an unresolved link zombie across the whole [[wrap]]', () => {
    const { decos } = mount('see [[zombie]]', { isZombie: (fn) => fn === 'zombie' });
    expect(byClass(decos(), 'cm-wikilink-invalid').map(x => x.text)).toEqual(['[[zombie]]']);
  });

  it('tags a resolved link target with its doctype class (target text only, not brackets)', () => {
    const { decos } = mount('see [[foo]]', { resolveDocType: () => 'note' });
    const d = decos();
    expect(byClass(d, 'doctype__note').map(x => x.text)).toEqual(['foo']);
    expect(byClass(d, 'cm-wikilink-invalid')).toEqual([]);
  });

  it('rides the doctype color onto the header / label TEXT (the # / | marks stay grey)', () => {
    const { decos } = mount('see [[foo#Sec|Label]]', { resolveDocType: () => 'note' });
    const d = decos();
    expect(byClass(d, 'doctype__note').map(x => x.text)).toEqual(['foo', 'Sec', 'Label']);
    expect(byClass(d, 'cm-wikilink-header').map(x => x.text)).toEqual(['Sec']);
    expect(byClass(d, 'cm-wikilink-label').map(x => x.text)).toEqual(['Label']);
  });

  it('marks embeds with the embed class; zombie styling covers the ! too', () => {
    const { decos } = mount('see ![[emb]]', { isZombie: () => true });
    const d = decos();
    expect(byClass(d, 'cm-wikiembed').map(x => x.text)).toEqual(['![[emb]]']);
    expect(byClass(d, 'cm-wikilink-invalid').map(x => x.text)).toEqual(['![[emb]]']);
  });

  it('tags caml keys with the semantic class AND the key__<slug> color class', () => {
    const { decos } = mount(': author :: value');
    const d = decos();
    expect(byClass(d, 'cm-caml-key').map(x => x.text)).toEqual(['author']);
    expect(byClass(d, 'key__author').map(x => x.text)).toEqual(['author']);
  });

  it('tags typed inline wikilink types with reftype__<slug>', () => {
    const { decos } = mount('see :genre::[[foo]]');
    expect(byClass(decos(), 'reftype__genre').map(x => x.text)).toEqual(['genre']);
  });

  it('rebuilds on caudexChangedEffect: a zombie resurrects without a doc change', () => {
    const zombies = new Set(['foo']);
    const { view, decos } = mount('see [[foo]]', {
      isZombie: (fn) => zombies.has(fn),
      resolveDocType: (fn) => (zombies.has(fn) ? undefined : 'note'),
    });
    expect(byClass(decos(), 'cm-wikilink-invalid').map(x => x.text)).toEqual(['[[foo]]']);

    zombies.delete('foo'); // caudex now resolves it
    view.dispatch({ effects: caudexChangedEffect.of(null) });
    const d = decos();
    expect(byClass(d, 'cm-wikilink-invalid')).toEqual([]);
    expect(byClass(d, 'doctype__note').map(x => x.text)).toEqual(['foo']);
  });

  it('rebuilds on doc changes: typing a new wikilink decorates it', () => {
    const { view, decos } = mount('see ', { isZombie: () => true });
    expect(decos()).toEqual([]);
    view.dispatch({ changes: { from: 4, insert: '[[new]]' } });
    expect(byClass(decos(), 'cm-wikilink-invalid').map(x => x.text)).toEqual(['[[new]]']);
  });

});

// edge cases

describe('wikibonsai decoration plugin (edge)', () => {

  it('empty-string doctype applies no doctype class (never a bare `doctype__`)', () => {
    const { decos } = mount('see [[foo]]', { resolveDocType: () => '' });
    const d = decos();
    expect(d.some(x => x.cls.startsWith('doctype__'))).toBe(false);
    expect(d.some(x => x.cls === '')).toBe(false);
  });

  it('plain text produces zero decorations', () => {
    const { decos } = mount('no wiki syntax here');
    expect(decos()).toEqual([]);
  });

});

// failure paths

describe('wikibonsai decoration plugin (failure)', () => {

  // PIN (current behavior, reported): a throwing isZombie/resolveDocType crashes
  // the plugin inside CM's lifecycle guard — CM logs ONE console.error
  // ('CodeMirror plugin crashed:') and permanently disables the plugin, so every
  // semantic class (click/hover/context-menu detection) silently dies for the
  // editor's lifetime. The app installs no EditorView.exceptionSink, so nothing
  // surfaces to the user.

  it('a throwing isZombie crashes the plugin: one console.error, plugin disabled', () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { crashed } = mount('see [[foo]]', {
      isZombie: () => { throw new Error('zombie check exploded'); },
    });
    expect(crashed()).toBe(true); // view.plugin() → null: plugin was removed
    const logged = errSpy.mock.calls.flat().map(String).join(' ');
    expect(logged).toContain('CodeMirror plugin crashed');
  });

  it('a throwing resolveDocType crashes the plugin the same way', () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { crashed } = mount('see [[foo]]', {
      isZombie: () => false, // zombie check passes → doctype path runs
      resolveDocType: () => { throw new Error('doctype lookup exploded'); },
    });
    expect(crashed()).toBe(true);
    expect(errSpy).toHaveBeenCalled();
  });

});
