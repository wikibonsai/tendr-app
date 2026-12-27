/**
 * accentOverrides — the Appearance "accent color" setting's custom-prop family.
 * One chosen color recolors the app's default-green highlight tier (cursor via
 * --wb-hover-color on dark, selection washes via --wb-accent, the FALLBACK link/node
 * green via --wb-syntax-wiki, sigil-active via --wb-snippet-mark). Pins:
 *  - no color → NO overrides (theme defaults stay byte-exact);
 *  - tone offsets are derived in JS (darker link on light, brighter mark on dark);
 *  - dark also retints the interactive tokens whose dark defaults ARE the brand
 *    green (--wb-hover-color / --wb-active-accent) + the active-tab wash formula;
 *  - garbage input → no overrides (never half-applies)
 */
import { describe, it, expect } from 'vitest';
import { accentOverrides } from '$lib/gui/accent';
import { parseHex, relativeLuminance } from '$lib/gui/color-utils';

const fgLum = (hex: string, dark: boolean): number =>
  relativeLuminance(parseHex(accentOverrides(hex, dark)['--wb-accent-fg']) as [number, number, number]);

describe('accentOverrides', () => {

  it('no color → empty map (defaults untouched)', () => {
    expect(accentOverrides(undefined, false)).toEqual({});
    expect(accentOverrides(null, true)).toEqual({});
    expect(accentOverrides('', false)).toEqual({});
  });

  it('light: accent, darkened link green, AND the active-tab pair (its light default is grass-GREEN, not gold — regression: settings active tab stayed green)', () => {
    expect(accentOverrides('#8844ee', false)).toEqual({
      '--wb-accent': '#8844ee',
      '--wb-accent-fg': '#ffffff',     // purple is dark enough → white label
      '--wb-syntax-wiki': '#743aca',   // 15% toward black
      '--wb-active-accent': '#743aca',    // same parchment-darkening as the link
      '--wb-accent-hover-bg': 'color-mix(in srgb, #743aca 20%, var(--wb-box-background))',
    });
  });

  it('dark: accent, link, brightened snippet mark, and the green-defaulted interactive tokens', () => {
    expect(accentOverrides('#8844ee', true)).toEqual({
      '--wb-accent': '#8844ee',
      '--wb-accent-fg': '#ffffff',    // purple is dark enough → white label
      '--wb-syntax-wiki': '#8844ee',
      '--wb-snippet-mark': '#a673f2', // 25% toward white
      '--wb-hover-color': '#8844ee',
      '--wb-active-accent': '#8844ee',
      '--wb-accent-hover-bg': 'color-mix(in srgb, #8844ee 22%, var(--wb-accent-color-light))',
    });
  });

  it('accepts shorthand hex', () => {
    expect(accentOverrides('#f0a', false)['--wb-accent']).toBe('#ff00aa');
  });

  it('rejects non-hex garbage wholesale', () => {
    expect(accentOverrides('red', false)).toEqual({});
    expect(accentOverrides('#12345', true)).toEqual({});
    expect(accentOverrides('javascript:alert(1)', false)).toEqual({});
  });

});

// --wb-accent-fg: the label color that sits ON the accent fill (Create/primary
// CTAs). The palette hardcodes it per theme, but a CUSTOM runtime accent must derive it
// too, or a light custom accent leaves white-on-white. White on a dark/medium accent,
// a dark accent-tinted ink on a light one (cutoff reproduces the palette's own choices).
describe('accentOverrides — contrast-aware --wb-accent-fg (bullet-proofs a custom accent)', () => {

  it('no color → no --wb-accent-fg override (theme default applies)', () => {
    expect(accentOverrides(undefined, false)['--wb-accent-fg']).toBeUndefined();
    expect(accentOverrides('', true)['--wb-accent-fg']).toBeUndefined();
  });

  it('dark / medium accent → white label', () => {
    expect(accentOverrides('#4ea85f', false)['--wb-accent-fg']).toBe('#ffffff'); // brand green
    expect(accentOverrides('#5fbd6e', true)['--wb-accent-fg']).toBe('#ffffff');  // dark brand green
    expect(accentOverrides('#1a2e2a', false)['--wb-accent-fg']).toBe('#ffffff'); // near-black
  });

  it('light accent → dark ink, so the label never vanishes', () => {
    for (const hex of ['#f5b301', '#f3eebb', '#ffe08a', '#ffffff']) {
      const fg: string = accentOverrides(hex, false)['--wb-accent-fg'];
      expect(fg, `${hex} must get an --wb-accent-fg`).toBeDefined();
      expect(fgLum(hex, false), `${hex} label should be dark`).toBeLessThan(0.3);
    }
  });

  it('reproduces the palette polarity for every theme default accent', () => {
    expect(accentOverrides('#4ea85f', false)['--wb-accent-fg']).toBe('#ffffff'); // light theme
    expect(accentOverrides('#5fbd6e', true)['--wb-accent-fg']).toBe('#ffffff');  // dark theme
    expect(fgLum('#f5b301', false)).toBeLessThan(0.3);                            // day-garden gold
    expect(fgLum('#f3eebb', true)).toBeLessThan(0.3);                             // dark-forest cream
  });

});
