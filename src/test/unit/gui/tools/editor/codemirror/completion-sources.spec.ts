/**
 * tests the REAL completion sources in completion.ts (the closures wired into
 * autocompletion({ override }) by wikiCompletion) — complements completion.spec.ts,
 * which re-implements the parsing logic and so never executes the source file.
 *
 * The sources aren't exported, so we recover them from the extension itself:
 * wikiCompletion() → autocompletion() → the completionConfig facet provider whose
 * value carries our `override` array. Each source is then invoked with a real
 * CompletionContext over a real EditorState, plus one end-to-end run through an EditorView
 * (startCompletion → currentCompletions → acceptCompletion) to prove the wiring.
 *
 * Cursor marker: '‸' (NOT '|' — wikilink aliases use the pipe)
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import {
  CompletionContext,
  startCompletion,
  completionStatus,
  currentCompletions,
  acceptCompletion,
  type CompletionResult,
  type Completion,
} from '@codemirror/autocomplete';

import { kernel } from '@wikibonsai/synth-core';
import { caudex } from '@wikibonsai/synth-core';

import { wikiCompletion, type HeaderFormat } from '$lib/gui/tools/editor/codemirror/completion';

// mock caudex (failure-injectable — a mock that can't reject proves nothing)

interface MockFailures {
  nodes?: Error;
  find?: Error;
  edges?: Error;
}

function makeNode(filename: string | undefined, headers?: string[], attrs: Record<string, Set<string>> = {}) {
  return {
    id: filename ?? 'nameless',
    kind: kernel.TERM.CONCEPT.NODE.KIND.DOC,
    data: { uri: `/vault/${filename}.md`, filename, title: filename, ...(headers !== undefined ? { headers } : {}) },
    attrs,
    state: () => kernel.TERM.CONCEPT.NODE.STATE.LIVE,
  };
}

function makeZombie(filename: string) {
  return {
    id: filename,
    kind: undefined,
    data: { filename },
    attrs: {},
    state: () => kernel.TERM.CONCEPT.NODE.STATE.ZOMBIE,
  };
}

function mockCaudex(nodes: any[], fail: MockFailures = {}) {
  return {
    nodes(opts?: any) {
      if (fail.nodes) throw fail.nodes;
      if (opts?.payload === caudex.QUERY_TYPE.NODE) return nodes;
      return nodes.map(n => n.id);
    },
    find(key: string, value: string) {
      if (fail.find) throw fail.find;
      if (key === 'filename') return nodes.find(n => n.data?.filename === value);
      return undefined;
    },
    edges(opts?: any) {
      if (fail.edges) throw fail.edges;
      const edges: any[] = [];
      for (const n of nodes) {
        for (const [type, ids] of Object.entries(n.attrs || {})) {
          for (const target of (ids as Set<string>)) {
            edges.push({ source: n.id, target, kind: kernel.TERM.MODEL.REF.ATTR, type });
          }
        }
      }
      return (opts?.kind !== undefined) ? edges.filter(e => e.kind === opts.kind) : edges;
    },
  };
}

// source extraction — walk the extension tree to the completionConfig provider

type Source = (ctx: CompletionContext) => CompletionResult | null;

/** fmt omitted → exercise wikiCompletion's own default (html-id) */
function sourcesFor(getCaudex: () => any, fmt?: HeaderFormat): { wikilink: Source; camlKey: Source } {
  const ext = fmt === undefined ? wikiCompletion(getCaudex) : wikiCompletion(getCaudex, () => fmt);
  const found: Source[] = [];
  const seen = new WeakSet<object>();
  const walk = (e: any): void => {
    if (!e || typeof e !== 'object' || seen.has(e)) return;
    seen.add(e);
    if (Array.isArray(e)) { e.forEach(walk); return; }
    if (e.value && Array.isArray(e.value.override)) found.push(...e.value.override);
    if (e.extension) walk(e.extension);
  };
  walk(ext);
  // completion.ts registers exactly [wikilinkCompletion, camlKeyCompletion]
  if (found.length !== 2) throw new Error(`expected 2 override sources, found ${found.length}`);
  return { wikilink: found[0], camlKey: found[1] };
}

