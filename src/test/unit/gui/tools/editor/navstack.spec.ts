import { describe, it, expect, beforeEach } from 'vitest';
import { pushNavigation, goBack, goForward, canGoBack, canGoForward } from '$lib/gui/tools/editor/util/navstack';
import { deserializeViewStates, serializeViewStates } from '$lib/gui/tools/tool-state';

describe('navstack', () => {

  beforeEach(() => {
    // clear all view states
    deserializeViewStates({});
  });

  describe('pushNavigation', () => {

    it('adds path to back stack', () => {
      pushNavigation('item-1', '/vault/file-a.md');
      expect(canGoBack('item-1')).toBe(true);
    });

    it('clears forward stack', () => {
      pushNavigation('item-1', '/vault/file-a.md');
      // simulate going back then pushing new navigation
      goBack('item-1', '/vault/file-b.md');
      expect(canGoForward('item-1')).toBe(true);
      pushNavigation('item-1', '/vault/file-b.md');
      expect(canGoForward('item-1')).toBe(false);
    });

    it('accumulates multiple entries', () => {
      pushNavigation('item-1', '/vault/file-a.md');
      pushNavigation('item-1', '/vault/file-b.md');
      pushNavigation('item-1', '/vault/file-c.md');
      expect(canGoBack('item-1')).toBe(true);
    });

  });

  describe('goBack', () => {

    it('returns null when no history', () => {
      const result = goBack('item-1', '/vault/current.md');
      expect(result).toBeNull();
    });

    it('returns the previous path', () => {
      pushNavigation('item-1', '/vault/file-a.md');
      const result = goBack('item-1', '/vault/file-b.md');
      expect(result).toBe('/vault/file-a.md');
    });

    it('pushes current path onto forward stack', () => {
      pushNavigation('item-1', '/vault/file-a.md');
      goBack('item-1', '/vault/file-b.md');
      expect(canGoForward('item-1')).toBe(true);
    });

    it('pops in LIFO order', () => {
      pushNavigation('item-1', '/vault/file-a.md');
      pushNavigation('item-1', '/vault/file-b.md');
      pushNavigation('item-1', '/vault/file-c.md');
      expect(goBack('item-1', '/vault/file-d.md')).toBe('/vault/file-c.md');
      expect(goBack('item-1', '/vault/file-c.md')).toBe('/vault/file-b.md');
      expect(goBack('item-1', '/vault/file-b.md')).toBe('/vault/file-a.md');
      expect(goBack('item-1', '/vault/file-a.md')).toBeNull();
    });

  });

  describe('goForward', () => {

    it('returns null when no forward history', () => {
      const result = goForward('item-1', '/vault/current.md');
      expect(result).toBeNull();
    });

    it('returns the forward path after going back', () => {
      pushNavigation('item-1', '/vault/file-a.md');
      goBack('item-1', '/vault/file-b.md');
      const result = goForward('item-1', '/vault/file-a.md');
      expect(result).toBe('/vault/file-b.md');
    });

    it('pushes current path onto back stack', () => {
      pushNavigation('item-1', '/vault/file-a.md');
      goBack('item-1', '/vault/file-b.md');
      goForward('item-1', '/vault/file-a.md');
      expect(canGoBack('item-1')).toBe(true);
    });

  });

  describe('full navigation cycle', () => {

    it('back then forward returns to original', () => {
      pushNavigation('item-1', '/vault/file-a.md');
      // at file-b, go back to file-a
      const back = goBack('item-1', '/vault/file-b.md');
      expect(back).toBe('/vault/file-a.md');
      // at file-a, go forward to file-b
      const forward = goForward('item-1', '/vault/file-a.md');
      expect(forward).toBe('/vault/file-b.md');
    });

    it('new navigation after going back clears forward', () => {
      pushNavigation('item-1', '/vault/file-a.md');
      pushNavigation('item-1', '/vault/file-b.md');
      // go back to file-b
      goBack('item-1', '/vault/file-c.md');
      // navigate to a new file (branching)
      pushNavigation('item-1', '/vault/file-b.md');
      // forward should be empty (branch cleared)
      expect(canGoForward('item-1')).toBe(false);
      // back should have file-a and file-b
      expect(canGoBack('item-1')).toBe(true);
    });

    it('independent stacks per item', () => {
      pushNavigation('item-1', '/vault/a.md');
      pushNavigation('item-2', '/vault/x.md');
      expect(goBack('item-1', '/vault/b.md')).toBe('/vault/a.md');
      expect(goBack('item-2', '/vault/y.md')).toBe('/vault/x.md');
    });

  });

  describe('canGoBack / canGoForward', () => {

    it('canGoBack false initially', () => {
      expect(canGoBack('new-item')).toBe(false);
    });

    it('canGoForward false initially', () => {
      expect(canGoForward('new-item')).toBe(false);
    });

    it('canGoBack true after push', () => {
      pushNavigation('item-1', '/vault/a.md');
      expect(canGoBack('item-1')).toBe(true);
    });

    it('canGoForward true after goBack', () => {
      pushNavigation('item-1', '/vault/a.md');
      goBack('item-1', '/vault/b.md');
      expect(canGoForward('item-1')).toBe(true);
    });

    it('canGoBack false after exhausting history', () => {
      pushNavigation('item-1', '/vault/a.md');
      goBack('item-1', '/vault/b.md');
      expect(canGoBack('item-1')).toBe(false);
    });

  });

  describe('persistence (serialize/deserialize)', () => {

    it('stacks survive round-trip through view state registry', () => {
      pushNavigation('item-1', '/vault/a.md');
      pushNavigation('item-1', '/vault/b.md');
      // go back so forward stack has entries too
      goBack('item-1', '/vault/c.md');

      // serialize (what multiplex.save does)
      const saved = serializeViewStates();

      // clear everything
      deserializeViewStates({});
      expect(canGoBack('item-1')).toBe(false);
      expect(canGoForward('item-1')).toBe(false);

      // restore (what multiplex.load does)
      deserializeViewStates(saved);

      // back stack: [/vault/a.md], forward stack: [/vault/c.md]
      expect(canGoBack('item-1')).toBe(true);
      expect(canGoForward('item-1')).toBe(true);
      expect(goBack('item-1', '/vault/b.md')).toBe('/vault/a.md');
    });

    it('empty stacks are preserved (no data loss)', () => {
      // push then exhaust
      pushNavigation('item-1', '/vault/a.md');
      goBack('item-1', '/vault/b.md');

      const saved = serializeViewStates();
      deserializeViewStates(saved);

      // back is empty, forward has /vault/b.md
      expect(canGoBack('item-1')).toBe(false);
      expect(canGoForward('item-1')).toBe(true);
    });

    it('multiple items persist independently', () => {
      pushNavigation('item-1', '/vault/a.md');
      pushNavigation('item-2', '/vault/x.md');
      pushNavigation('item-2', '/vault/y.md');

      const saved = serializeViewStates();
      deserializeViewStates({});
      deserializeViewStates(saved);

      expect(goBack('item-1', '/vault/b.md')).toBe('/vault/a.md');
      expect(goBack('item-1', '/vault/a.md')).toBeNull();

      expect(goBack('item-2', '/vault/z.md')).toBe('/vault/y.md');
      expect(goBack('item-2', '/vault/y.md')).toBe('/vault/x.md');
    });

  });

});
