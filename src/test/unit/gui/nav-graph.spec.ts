import { describe, it, expect, beforeEach, vi } from 'vitest';
import { get } from 'svelte/store';
import { graphFocus, focusGraphOn, openGraphAt, GRAPH_VIEW, graphEdgeFocus, focusGraphOnEdges, openGraphAtEdges } from '$lib/gui/interact/nav/nav-graph';

describe('graphfocus — focusGraphOn (recenter request signal)', () => {

  beforeEach(() => graphFocus.set({ filename: '', n: 0 }));

  it('sets the requested filename on the store', () => {
    focusGraphOn('alpha');
    expect(get(graphFocus).filename).toBe('alpha');
  });

  it('bumps the token so clicking the SAME node twice still re-fires', () => {
    focusGraphOn('alpha');
    const first: number = get(graphFocus).n;
    focusGraphOn('alpha');
    const second: number = get(graphFocus).n;
    expect(second).toBeGreaterThan(first);
    expect(get(graphFocus).filename).toBe('alpha');
  });

  it('ignores an empty filename (no request)', () => {
    const before = get(graphFocus);
    focusGraphOn('');
    expect(get(graphFocus)).toEqual(before);
  });

});

describe('graphfocus — openGraphAt (open-or-focus the graph, then center)', () => {

  beforeEach(() => graphFocus.set({ filename: '', n: 0 }));

  it('opens/focuses the Graph view, then requests a recenter on the filename', () => {
    const navigate = { openViewInMain: vi.fn() };
    openGraphAt(navigate, 'beta');
    expect(navigate.openViewInMain).toHaveBeenCalledWith(GRAPH_VIEW);
    expect(get(graphFocus).filename).toBe('beta');
  });

  it('opens the view BEFORE firing the focus (so the graph exists to receive it)', () => {
    const order: string[] = [];
    const navigate = { openViewInMain: vi.fn(() => order.push('open')) };
    const unsub = graphFocus.subscribe((v) => { if (v.filename === 'gamma') order.push('focus'); });
    openGraphAt(navigate, 'gamma');
    unsub();
    expect(order).toEqual(['open', 'focus']);
  });

  it('an already-open graph just recenters (openViewInMain de-dups; no filename requirement here)', () => {
    const navigate = { openViewInMain: vi.fn() };
    openGraphAt(navigate, 'delta');
    openGraphAt(navigate, 'delta');
    // second call still re-fires the recenter token even for the same node
    expect(navigate.openViewInMain).toHaveBeenCalledTimes(2);
    expect(get(graphFocus).filename).toBe('delta');
  });

  it('does nothing for an empty filename', () => {
    const navigate = { openViewInMain: vi.fn() };
    openGraphAt(navigate, '');
    expect(navigate.openViewInMain).not.toHaveBeenCalled();
    expect(get(graphFocus).filename).toBe('');
  });

});

describe('graphfocus — focusGraphOnEdges (reftype-group frame request signal)', () => {

  beforeEach(() => graphEdgeFocus.set({ source: '', targets: [], n: 0 }));

  it('sets the requested source + targets on the store', () => {
    focusGraphOnEdges('alpha', ['beta', 'gamma']);
    expect(get(graphEdgeFocus).source).toBe('alpha');
    expect(get(graphEdgeFocus).targets).toEqual(['beta', 'gamma']);
  });

  it('bumps the token so clicking the SAME group twice still re-fires', () => {
    focusGraphOnEdges('alpha', ['beta']);
    const first: number = get(graphEdgeFocus).n;
    focusGraphOnEdges('alpha', ['beta']);
    expect(get(graphEdgeFocus).n).toBeGreaterThan(first);
  });

  it('ignores a request missing the source or with no targets', () => {
    const before = get(graphEdgeFocus);
    focusGraphOnEdges('', ['beta']);
    focusGraphOnEdges('alpha', []);
    expect(get(graphEdgeFocus)).toEqual(before);
  });

});

describe('graphfocus — openGraphAtEdges (open-or-focus the graph, then frame the group)', () => {

  beforeEach(() => graphEdgeFocus.set({ source: '', targets: [], n: 0 }));

  it('opens/focuses the Graph view, then requests the frame', () => {
    const navigate = { openViewInMain: vi.fn() };
    openGraphAtEdges(navigate, 'alpha', ['beta']);
    expect(navigate.openViewInMain).toHaveBeenCalledWith(GRAPH_VIEW);
    expect(get(graphEdgeFocus).source).toBe('alpha');
    expect(get(graphEdgeFocus).targets).toEqual(['beta']);
  });

  it('opens the view BEFORE firing the focus (so the graph exists to receive it)', () => {
    const order: string[] = [];
    const navigate = { openViewInMain: vi.fn(() => order.push('open')) };
    const unsub = graphEdgeFocus.subscribe((v) => { if (v.source === 'gamma') order.push('focus'); });
    openGraphAtEdges(navigate, 'gamma', ['delta']);
    unsub();
    expect(order).toEqual(['open', 'focus']);
  });

  it('does nothing when the source or targets are missing', () => {
    const navigate = { openViewInMain: vi.fn() };
    openGraphAtEdges(navigate, '', ['beta']);
    openGraphAtEdges(navigate, 'alpha', []);
    expect(navigate.openViewInMain).not.toHaveBeenCalled();
  });

});