/** build a CompletionContext from text with '‸' marking the cursor */
function ctxAt(text: string): CompletionContext {
  const pos = text.indexOf('‸');
  if (pos === -1) throw new Error(`no cursor marker in: ${text}`);
  const doc = text.slice(0, pos) + text.slice(pos + 1);
  return new CompletionContext(EditorState.create({ doc }), pos, false);
}

const baseNodes = [
  makeNode('alpha', ['Introduction', 'Section One', 'Details']),
  makeNode('beta', []),
  makeNode('alpha-beta', undefined, { title: new Set(['t']), tags: new Set(['x']) }),
  makeNode('gamma', undefined, { author: new Set(['me']), title: new Set(['t2']), '': new Set(['typeless']) }),
  makeZombie('zombie'),
  makeNode(undefined), // filename-less node: must be skipped, not completed as ''
];

function baseSources(fmt?: HeaderFormat) {
  return sourcesFor(() => mockCaudex(baseNodes), fmt);
}

const labels = (r: CompletionResult | null): string[] => (r?.options ?? []).map((o: Completion) => o.label);
const applies = (r: CompletionResult | null): any[] => (r?.options ?? []).map((o: Completion) => o.apply);

// success: wikilink filename completion

describe('wikilink filename source (success)', () => {

  it('[[ with no closing: offers live filenames, apply appends ]]', () => {
    const r = baseSources().wikilink(ctxAt('[[‸'));
    expect(labels(r)).toEqual(['alpha', 'beta', 'alpha-beta', 'gamma']);
    expect(applies(r)).toEqual(['alpha]]', 'beta]]', 'alpha-beta]]', 'gamma]]']);
    expect(r?.from).toBe(2);
    expect(r?.filter).toBe(false);
  });

  it('[[ with ]] after cursor (closeBrackets pair): apply inserts filename only', () => {
    const r = baseSources().wikilink(ctxAt('[[‸]]'));
    expect(applies(r)).toEqual(['alpha', 'beta', 'alpha-beta', 'gamma']);
  });

  it('filters by case-insensitive substring', () => {
    expect(labels(baseSources().wikilink(ctxAt('[[alph‸')))).toEqual(['alpha', 'alpha-beta']);
    expect(labels(baseSources().wikilink(ctxAt('[[ALPH‸')))).toEqual(['alpha', 'alpha-beta']);
  });

  it('computes `from` relative to the line on multi-line docs', () => {
    const r = baseSources().wikilink(ctxAt(
      'first line\n'
    + 'see [[al‸',
    ));
    expect(r?.from).toBe(17); // line2 start (11) + openIdx (4) + '[['
    expect(labels(r)).toEqual(['alpha', 'alpha-beta']);
  });

});

// success: header completion

describe('wikilink header source (success)', () => {

  it('[[file# unclosed: offers headers, apply = slug + ]] (html-id default)', () => {
    const r = baseSources().wikilink(ctxAt('[[alpha#‸'));
    expect(labels(r)).toEqual(['Introduction', 'Section One', 'Details']);
    expect(applies(r)).toEqual(['introduction]]', 'section-one]]', 'details]]']);
    expect(r?.from).toBe(8);
  });

  it('shows the slug as detail when it differs from the header text', () => {
    const r = baseSources().wikilink(ctxAt('[[alpha#‸'));
    const sectionOne = r?.options.find(o => o.label === 'Section One');
    expect(sectionOne?.detail).toBe('section-one');
  });

  it('[[file# with ]] after cursor: apply inserts slug only', () => {
    const r = baseSources().wikilink(ctxAt('[[alpha#‸]]'));
    expect(applies(r)).toEqual(['introduction', 'section-one', 'details']);
  });

  it('[[file]]# (hash typed after a completed link) reopens header completion', () => {
    const r = baseSources().wikilink(ctxAt('[[alpha]]#‸'));
    expect(labels(r)).toEqual(['Introduction', 'Section One', 'Details']);
    expect(r?.from).toBe(10); // right after the '#'
  });

  it('[[file]]#partial filters headers case-insensitively', () => {
    const r = baseSources().wikilink(ctxAt('[[alpha]]#det‸'));
    expect(labels(r)).toEqual(['Details']);
  });

  it('Markdown Text format inserts the header verbatim with no detail', () => {
    const r = baseSources('Markdown Text').wikilink(ctxAt('[[alpha#sec‸'));
    expect(labels(r)).toEqual(['Section One']);
    expect(applies(r)).toEqual(['Section One]]']);
    expect(r?.options[0].detail).toBeUndefined();
  });

});

