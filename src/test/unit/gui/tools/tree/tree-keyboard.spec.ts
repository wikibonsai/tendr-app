import { describe, it, expect, afterEach } from 'vitest';
import { resolvePaneId, paneOwnsKeyboard, isEditableTarget, type PaneLocator } from '$lib/gui/tools/tree/tree-keyboard';

/**
 * shared tree keyboard-ownership helpers. Both trees gate window-level arrow-nav to the
 * pane that owns the keyboard; this pins the two-signal ownership + the pane-id resolve
 * + the "don't hijack a focused form control" guard
 */

describe('resolvePaneId', () => {

  const multiplex = (id: string | null): PaneLocator => ({
    findNodeWithItem: (itemId: string) => (id && itemId ? { id } : null),
  });

  it('returns the pane node id for a known item', () => {
    expect(resolvePaneId(multiplex('pane-7'), 'item-1')).toBe('pane-7');
  });

  it('returns null for an empty item id (no subscription target)', () => {
    expect(resolvePaneId(multiplex('pane-7'), '')).toBeNull();
  });

  it('returns null when the item is not in any pane', () => {
    expect(resolvePaneId({ findNodeWithItem: () => null }, 'item-1')).toBeNull();
  });

});

describe('paneOwnsKeyboard', () => {

  it('owns when this pane is the app-focused pane (activeNodeId === myPaneId)', () => {
    expect(paneOwnsKeyboard('pane-1', 'pane-1', undefined)).toBe(true);
  });

  it('does NOT own on a pane-id mismatch with no DOM focus', () => {
    expect(paneOwnsKeyboard('pane-2', 'pane-1', undefined)).toBe(false);
  });

  it('does NOT own when neither signal is present', () => {
    expect(paneOwnsKeyboard(null, null, undefined)).toBe(false);
  });

  describe('DOM-focus signal', () => {

    let wrapper: HTMLDivElement;
    let input: HTMLInputElement;

    afterEach(() => {
      wrapper?.remove();
    });

    it('owns when the wrapper contains the focused element (even on a pane-id mismatch)', () => {
      wrapper = document.createElement('div');
      input = document.createElement('input');
      wrapper.appendChild(input);
      document.body.appendChild(wrapper);
      input.focus();
      expect(document.activeElement).toBe(input);
      expect(paneOwnsKeyboard('pane-2', 'pane-1', wrapper)).toBe(true);
    });

    it('does NOT own when the focused element is outside the wrapper', () => {
      wrapper = document.createElement('div');
      document.body.appendChild(wrapper);
      const outside = document.createElement('input');
      document.body.appendChild(outside);
      outside.focus();
      expect(paneOwnsKeyboard('pane-2', 'pane-1', wrapper)).toBe(false);
      outside.remove();
    });

  });

});

describe('isEditableTarget', () => {

  it('is true for INPUT / TEXTAREA / SELECT', () => {
    expect(isEditableTarget(document.createElement('input'))).toBe(true);
    expect(isEditableTarget(document.createElement('textarea'))).toBe(true);
    expect(isEditableTarget(document.createElement('select'))).toBe(true);
  });

  it('is true for a contentEditable element', () => {
    // jsdom doesn't implement the isContentEditable getter, so stub it — the code reads
    // that property, which is what real DOM exposes for a contentEditable node.
    const el = { tagName: 'DIV', isContentEditable: true } as unknown as Element;
    expect(isEditableTarget(el)).toBe(true);
  });

  it('is false for a plain element and for null', () => {
    expect(isEditableTarget(document.createElement('div'))).toBe(false);
    expect(isEditableTarget(null)).toBe(false);
  });

});
