import { describe, it, expect, vi } from 'vitest';
import { alwaysNewTabOn, newTabForClick, activateLink, resolveUnlinkedMatchOpts } from '$lib/gui/interact/wikilinks';

describe('wikilinks — newTabForClick (force-new on modifier)', () => {

  it('plain click does NOT force a new tab (de-dup / current-or-setting handled by navigate)', () => {
    expect(newTabForClick({})).toBe(false);
    expect(newTabForClick(null)).toBe(false);
    expect(newTabForClick(undefined)).toBe(false);
  });

  it('Cmd/Ctrl+click forces a new tab', () => {
    expect(newTabForClick({ metaKey: true })).toBe(true);
    expect(newTabForClick({ ctrlKey: true })).toBe(true);
  });

});

describe('wikilinks — alwaysNewTabOn reads the setting', () => {

  it('defaults to a new tab when unset', () => {
    expect(alwaysNewTabOn({} as Settings)).toBe(true);
  });

  it('an explicit value flows through', () => {
    expect(alwaysNewTabOn({ wikilinks: { alwaysNewTab: false } } as Settings)).toBe(false);
    expect(alwaysNewTabOn({ wikilinks: { alwaysNewTab: true } } as Settings)).toBe(true);
  });

});

// activateLink (modifier-only; no double-click gesture)

describe('wikilinks — activateLink', () => {

  it('Cmd/Ctrl-click opens a new tab', () => {
    const open = vi.fn();
    activateLink({ metaKey: true }, 'a', open);
    expect(open).toHaveBeenCalledWith(true);
    activateLink({ ctrlKey: true }, 'a', open);
    expect(open).toHaveBeenLastCalledWith(true);
  });

  it('a plain click opens immediately with newTab=false (navigate applies the setting)', () => {
    const open = vi.fn();
    activateLink({}, 'a', open);
    expect(open).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith(false);   // no deferral, no double-click detection
  });

  it('a second plain click on the same link is just another plain open (no double-click)', () => {
    const open = vi.fn();
    activateLink({}, 'a', open);
    activateLink({}, 'a', open);
    expect(open).toHaveBeenCalledTimes(2);
    expect(open).toHaveBeenNthCalledWith(1, false);
    expect(open).toHaveBeenNthCalledWith(2, false);   // NOT true — the double-click gesture is gone
  });

});

// resolveUnlinkedMatchOpts (settings → forage match opts, with defaults)

describe('wikilinks — resolveUnlinkedMatchOpts', () => {

  it('applies the defaults when settings are unset (word-boundary + hyphen-aware on, stemming off)', () => {
    const expected = { wordBoundary: true, hyphenAware: true, stemming: false };
    expect(resolveUnlinkedMatchOpts(undefined)).toEqual(expected);
    expect(resolveUnlinkedMatchOpts(null)).toEqual(expected);
    expect(resolveUnlinkedMatchOpts({})).toEqual(expected);
    expect(resolveUnlinkedMatchOpts({ unlinkedMatch: {} })).toEqual(expected);
  });

  it('respects each explicit setting, including turning a default-on option off', () => {
    expect(resolveUnlinkedMatchOpts({ unlinkedMatch: { wordBoundary: false } }))
      .toEqual({ wordBoundary: false, hyphenAware: true, stemming: false });
    expect(resolveUnlinkedMatchOpts({ unlinkedMatch: { hyphenAware: false } }))
      .toEqual({ wordBoundary: true, hyphenAware: false, stemming: false });
    expect(resolveUnlinkedMatchOpts({ unlinkedMatch: { stemming: true } }))
      .toEqual({ wordBoundary: true, hyphenAware: true, stemming: true });
  });

  it('resolves a fully-specified setting verbatim', () => {
    expect(resolveUnlinkedMatchOpts({ unlinkedMatch: { wordBoundary: false, hyphenAware: false, stemming: true } }))
      .toEqual({ wordBoundary: false, hyphenAware: false, stemming: true });
  });

});