// success: caml key completion

describe('caml key source (success)', () => {

  it('`: ` at line start offers sorted unique attr keys, apply = key + " :: "', () => {
    const r = baseSources().camlKey(ctxAt(': ‸'));
    expect(labels(r)).toEqual(['author', 'tags', 'title']); // empty-type edge excluded
    expect(applies(r)).toEqual(['author :: ', 'tags :: ', 'title :: ']);
    expect(r?.from).toBe(2);
  });

  it('filters keys by the partial after the colon', () => {
    expect(labels(baseSources().camlKey(ctxAt(': ti‸')))).toEqual(['title']);
  });

  it('works on any line of a multi-line doc', () => {
    const r = baseSources().camlKey(ctxAt(
      'text\n'
    + ': a‸',
    ));
    expect(labels(r)).toEqual(['author', 'tags']); // substring "a" — title has none
    expect(r?.from).toBe(7); // line2 start (5) + ': '
  });

});

// edge cases

describe('completion sources (edge)', () => {

  it('no [[ before cursor: wikilink source declines', () => {
    expect(baseSources().wikilink(ctxAt('plain text‸'))).toBeNull();
  });

  it('cursor past a closed [[link]]: declines', () => {
    expect(baseSources().wikilink(ctxAt('[[done]] ‸'))).toBeNull();
  });

  it('uses the LAST [[ when several exist on the line', () => {
    const r = baseSources().wikilink(ctxAt('[[closed]] and [[alph‸'));
    expect(labels(r)).toEqual(['alpha', 'alpha-beta']);
  });

  it('excludes zombies and filename-less nodes from filename options', () => {
    const r = baseSources().wikilink(ctxAt('[[‸'));
    expect(labels(r)).not.toContain('zombie');
    expect(labels(r)).not.toContain('');
  });

  it('caps filename options at 50', () => {
    const many = Array.from({ length: 60 }, (_, i) => makeNode(`note-${i}`));
    const { wikilink } = sourcesFor(() => mockCaudex(many));
    expect(labels(wikilink(ctxAt('[[‸')))?.length).toBe(50);
  });

  it('header completion declines for a file with zero headers', () => {
    expect(baseSources().wikilink(ctxAt('[[beta#‸'))).toBeNull();
  });

  it('header completion declines for a file with no headers field at all', () => {
    expect(baseSources().wikilink(ctxAt('[[gamma#‸'))).toBeNull();
  });

  it('header completion declines for an unknown filename', () => {
    expect(baseSources().wikilink(ctxAt('[[nope#‸'))).toBeNull();
  });

  it('caml source declines mid-line and after a completed attr', () => {
    expect(baseSources().camlKey(ctxAt('x : ti‸'))).toBeNull();
    expect(baseSources().camlKey(ctxAt(': title :: My Title‸'))).toBeNull();
  });

  // PIN (current behavior): typing an |alias folds the pipe into the filename
  // filter, so alias position gets zero suggestions rather than alias-aware ones.
  it('alias position yields zero options (pipe is part of the filter)', () => {
    const r = baseSources().wikilink(ctxAt('[[alpha|al‸'));
    expect(r?.options).toEqual([]);
  });

});

// failure paths

