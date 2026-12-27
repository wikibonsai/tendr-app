import { describe, it, expect, beforeEach } from 'vitest';
import {
  getViewState,
  setViewState,
  removeViewState,
  clearViewStateField,
  serializeViewStates,
  deserializeViewStates,
  registerViewStateFlush,
  onViewStatePersistRequest,
} from '$lib/gui/tools/tool-state';
import { logged } from '../../fixtures/logged';

// reset state between tests
beforeEach(() => {
  deserializeViewStates({});
  onViewStatePersistRequest(null);
});

describe('Tool State', () => {

  describe('getViewState / setViewState', () => {

    it('getViewState returns empty object for new item', () => {
      const state = getViewState('new-item-1');
      expect(state).toEqual({});
    });

    it('setViewState merges partial updates', () => {
      setViewState('merge-item', { a: 1 });
      setViewState('merge-item', { b: 99 });
      const state = getViewState('merge-item');
      expect(state).toEqual({ a: 1, b: 99 });
    });

    it('setViewState creates state if none exists', () => {
      setViewState('brand-new', { foo: 'bar' });
      const state = getViewState('brand-new');
      expect(state.foo).toBe('bar');
    });

    it('setViewState does not mutate previous state object', () => {
      const before = getViewState('immut-item');
      expect(before).toEqual({});
      setViewState('immut-item', { scrollTop: 42 });
      const after = getViewState('immut-item');
      expect(before).toEqual({});
      expect(after.scrollTop).toBe(42);
    });

  });

  describe('clearViewStateField', () => {

    it('drops one field from every item and keeps the rest', () => {
      setViewState('tab-a', { editorMode: 'edit', scrollTop: 5 });
      setViewState('tab-b', { editorMode: 'preview' });
      setViewState('tab-c', { scrollTop: 7 });
      clearViewStateField('editorMode');
      expect(serializeViewStates()).toEqual({ 'tab-a': { scrollTop: 5 }, 'tab-c': { scrollTop: 7 } });
    });

    it('requests a persist, so the cleared field reaches disk', () => {
      let requests: number = 0;
      onViewStatePersistRequest(() => { requests += 1; });
      clearViewStateField('editorMode');
      expect(requests).toBe(1);
    });

  });

  describe('removeViewState', () => {

    it('removes state for an item', () => {
      setViewState('doomed', { x: 1 });
      removeViewState('doomed');
      const state = getViewState('doomed');
      expect(state).toEqual({});
    });

  });

  describe('independent state', () => {

    it('items do not share state', () => {
      setViewState('item-a', { scrollTop: 100 });
      setViewState('item-b', { scrollTop: 200 });
      expect(getViewState('item-a').scrollTop).toBe(100);
      expect(getViewState('item-b').scrollTop).toBe(200);
    });

  });

  describe('persist requests', () => {

    // scroll/collapse changes touch NO store the layout autosave watches — the
    // registry must request a persist itself, or state written between the last
    // natural dump and quit never reaches disk (the "state holes").
    it('setViewState requests a persist', () => {
      let requests: number = 0;
      onViewStatePersistRequest(() => { requests++; });
      setViewState('req-1', { scrollTop: 10 });
      expect(requests).toBe(1);
    });

    it('flush-driven writes during a dump do NOT re-request (no save loop)', () => {
      let requests: number = 0;
      onViewStatePersistRequest(() => { requests++; });
      const unregister = registerViewStateFlush(() => {
        setViewState('req-2', { collapsed: ['x'] });
      });
      const dumped = serializeViewStates();
      expect(dumped['req-2']).toEqual({ collapsed: ['x'] });   // flush landed
      expect(requests).toBe(0);                                // but no re-request
      unregister();
    });

    it('a cleared requester (null) is a no-op', () => {
      onViewStatePersistRequest(null);
      setViewState('req-3', { scrollTop: 1 });   // must not throw
      expect(getViewState('req-3').scrollTop).toBe(1);
    });

  });

  describe('serializeViewStates / deserializeViewStates', () => {

    it('round-trips state', () => {
      setViewState('ser-1', { scrollTop: 10 });
      setViewState('ser-2', { expandedPaths: ['/a', '/b'] });
      const serialized = serializeViewStates();
      expect(serialized['ser-1']).toEqual({ scrollTop: 10 });
      expect(serialized['ser-2']).toEqual({ expandedPaths: ['/a', '/b'] });
    });

    it('omits empty states', () => {
      setViewState('ser-empty', {});
      const serialized = serializeViewStates();
      expect(serialized['ser-empty']).toBeUndefined();
    });

    it('deserialize restores state and clears old entries', () => {
      setViewState('old-item', { old: true });
      deserializeViewStates({
        'restored-1': { scrollTop: 42 },
        'restored-2': { expandedPaths: ['/x'] },
      });

      const old = getViewState('old-item');
      expect(old).toEqual({});

      const s1 = getViewState('restored-1');
      const s2 = getViewState('restored-2');
      expect(s1).toEqual({ scrollTop: 42 });
      expect(s2).toEqual({ expandedPaths: ['/x'] });
    });

    it('deserialize remaps expandedRows keys saved under a renamed prefix (integrate:, phase: → list:)', () => {
      deserializeViewStates({
        'rows-1': { expandedRows: ['integrate:alpha', 'phase:beta', 'list:delta', 'other:gamma'], scrollTop: 5 },
      });
      expect(getViewState('rows-1')).toEqual({
        expandedRows: ['list:alpha', 'list:beta', 'list:delta', 'other:gamma'],
        scrollTop: 5,
      });
    });

    it('deserialize leaves a state without expandedRows untouched', () => {
      deserializeViewStates({ 'rows-2': { scrollTop: 7 } });
      expect(getViewState('rows-2')).toEqual({ scrollTop: 7 });
    });

    // live tools push their CURRENT state into the registry at dump time — an
    // onDestroy-only save never runs on app quit (beforeunload dumps before any
    // component teardown), so without a flush every dump carries stale state.
    it('runs registered flushers before dumping, so live-tool state is fresh', () => {
      setViewState('flush-1', { scrollTop: 0 });
      let liveScrollTop: number = 0;
      const unregister = registerViewStateFlush(() => {
        setViewState('flush-1', { scrollTop: liveScrollTop });
      });
      liveScrollTop = 340;
      const serialized = serializeViewStates();
      expect(serialized['flush-1']).toEqual({ scrollTop: 340 });
      unregister();
    });

    it('unregistered flushers no longer run', () => {
      let runs: number = 0;
      const unregister = registerViewStateFlush(() => { runs++; });
      serializeViewStates();
      expect(runs).toBe(1);
      unregister();
      serializeViewStates();
      expect(runs).toBe(1);
    });

    it('a throwing flusher does not block the dump or other flushers', () => {
      const unregisterBad = registerViewStateFlush(() => { throw new Error('broken tool'); });
      const unregisterGood = registerViewStateFlush(() => {
        setViewState('flush-good', { collapsed: ['a'] });
      });
      const serialized = serializeViewStates();
      expect(serialized['flush-good']).toEqual({ collapsed: ['a'] });
      // the broken tool is reported, not swallowed
      expect(logged('error')).toContainEqual(expect.objectContaining({
        tag: '[tools]', args: [expect.stringContaining('flush failed'), expect.any(Error)],
      }));
      unregisterBad();
      unregisterGood();
    });

    it('incremental setViewState calls are captured by serializeViewStates', () => {
      setViewState('fe-1', { expandedPaths: ['/a', '/a/b'], scrollTop: 0 });
      setViewState('fe-1', { expandedPaths: ['/a', '/a/b', '/a/c'], scrollTop: 0 });
      setViewState('fe-1', { expandedPaths: ['/a', '/a/b', '/a/c'], scrollTop: 150 });
      setViewState('ed-1', { scrollTop: 500 });

      const serialized = serializeViewStates();
      expect(serialized['fe-1']).toEqual({ expandedPaths: ['/a', '/a/b', '/a/c'], scrollTop: 150 });
      expect(serialized['ed-1']).toEqual({ scrollTop: 500 });
    });

  });

  describe('query-scoped reset (Search)', () => {

    // Search's rows/scroll are QUERY-scoped (RULED 2026-09-04): a new query
    // merge-clears them but must leave the tool-owned keys (query, toggles) —
    // which usePersistedViewState's collect() mirror owns — untouched.
    it('merge-clearing expandedRows + scrollTop preserves the other keys', () => {
      deserializeViewStates({
        'search-1': { query: 'foo', caseSensitive: true, expandedRows: ['a.md', 'b.md'], scrollTop: 140 },
      });
      setViewState('search-1', { expandedRows: [], scrollTop: 0 });
      const state = getViewState('search-1');
      expect(state.expandedRows).toEqual([]);
      expect(state.scrollTop).toBe(0);
      expect(state.query).toBe('foo');
      expect(state.caseSensitive).toBe(true);
    });

  });

});
