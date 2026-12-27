/**
 * color-utils — DOM-free hex math shared by accent.ts + doctype-colors.ts.
 * relativeLuminance is the WCAG relative-luminance of an sRGB color (0 = black,
 * 1 = white); the accent module uses it to pick a legible label color on an
 * accent fill. Pins the two anchors (black/white) + a known mid-grey + the
 * ordering of the brand accents (green darker than gold darker than cream)
 */
import { describe, it, expect } from 'vitest';
import { relativeLuminance, parseHex } from '$lib/gui/color-utils';

const lum = (hex: string): number => relativeLuminance(parseHex(hex) as [number, number, number]);

describe('relativeLuminance (WCAG)', () => {

  it('black is 0, white is 1', () => {
    expect(lum('#000000')).toBe(0);
    expect(lum('#ffffff')).toBeCloseTo(1, 5);
  });

  it('mid-grey #808080 ≈ 0.216', () => {
    expect(lum('#808080')).toBeCloseTo(0.2159, 3);
  });

  it('orders the brand accents: green < gold < cream', () => {
    expect(lum('#4ea85f')).toBeLessThan(lum('#f5b301')); // brand green vs day-garden gold
    expect(lum('#f5b301')).toBeLessThan(lum('#f3eebb')); // gold vs dark-forest cream
  });

});
