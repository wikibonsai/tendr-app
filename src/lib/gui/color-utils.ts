/**
 * tiny hex-color math shared by the accent and doctype-tone modules. Kept DOM-free and
 * dependency-free so both the Appearance accent (accent.ts) and the per-theme doctype
 * nudge (doctype-colors.ts) derive tones the same way, and both stay unit-testable
 */

/** '#rgb'/'#rrggbb' → [r,g,b], or null for anything else (never half-apply garbage) */
export function parseHex(color: string): [number, number, number] | null {
  const m: RegExpMatchArray | null = color.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (!m) return null;
  const hex: string = m[1].length === 3 ? m[1].split('').map((c) => c + c).join('') : m[1];
  return [parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16)];
}

export const toHex = (rgb: [number, number, number]): string =>
  '#' + rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');

/** blend each channel `amount` of the way toward `toward` (0 = black, 255 = white) */
export const mix = (rgb: [number, number, number], toward: number, amount: number): [number, number, number] =>
  [0, 1, 2].map((i) => rgb[i] + (toward - rgb[i]) * amount) as [number, number, number];

/**
 * WCAG relative luminance of an sRGB color (0 = black, 1 = white) — used to pick a
 * legible foreground (white vs dark ink) for text sitting on a colored fill
 */
export const relativeLuminance = (rgb: [number, number, number]): number => {
  const channel = (v: number): number => {
    const s: number = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(rgb[0]) + 0.7152 * channel(rgb[1]) + 0.0722 * channel(rgb[2]);
};
