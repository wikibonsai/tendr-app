/**
 * handleSearchKeydown — Escape must yield to an open completion popup.
 *
 * The handler runs at document capture phase (before CM's completion keymap),
 * so if it consumes Escape unconditionally the autocomplete dropdown can never
 * close. When a completion is active, Escape must fall through untouched
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

/** mock @codemirror/search so we can assert close-panel calls without a real CM view */
const closeSearchPanelSpy = vi.fn();
vi.mock('@codemirror/search', () => ({
  openSearchPanel: vi.fn(),
  closeSearchPanel: (...args: unknown[]) => closeSearchPanelSpy(...args),
  findNext: vi.fn(),
  findPrevious: vi.fn(),
}));

import { handleSearchKeydown, type SearchKeyContext } from '$lib/gui/tools/editor/codemirror/cm-search-panel';

function makeCtx(isCompletionActive: boolean): SearchKeyContext {
  const view = { focus: vi.fn(), state: {} } as unknown as SearchKeyContext extends { getView: () => infer V } ? V : never;
  const container = { contains: (): boolean => true } as unknown as HTMLElement;
  return {
    getView: () => view,
    getContainer: () => container,
    isRecording: () => false,
    // only the Escape combo matches (closeSearch); every other bound key misses
    matchesEvent: (event: KeyboardEvent, combo: string): boolean => combo === 'Escape' && event.key === 'Escape',
    getKey: (id: string): string => (id === 'editor.closeSearch' ? 'Escape' : `__${id}__`),
    formatCombo: (k: string): string => k,
    isCompletionActive: () => isCompletionActive,
  };
}

function escEvent(): KeyboardEvent {
  return {
    key: 'Escape',
    target: {} as HTMLElement,
    preventDefault: vi.fn(),
    stopPropagation: vi.fn(),
  } as unknown as KeyboardEvent;
}

describe('handleSearchKeydown — Escape vs completion popup', () => {

  beforeEach(() => closeSearchPanelSpy.mockClear());

  it('closes the search panel on Escape when no completion is active', () => {
    const event = escEvent();
    handleSearchKeydown(event, makeCtx(false));
    expect(closeSearchPanelSpy).toHaveBeenCalledTimes(1);
    expect(event.preventDefault).toHaveBeenCalled();
    expect(event.stopPropagation).toHaveBeenCalled();
  });

  it('does NOT consume Escape when a completion popup is active', () => {
    const event = escEvent();
    handleSearchKeydown(event, makeCtx(true));
    expect(closeSearchPanelSpy).not.toHaveBeenCalled();
    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(event.stopPropagation).not.toHaveBeenCalled();
  });

});
