/**
 * searchMatchCounter — the updateListener + DOM half of the k/n counter (the
 * counting core is covered in cm-search-count.spec.ts). Runs against a real
 * EditorView + the real @codemirror/search panel; the [Aa][×] cluster the
 * counter mounts into is created directly (styleSearchOptions' job, unit-split
 * to cm-search-panel-dom.spec.ts). DOM writes ride rAF, so assertions await a
 * frame, sibling-style (completion-escape.spec.ts)
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { openSearchPanel, setSearchQuery, SearchQuery } from '@codemirror/search';
import { searchMatchCounter } from '$lib/gui/tools/editor/codemirror/cm-search-count';

let view: EditorView;

const DOC = 'foo bar foo baz foo';

function frame(): Promise<void> {
  return new Promise((r) => setTimeout(r, 40));   // > one rAF tick in jsdom
}

function mount(doc: string = DOC): void {
  view = new EditorView({
    parent: document.body,
    state: EditorState.create({ doc, extensions: [searchMatchCounter()] }),
  });
}

/** stand in for styleSearchOptions: the cluster the counter expects */
function addCluster(): HTMLElement {
  const panel = view.dom.querySelector('.cm-search') as HTMLElement;
  expect(panel).not.toBeNull();
  const cluster = document.createElement('div');
  cluster.className = 'cm-search-options';
  panel.appendChild(cluster);
  return cluster;
}

function query(search: string): void {
  view.dispatch({ effects: setSearchQuery.of(new SearchQuery({ search })) });
}

function countEl(): HTMLElement | null {
  return view.dom.querySelector('.cm-search-count');
}

beforeEach(() => mount());
afterEach(() => {
  view?.destroy();
  document.body.innerHTML = '';
});

describe('searchMatchCounter', () => {

  it('writes k/n into the cluster when the query lands', async () => {
    openSearchPanel(view);
    addCluster();
    query('foo');
    await frame();
    expect(countEl()).not.toBeNull();
    expect(countEl()!.textContent).toBe('0/3');   // 3 matches, none exactly selected
  });

  it('tracks the selection onto a match (current index)', async () => {
    openSearchPanel(view);
    addCluster();
    query('foo');
    await frame();
    view.dispatch({ selection: { anchor: 8, head: 11 } });   // second 'foo'
    await frame();
    expect(countEl()!.textContent).toBe('2/3');
  });

  it('clears the text when the query empties', async () => {
    openSearchPanel(view);
    addCluster();
    query('foo');
    await frame();
    expect(countEl()!.textContent).toBe('0/3');
    query('');
    await frame();
    expect(countEl()!.textContent).toBe('');
    // the span is reused, never duplicated
    expect(view.dom.querySelectorAll('.cm-search-count').length).toBe(1);
  });

  it('memo-skips an update that produces the same text (single write, span intact)', async () => {
    openSearchPanel(view);
    addCluster();
    query('foo');
    await frame();
    expect(countEl()!.textContent).toBe('0/3');
    view.dispatch({ selection: { anchor: 1 } });   // still not ON a match → same '0/3'
    await frame();
    expect(countEl()!.textContent).toBe('0/3');
    expect(view.dom.querySelectorAll('.cm-search-count').length).toBe(1);
  });

  it('does nothing while the search panel is closed', async () => {
    view.dispatch({ changes: { from: 0, insert: 'x' } });
    await frame();
    expect(countEl()).toBeNull();
  });

  it('survives a missing cluster (panel not styled yet) without crashing', async () => {
    openSearchPanel(view);
    // no cluster added — ensureCountEl must return null quietly
    query('foo');
    await frame();
    expect(countEl()).toBeNull();
  });

  // BUG (suspected, pinned as todo — do not bless): the `last` memo is set BEFORE
  // the rAF write runs. If the cluster isn't styled yet when the first count lands,
  // the write is dropped, and later identical counts are memo-skipped — the counter
  // stays blank until the text CHANGES. Repro: query before styleSearchOptions, add
  // the cluster, then make a same-count update. Report filed with the session notes.
  it.todo('first count landing before the cluster exists should still render once the cluster appears');

});