describe('completion sources (failure)', () => {

  it('declines (null) when caudex is unavailable — all three source paths', () => {
    const { wikilink, camlKey } = sourcesFor(() => null);
    expect(wikilink(ctxAt('[[‸'))).toBeNull();        // filename path
    expect(wikilink(ctxAt('[[alpha#‸'))).toBeNull();  // header path
    expect(camlKey(ctxAt(': ‸'))).toBeNull();         // caml path
  });

  it('a throwing getCaudex propagates (fail fast, not swallowed)', () => {
    const { wikilink, camlKey } = sourcesFor(() => { throw new Error('caudex exploded'); });
    expect(() => wikilink(ctxAt('[[‸'))).toThrow('caudex exploded');
    expect(() => wikilink(ctxAt('[[alpha#‸'))).toThrow('caudex exploded');
    expect(() => camlKey(ctxAt(': ‸'))).toThrow('caudex exploded');
  });

  it('a throwing cdx.nodes() propagates out of filename completion', () => {
    const { wikilink } = sourcesFor(() => mockCaudex(baseNodes, { nodes: new Error('nodes query failed') }));
    expect(() => wikilink(ctxAt('[[‸'))).toThrow('nodes query failed');
  });

  it('a throwing cdx.find() propagates out of header completion', () => {
    const { wikilink } = sourcesFor(() => mockCaudex(baseNodes, { find: new Error('find failed') }));
    expect(() => wikilink(ctxAt('[[alpha#‸'))).toThrow('find failed');
  });

  it('a throwing cdx.edges() propagates out of caml key completion', () => {
    const { camlKey } = sourcesFor(() => mockCaudex(baseNodes, { edges: new Error('edges failed') }));
    expect(() => camlKey(ctxAt(': ‸'))).toThrow('edges failed');
  });

});

// end-to-end through a real EditorView

describe('wikiCompletion end-to-end (EditorView wiring)', () => {

  let view: EditorView | undefined;

  afterEach(() => {
    view?.destroy();
    view = undefined;
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  async function settle(v: EditorView): Promise<void> {
    for (let i = 0; i < 300; i++) {
      await new Promise(r => setTimeout(r, 10));
      if (completionStatus(v.state) !== 'pending') return;
    }
    throw new Error('completion never settled — cannot test the extension wiring');
  }

  it('startCompletion surfaces filename options and accept rewrites the doc', async () => {
    const parent = document.createElement('div');
    document.body.appendChild(parent);
    view = new EditorView({
      parent,
      state: EditorState.create({
        doc: 'see [[',
        selection: { anchor: 6 },
        extensions: [wikiCompletion(() => mockCaudex(baseNodes) as unknown as caudex.Caudex)],
      }),
    });
    view.focus();

    startCompletion(view);
    await settle(view);
    expect(completionStatus(view.state)).toBe('active');
    expect(currentCompletions(view.state).map(c => c.label)).toEqual(['alpha', 'beta', 'alpha-beta', 'gamma']);

    // first option selected by default; CM refuses accepts inside its
    // interactionDelay (75ms) of the popup opening — poll until it takes
    for (let i = 0; i < 100 && !acceptCompletion(view); i++) {
      await new Promise(r => setTimeout(r, 10));
    }
    expect(view.state.doc.toString()).toBe('see [[alpha]]');
  });

  it('settles with no popup when caudex is unavailable (failure path end-to-end)', async () => {
    const parent = document.createElement('div');
    document.body.appendChild(parent);
    view = new EditorView({
      parent,
      state: EditorState.create({
        doc: '[[',
        selection: { anchor: 2 },
        extensions: [wikiCompletion(() => null)],
      }),
    });
    view.focus();

    startCompletion(view);
    await settle(view);
    expect(completionStatus(view.state)).toBeNull(); // declined — never 'active'
    expect(currentCompletions(view.state)).toEqual([]);
  });

  // NOTE (reported, not blessed): a getCaudex that THROWS during the async query
  // run escapes CM's debounced setTimeout as an UNCAUGHT exception (CM's
  // logException only guards rejected promises from async sources) — loud and
  // fail-fast, but per keystroke. Not reproducible here without poisoning the
  // vitest run with an unhandled error; propagation itself is pinned in the
  // direct-source failure tests above.

});
